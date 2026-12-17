// Pages that mix real text and pictures (docs/designs/ocr-and-images.md, slice S9, G4): CUJ 12, a
// typed letter with a photo of a card pasted in, and a typed stamp over a scan. The fake engine gives
// each picture the words a leak entry gives it; preparation, the OCR worker, its layer step, Auto's
// stages, the writer and its check are the ones that ship.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { approve, documentId, downloadIn, firstProject, fixturePath, inExplorer, marks, notifications, openApp, openPdf, pickType, projectFolder, READER, selectText, show, storedJson, type PointBox } from "./app";
import { accept, chooseProfile, findingOf, findingRows, openWithModel, runButton, sectionHeader } from "./auto";
import { test } from "./coverage";
import { fakeOcrEngine } from "./fakes";
import { openFixture, vectors, wordsOf } from "./leakVectors";
import { judgeListed } from "./oracle";

const letter = "fixtures/ocr-card-in-letter.pdf";
const letterFile = "ocr-card-in-letter.pdf";
/** The card pasted into the letter is picture-meta's visitor pass, its pixels unchanged, so its leak entries' words are its reading. */
const cardEntry = vectors.find((vector) => vector.id === "picture-meta-png");
const stampEntry = vectors.find((vector) => vector.id === "ocr-stamp-in-word");
if (cardEntry === undefined || stampEntry === undefined) throw new Error("No leak entry for the card or the stamp");
const card = wordsOf(cardEntry.fixture);
const cardWords = card.flatMap(({ words = [] }) => words);
/** The letter's typed lines, as MuPDF reads the fixture: the card is a picture and holds no text. */
const typedLines = new mupdf.PDFDocument(readFileSync(fixturePath(letter))).loadPage(0).toStructuredText("preserve-whitespace").asText().split("\n").filter((line) => line !== "");
const email = typedLines.join(" ").match(/\S+@\S+\w/)?.[0];
const name = cardEntry.value;
if (email === undefined || name === null) throw new Error("The letter types no email, or picture-meta's entry names no value");
const cardPicture = new mupdf.Image(readFileSync(fixturePath(cardEntry.fixture)));
const cardSize = `${cardPicture.getWidth()}x${cardPicture.getHeight()}`;

type Matrix = readonly [number, number, number, number, number, number];

interface StoredPage {
  readonly text: string;
  readonly ocrWords: readonly { readonly start: number; readonly end: number }[];
  readonly pictures: readonly { readonly width: number; readonly height: number; readonly place: Matrix }[];
}

const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((each): each is number => typeof each === "number") : []);

