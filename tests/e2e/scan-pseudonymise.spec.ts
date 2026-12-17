// Pseudonymise on a scan's OCR text and on a turned line of typed text (docs/designs/ocr-and-images.md,
// slice S7): CUJ 13 at 0, 2 and 5 degrees, with restore, and CUJ 16 in both modes. The fake engine gives each scan
// the words its leak entries give; the OCR worker, its layer step, the writer and its check are the
// ones that ship.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Locator } from "@playwright/test";
import * as mupdf from "mupdf";
import { addDocuments, downloadButton, downloadIn, eyeButton, fixturePath, markText, oneWordPdf, restorePasted, restoreResult, saveFile, setMode, show, showCleaned, type PointBox } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, vectors } from "./leakVectors";
import { judgeListed, regionOf } from "./oracle";

const entry = (id: string) => {
  const found = vectors.find((vector) => vector.id === id);
  if (found === undefined) throw new Error(`No leak entry ${id}`);
  return found;
};

/** The letters of each page of the PDF at `path`, as MuPDF reads them, with where each starts. */
function lettersOf(path: string): { readonly c: string; readonly origin: readonly [number, number] }[][] {
  const document = new mupdf.PDFDocument(readFileSync(path));
  return Array.from({ length: document.countPages() }, (_, index) => {
    const letters: { c: string; origin: readonly [number, number] }[] = [];
    document.loadPage(index).toStructuredText("preserve-whitespace").walk({
      onChar(c, origin) {
        if (c.trim() !== "") letters.push({ c, origin: [origin[0], origin[1]] });
      },
    });
    return letters;
  });
}

/** The turn, in degrees from level, of a row of letters: from its first letter's start to its last's. */
function turnOf(letters: readonly { readonly origin: readonly [number, number] }[]): number {
  const [first, last] = [letters[0], letters.at(-1)];
  if (first === undefined || last === undefined) throw new Error("No letters");
  return (Math.atan2(first.origin[1] - last.origin[1], last.origin[0] - first.origin[0]) * 180) / Math.PI;
}

for (const [degrees, id] of [[0, "ocr-scan-name-on-page-2"], [2, "ocr-tilt-2-degrees"], [5, "ocr-tilt-5-degrees"]] as const) {
  test(`CUJ 13: a name on a scan tilted ${degrees} degrees is written as its stand-in along the line, the region around it blank, and a reply restores it`, async ({ page }) => {
    const vector = entry(id);
    const { value, mark } = vector;
    if (value === null || mark === null || !("pseudonymise" in vector)) throw new Error("The entry marks no text");
    await openFixture(page, vector.fixture);
    await makeMark(page, vector);
    const output = await downloadIn(page, "Pseudonymise");
    // Written, not refused: the name's ink is gone from the picture and the padded region around it
    // is blank, as the entry's own checks in Pseudonymise say.
    await judgeListed(fixturePath(vector.fixture), output, [...vector.pseudonymise.checks, { check: "absent", values: value.split(" ") }]);
    // The stand-in is the only text the file carries, on the name's page, leaning as its line does (T36).
    const pages = lettersOf(output);
    expect(pages.map((letters) => letters.map(({ c }) => c).join(""))).toEqual(pages.map((_, index) => (index === mark.page - 1 ? "PERSON_1" : "")));
    expect(Math.abs(turnOf(pages[mark.page - 1] ?? []) - degrees)).toBeLessThan(0.5);
    // An AI's reply that names the stand-in comes back with the name.
    await restorePasted(page, "The claim was filed by PERSON_1 last week.");
    await expect(restoreResult(page)).toHaveText(`The claim was filed by ${value} last week.`);
  });
}

/** The turn, in degrees from level, at which `element` is drawn on screen. */
const drawnTurn = (element: Locator) =>
  element.evaluate((node) => {
    const { a, b } = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    return (Math.atan2(b, a) * 180) / Math.PI;
  });

/** The lower start of the first letter, and the lower end of the last, of the stand-in written on page `index` of the PDF at `path`. */
function writtenFoot(path: string, index: number): [number, number][] {
  const feet: [number, number][] = [];
  new mupdf.PDFDocument(readFileSync(path)).loadPage(index).toStructuredText("preserve-whitespace").walk({
    onChar(c, _origin, _font, _size, quad) {
      if (c.trim() !== "") feet.push([quad[4], quad[5]], [quad[6], quad[7]]);
    },
  });
  const [first, last] = [feet[0], feet.at(-1)];
  if (first === undefined || last === undefined) throw new Error("No stand-in written");
  return [first, last];
}

