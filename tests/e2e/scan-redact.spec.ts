// Selecting and deleting on a scan's OCR text (docs/designs/ocr-and-images.md, slice S2): CUJ 4, on
// lines tilted 2 and 5 degrees, and CUJ 10. The fake engine gives each scan the words its leak
// entries give; the OCR worker, its layer step, the writer and its check are the ones that ship.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { approve, downloadIn, fixturePath, pickType, selectText, showOriginal, type PointBox } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, vectors } from "./leakVectors";
import { judgeListed } from "./oracle";

const entry = (id: string) => {
  const found = vectors.find((vector) => vector.id === id);
  if (found === undefined) throw new Error(`No leak entry ${id}`);
  return found;
};

/** Every character each page of the PDF at `path` holds, as MuPDF reads it. */
function textOf(path: string): string[] {
  const document = new mupdf.PDFDocument(readFileSync(path));
  return Array.from({ length: document.countPages() }, (_, index) => document.loadPage(index).toStructuredText("preserve-whitespace").asText());
}

/** The turn, in degrees from level, of each four-cornered path the PDF at `file` fills on its first page: the boxes over words of a scan. */
function leaningBoxes(file: string): number[] {
  const document = new mupdf.PDFDocument(readFileSync(file));
  const contents = document.loadPage(0).getObject().get("Contents");
  const streams = contents.isArray() ? Array.from({ length: contents.length }, (_, at) => contents.get(at).readStream().asString()) : [contents.readStream().asString()];
  const number = String.raw`(-?[\d.]+)`;
  const filled = new RegExp(String.raw`${number} ${number} m ${number} ${number} l ${number} ${number} l ${number} ${number} l h f`, "g");
  return [...streams.join("\n").matchAll(filled)].map((match) => {
    const [x0, y0, x1, y1] = match.slice(1, 5).map(Number);
    return (Math.atan2((y1 ?? 0) - (y0 ?? 0), (x1 ?? 0) - (x0 ?? 0)) * 180) / Math.PI;
  });
}

/** The box `select` cut short by `by` points at each end, so a drag starts and ends inside the name's words. */
const inside = ([x0, y0, x1, y1]: PointBox, by: number): PointBox => [x0 + by, y0, x1 - by, y1];

const markName = (page: Page) => page.getByRole("complementary", { name: "Marks" });

for (const [degrees, id] of [[2, "ocr-tilt-2-degrees"], [5, "ocr-tilt-5-degrees"]] as const) {
  test(`a name on a scan tilted ${degrees} degrees is selected whole, and redacted under a box that leans with it (CUJ 4)`, async ({ page }) => {
    const vector = entry(id);
    const { mark, value } = vector;
    if (mark === null || !("select" in mark) || value === null) throw new Error("The entry marks no text");
    const [x0, y0, x1, y1] = mark.select;
    if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) throw new Error("A mark needs four numbers");
    await openFixture(page, vector.fixture);
    // The drag starts and ends inside the name's words, and takes them whole (T25).
    await selectText(page, mark.page, inside([x0, y0, x1, y1], 12));
    await pickType(page, "Person");
    await expect(markName(page)).toContainText(value);
    await approve(page, undefined);
    const output = await downloadIn(page, "Redact");
    // Written, not refused: the name's ink is gone from the picture, the padded region around it is
    // blank, and the picture elsewhere, the lines above and below included, is as it was.
    await judgeListed(fixturePath(vector.fixture), output, [...vector.checks, { check: "absent", values: value.split(" ") }]);
    // One box a word of the name, each turned as its line is.
    const turns = leaningBoxes(output);
    expect(turns).toHaveLength(value.split(" ").length);
    for (const turn of turns) expect(Math.abs(Math.abs(turn) - degrees)).toBeLessThan(0.5);
    // No text layer leaves with the file (T34).
    expect(textOf(output).join("").trim()).toBe("");
  });
}

test("a scan that came with no text layer leaves with none, with or without a mark (CUJ 10)", async ({ page }) => {
  const vector = entry("ocr-scan-name-on-page-2");
  await openFixture(page, vector.fixture);
  const unmarked = await downloadIn(page, "Redact");
  expect(textOf(unmarked).join("").trim()).toBe("");
  await showOriginal(page);
  await makeMark(page, vector);
  const marked = await downloadIn(page, "Redact");
  expect(textOf(marked).join("").trim()).toBe("");
});

test("the marked words of a scan are drawn on the page by their own boxes, which lean with their line", async ({ page }) => {
  const vector = entry("ocr-tilt-5-degrees");
  await openFixture(page, vector.fixture);
  await makeMark(page, vector);
  const shown = page.locator(`#page-${vector.mark?.page ?? 1} [style*="rotate"]`);
  await expect(shown).toHaveCount(2);
});