/** The first page of `file` as its stored reading holds it: its text, the ranges of our layer's words, and the pictures listed to read. */
async function storedPage(page: Page, file: string): Promise<StoredPage> {
  const stored = Object(await storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/${READER}/text/${await documentId(page, firstProject, file)}.json`));
  const pages: unknown = Reflect.get(stored, "pages");
  const lists: unknown = Reflect.get(stored, "pictures");
  const first = Object(Array.isArray(pages) ? pages[0] : undefined);
  const chars: unknown = Reflect.get(first, "chars");
  const ranges: unknown = Reflect.get(first, "ocrWords");
  const pictures: unknown = Array.isArray(lists) ? lists[0] : undefined;
  return {
    text: Array.isArray(chars) ? chars.join("") : "",
    ocrWords: Array.isArray(ranges) ? ranges.map((range: unknown) => ({ start: Number(Reflect.get(Object(range), "start")), end: Number(Reflect.get(Object(range), "end")) })) : [],
    pictures: Array.isArray(pictures)
      ? pictures.map((picture: unknown) => {
          const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = numbers(Reflect.get(Object(picture), "place"));
          return { width: Number(Reflect.get(Object(picture), "width")), height: Number(Reflect.get(Object(picture), "height")), place: [a, b, c, d, e, f] };
        })
      : [],
  };
}

const occurrences = (text: string, part: string) => text.split(part).length - 1;

/** The upright box, in points, of the named words of a picture placed by `place`, cut short by `by` points at each end so a drag starts and ends inside them. */
function dragAlong(words: readonly { readonly text: string; readonly quad: readonly (readonly number[])[] }[], texts: readonly string[], picture: StoredPage["pictures"][number], by: number): PointBox {
  const [a, b, c, d, e, f] = picture.place;
  const corners = words
    .filter(({ text }) => texts.includes(text))
    .flatMap(({ quad }) => quad.map(([x = 0, y = 0]) => [x / picture.width, y / picture.height]))
    .map(([u = 0, v = 0]) => [a * u + c * v + e, b * u + d * v + f]);
  const xs = corners.map(([x = 0]) => x);
  const ys = corners.map(([, y = 0]) => y);
  return [Math.min(...xs) + by, Math.min(...ys), Math.max(...xs) - by, Math.max(...ys)];
}

/** Every character the PDF at `path` holds, as MuPDF reads it, its white space run together. */
function textOf(path: string): string {
  const document = new mupdf.PDFDocument(readFileSync(path));
  return Array.from({ length: document.countPages() }, (_, index) => document.loadPage(index).toStructuredText("preserve-whitespace").asText()).join(" ").replace(/\s+/g, " ").trim();
}

/**
 * The outside checker's `ink` for the card's name: the regions picture-meta's entry judges the image
 * file by, which are in the card's own pixels, as regions of the letter's one picture.
 */
function inkOnCard(): unknown {
  const check = Object(cardEntry?.checks.find((each) => each.check === "image-ink"));
  const onCard = (regions: unknown) => (Array.isArray(regions) ? regions.map((region: unknown) => ({ picture: { page: 1, index: 0 }, box: numbers(Reflect.get(Object(region), "box")) })) : []);
  const must: unknown = Reflect.get(check, "must");
  const values = Array.isArray(must)
    ? must.map((each: unknown) => {
        const value: unknown = Reflect.get(Object(each), "value");
        return { value, regions: onCard(Reflect.get(Object(each), "regions")) };
      })
    : [];
  return { check: "ink", must: values, may: onCard(Reflect.get(check, "may")), tolerance: 0 };
}

/** A warning from the check on a written file, which says the file was made but something was found. */
const warnings = (page: Page) => notifications(page).getByRole("listitem").filter({ hasText: "was made, but" });

async function joins(page: Page, file: string): Promise<void> {
  await expect(inExplorer(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
}

test("a typed letter with a photo of a card pasted in: only the card is read, Auto finds the card's name and the letter's email once each, and the cleaned file holds neither (CUJ 12)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: card });
  await openWithModel(page, { hits: { 0: [{ text: name, identifier: "person", label: "full_name", strong: true }] } }, "on");
  await openPdf(page, fixturePath(letter));
  await joins(page, letterFile);

  // The engine is handed the card's own pixels, and nothing of the page around it (T8, T9).
  const stored = await storedPage(page, letterFile);
  expect(stored.pictures.map(({ width, height }) => `${width}x${height}`)).toEqual([cardSize]);
  expect(engine.reads()).toEqual(["1 0"]);
  expect(engine.pixels()).toEqual([cardSize]);
  // The typed sentences are in the page's text once, as typed, and the card's words once, as our layer.
  for (const line of typedLines) expect(occurrences(stored.text, line)).toBe(1);
  expect(stored.ocrWords.map(({ start, end }) => stored.text.slice(start, end))).toEqual(cardWords.map(({ text }) => text));

  await show(page, letterFile);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(findingRows(page)).toHaveCount(2);
  // One place each: the email the letter types, found by the pattern stage, and the name on the card, found by the model.
  expect(await findingOf(findingRows(page).filter({ hasText: email }))).toMatchObject({ places: 1 });
  expect(await findingOf(findingRows(page).filter({ hasText: name }))).toMatchObject({ places: 1 });
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(2);
  await approve(page, undefined);

  const output = await downloadIn(page, "Redact");
  await expect(warnings(page)).toHaveCount(0);
  await judgeListed(fixturePath(letter), output, [
    inkOnCard(),
    { check: "absent", values: [email, ...name.split(" ")] },
    { check: "kept", values: typedLines.filter((line) => !line.includes(email)) },
  ]);
});

test("a typed letter with a photo of a card pasted in: a drag across part of the card's words takes the letters dragged over, as on a scan (CUJ 12, T25)", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: card });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath(letter));
  await joins(page, letterFile);
  const [picture] = (await storedPage(page, letterFile)).pictures;
  if (picture === undefined) throw new Error("The letter lists no picture");
  await show(page, letterFile);

  // From a third of the way into "Valid" to a third short of the end of "until", whose letters are equal parts of their words.
  const [x0, y0, x1, y1] = dragAlong(cardWords, ["Valid", "until"], picture, 0);
  const by = (x1 - x0) * 0.15;
  await selectText(page, 1, [x0 + by, y0, x1 - by, y1]);
  await pickType(page, "Redacted");

  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page).first()).toContainText("lid unt");
  await expect(marks(page).first()).not.toContainText("Valid");
  await expect(marks(page).first()).not.toContainText("until");
});

const keptByEntry: unknown = Reflect.get(Object(stampEntry.checks.find((check) => check.check === "kept")), "values");
const [stamp] = Array.isArray(keptByEntry) ? keptByEntry.filter((value): value is string => typeof value === "string") : [];
if (stamp === undefined) throw new Error("The stamp's entry keeps no text");
const stampFile = "ocr-stamp-in-word.pdf";
const scanWords = wordsOf(stampEntry.fixture).flatMap(({ words = [] }) => words);

test("a typed stamp inside the box of a scanned word is never taken for OCR characters (T23)", async ({ page }) => {
  await openFixture(page, stampEntry.fixture);
  const stored = await storedPage(page, stampFile);
  const at = stored.text.indexOf(stamp);
  expect(occurrences(stored.text, stamp)).toBe(1);
  // Our layer's ranges are the scan's words, in the page's reading order, and none holds a letter of the stamp, though it lies inside the box of "today".
  expect(stored.ocrWords.map(({ start, end }) => stored.text.slice(start, end)).toSorted()).toEqual(scanWords.map(({ text }) => text).toSorted());
  expect(stored.ocrWords.filter(({ start, end }) => start < at + stamp.length && end > at)).toEqual([]);
});

for (const mode of ["Redact", "Pseudonymise"] as const) {
  test(`a word marked beside a typed stamp on a scan leaves the stamp's letters in the cleaned file, in ${mode}`, async ({ page }) => {
    await openFixture(page, stampEntry.fixture);
    const [picture] = (await storedPage(page, stampFile)).pictures;
    if (picture === undefined) throw new Error("The scan lists no picture");
    await selectText(page, 1, dragAlong(scanWords, ["Sorensen"], picture, 3));
    await pickType(page, "Person");
    await expect(marks(page)).toHaveCount(1);
    await expect(marks(page).first()).toContainText("Sorensen");
    await expect(marks(page).first()).not.toContainText("today");
    await approve(page, undefined);

    const output = await downloadIn(page, mode);
    await expect(warnings(page)).toHaveCount(0);
    await judgeListed(fixturePath(stampEntry.fixture), output, [
      { check: "kept", values: [stamp] },
      { check: "absent", values: ["Sorensen"] },
    ]);
    // The stamp, and the stand-in in Pseudonymise, are the only words the cleaned file carries: our layer is taken out by its ranges, which never held the stamp.
    expect(textOf(output).split(" ").toSorted()).toEqual(mode === "Redact" ? [stamp] : [stamp, "PERSON_1"]);
  });
}