/** The lower start and lower end, in points on its page, of `element`, drawn turned about its upper start. */
const drawnFoot = (element: Locator) =>
  element.evaluate((node) => {
    const frame = node.closest<HTMLElement>("[data-points-wide]");
    if (frame === null) throw new Error("Not on a page");
    const style = getComputedStyle(node);
    const [left, top, width, height] = [Number.parseFloat(style.left), Number.parseFloat(style.top), Number.parseFloat(style.width), Number.parseFloat(style.height)];
    const { a: cos, b: sin } = new DOMMatrixReadOnly(style.transform);
    const k = frame.getBoundingClientRect().width / Number(frame.dataset.pointsWide);
    const [x, y] = [(left - height * sin) / k, (top + height * cos) / k];
    return [
      [x, y],
      [x + (width * cos) / k, y + (width * sin) / k],
    ];
  });

test("on the pseudonymised pages of a scan tilted 5 degrees, the stand-in's underline runs along the foot of its letters, also after another tab, and still shows its details on hover and focus", async ({ page }) => {
  const vector = entry("ocr-tilt-5-degrees");
  const pageNumber = vector.mark?.page ?? 1;
  await openFixture(page, vector.fixture);
  await addDocuments(page, oneWordPdf);
  await show(page, basename(vector.fixture));
  await makeMark(page, vector);
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());

  const underline = page.locator(`#page-${pageNumber}`).getByRole("button", { name: "PERSON_1", exact: true });
  await expect(underline).toHaveCSS("border-bottom-style", "dotted");
  expect(Math.abs(Math.abs(await drawnTurn(underline)) - 5)).toBeLessThan(0.5);
  // It runs along the foot of the stand-in's letters, from the first to the last.
  const drawn = await drawnFoot(underline);
  writtenFoot(output, pageNumber - 1).forEach(([x, y], end) => expect(Math.hypot(x - (drawn[end]?.[0] ?? NaN), y - (drawn[end]?.[1] ?? NaN))).toBeLessThan(1));
  const details = page.getByRole("tooltip");
  await underline.hover();
  await expect(details).toContainText(vector.value ?? "");
  // The details open under the stand-in's box, at its start.
  const [under, box] = [await underline.boundingBox(), await details.boundingBox()];
  expect(Math.abs((box?.x ?? NaN) - (under?.x ?? NaN))).toBeLessThan(1.5);
  expect(Math.abs((box?.y ?? NaN) - ((under?.y ?? NaN) + (under?.height ?? NaN) + 4))).toBeLessThan(1.5);
  await page.mouse.move(0, 0);
  await expect(details).toHaveCount(0);
  await underline.focus();
  await expect(details).toContainText(vector.value ?? "");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);

  // Back from another tab, the page is shown from the kept file without its original first.
  await show(page, "one-word.pdf");
  await show(page, basename(vector.fixture));
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => Math.abs(Math.abs(await drawnTurn(underline)) - 5)).toBeLessThan(0.5);
});

/** The turn, in degrees from level, of each four-cornered path the PDF at `path` fills on its first page: the boxes that lean. */
function leaningBoxes(path: string): number[] {
  const contents = new mupdf.PDFDocument(readFileSync(path)).loadPage(0).getObject().get("Contents");
  const content = (contents.isArray() ? Array.from({ length: contents.length }, (_, at) => contents.get(at)) : [contents]).map((stream) => stream.readStream().asString()).join("\n");
  const number = String.raw`(-?[\d.]+)`;
  const filled = new RegExp(String.raw`${number} ${number} m ${number} ${number} l ${number} ${number} l ${number} ${number} l h f`, "g");
  return [...content.matchAll(filled)].map((match) => (Math.atan2(Number(match[4]) - Number(match[2]), Number(match[3]) - Number(match[1])) * 180) / Math.PI);
}

test("CUJ 16, in Redact: a name on a typed line turned 5 degrees is deleted under a box that leans with the line, and the words beside it stay", async ({ page }) => {
  const vector = entry("ocr-typed-turned-line");
  await openFixture(page, vector.fixture);
  await makeMark(page, vector);
  const output = await downloadIn(page, "Redact");
  await judgeListed(fixturePath(vector.fixture), output, vector.checks);
  expect(lettersOf(output).flat().map(({ c }) => c).join("")).toBe("NoticeoftransferCopytoandthebank");
  const turns = leaningBoxes(output);
  expect(turns).toHaveLength(1);
  for (const turn of turns) expect(Math.abs(Math.abs(turn) - 5)).toBeLessThan(0.5);
});

