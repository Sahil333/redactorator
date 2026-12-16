// Pseudonymise on a scan's OCR text and on a turned line of typed text (docs/designs/ocr-and-images.md,
// slice S7): CUJ 13 at 0, 2 and 5 degrees, with restore, and CUJ 16 in both modes. The fake engine gives each scan
// the words its leak entries give; the OCR worker, its layer step, the writer and its check are the
// ones that ship.
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import * as mupdf from "mupdf";
import { downloadIn, fixturePath, restorePasted, restoreResult } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, vectors } from "./leakVectors";
import { judgeListed } from "./oracle";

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