test("CUJ 16: a name on a typed line turned 5 degrees is deleted in Pseudonymise with nothing in its place, and the words beside it stay", async ({ page }) => {
  const vector = entry("ocr-typed-turned-line");
  if (!("pseudonymise" in vector)) throw new Error("The entry says nothing of Pseudonymise");
  await openFixture(page, vector.fixture);
  await makeMark(page, vector);
  const output = await downloadIn(page, "Pseudonymise");
  await judgeListed(fixturePath(vector.fixture), output, [...vector.pseudonymise.checks, { check: "absent", values: ["PERSON_1"] }]);
  const text = lettersOf(output).flat().map(({ c }) => c).join("");
  expect(text).toBe("NoticeoftransferCopytoandthebank");
});

// A name OCR reads in two pieces on neighbouring lines, with a reference read between them
// (docs/designs/ocr-and-images.md, T35, as the author narrowed it on 16 December 2026). The leak suite
// judges the entry's one mark over both pieces and the reference, which writes one stand-in; a leak
// entry holds one mark, so the file in which each piece is marked alone, and takes a stand-in of
// its own, is judged here.
const twoPieces = entry("ocr-value-in-two-pieces");
// The fixture's pictures are 120 pixels an inch on a page of 612 points.
const POINTS_A_PIXEL = 612 / 1020;

/** The upright box, in points, of the entry's words that spell `piece`, on one line: what a user drags along to mark it. */
function pieceBox(piece: string): PointBox {
  if (!("words" in twoPieces)) throw new Error("The entry gives no words");
  const texts = piece.split(" ");
  const words = twoPieces.words[0]?.words ?? [];
  const at = words.findIndex((_, index) => texts.every((text, offset) => words[index + offset]?.text === text));
  if (at === -1) throw new Error(`${piece} is not read on the page`);
  const corners = words.slice(at, at + texts.length).flatMap(({ quad }) => quad.map(([x, y]) => [(x ?? 0) * POINTS_A_PIXEL, (y ?? 0) * POINTS_A_PIXEL] as const));
  return [Math.min(...corners.map(([x]) => x)), Math.min(...corners.map(([, y]) => y)), Math.max(...corners.map(([x]) => x)), Math.max(...corners.map(([, y]) => y))];
}

const pieces = ["Rosamund Winterbourne", "Okonkwo-Lindqvist"] as const;
const pieceWords = pieces.flatMap((piece) => piece.split(" "));

test("a name read in two pieces, each marked, is written in Redact with each piece's ink gone", async ({ page }) => {
  await openFixture(page, twoPieces.fixture);
  for (const piece of pieces) await markText(page, 1, pieceBox(piece), "Person");
  const output = await downloadIn(page, "Redact");
  await judgeListed(fixturePath(twoPieces.fixture), output, [...twoPieces.checks, { check: "absent", values: pieceWords }]);
});

test("a name read in two pieces, each marked, is written in Pseudonymise with a stand-in for each on neighbouring lines, not refused for their reaching each other", async ({ page }) => {
  if (!("pseudonymise" in twoPieces)) throw new Error("The entry says nothing of Pseudonymise");
  await openFixture(page, twoPieces.fixture);
  for (const piece of pieces) await markText(page, 1, pieceBox(piece), "Person");
  const output = await downloadIn(page, "Pseudonymise");
  // The only text the file carries is the two stand-ins, one on each piece's line, the second below the first.
  const letters = lettersOf(output)[0] ?? [];
  const lines = [...Map.groupBy(letters, ({ origin }) => Math.round(origin[1]))].toSorted(([a], [b]) => a - b);
  const standIns = lines.map(([, row]) => row.map(({ c }) => c).join(""));
  expect(standIns.toSorted()).toEqual(["PERSON_1", "PERSON_2"]);
  const [upper, lower] = lines.map(([baseline]) => baseline);
  if (upper === undefined || lower === undefined) throw new Error("No stand-ins");
  // One line apart: the pieces' baselines are 26 pixels apart on the scan, about 16 points.
  expect(lower - upper).toBeGreaterThan(5);
  expect(lower - upper).toBeLessThan(25);
  const standInChecks = pieces.map((piece, at) => {
    const [x0, y0, , y1] = pieceBox(piece);
    // From the piece's start, as high as its word box, and far enough along for its stand-in.
    return { check: "stand-in", region: regionOf([x0 - 1, y0, x0 + 6 * (y1 - y0), y1]), standIn: standIns[at] };
  });
  await judgeListed(fixturePath(twoPieces.fixture), output, [...twoPieces.pseudonymise.checks, { check: "absent", values: pieceWords }, ...standInChecks]);
});
