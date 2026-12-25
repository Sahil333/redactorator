// Selecting and deleting on a scan's OCR text (docs/designs/ocr-and-images.md, slice S2): CUJ 4, on
// lines tilted 2 and 5 degrees, and CUJ 10. The fake engine gives each scan the words its leak
// entries give; the OCR worker, its layer step, the writer and its check are the ones that ship.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { addDocuments, approve, documentId, downloadIn, firstProject, fixturePath, inAccount, markText, oneWordPdf, pickType, printTypes, projectFolder, READER, selectText, show, toScreen, newVersion } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, pointBox, vectors, wordsOf } from "./leakVectors";
import { judgeListed } from "./oracle";

/** The words the fake engine reads on a fixture's pictures. */
const scanWords = (fixture: string) => wordsOf(fixture).flatMap(({ words = [] }) => words);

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

/** The content of the first page of the PDF at `file`, its streams joined. */
function contentOf(file: string): string {
  const document = new mupdf.PDFDocument(readFileSync(file));
  const contents = document.loadPage(0).getObject().get("Contents");
  const streams = contents.isArray() ? Array.from({ length: contents.length }, (_, at) => contents.get(at).readStream().asString()) : [contents.readStream().asString()];
  return streams.join("\n");
}

const number = String.raw`(-?[\d.]+)`;
const degreesOf = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;

/** The turn, in degrees from level, of each four-cornered path the PDF at `file` fills on its first page: the boxes over words of a scan. */
function leaningBoxes(file: string): number[] {
  const filled = new RegExp(String.raw`${number} ${number} m ${number} ${number} l ${number} ${number} l ${number} ${number} l h f`, "g");
  return [...contentOf(file).matchAll(filled)].map((match) => {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = match.slice(1, 5).map(Number);
    return degreesOf(x1 - x0, y1 - y0);
  });
}

/** The turn of each `[PERSON]` type the PDF at `file` prints on its first page, from its text matrix. */
function leaningTypes(file: string): number[] {
  // `[PERSON]` as the writer writes it, a hex string.
  const typed = new RegExp(String.raw`${number} ${number} -?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+ Tm <5b504552534f4e5d> Tj`, "g");
  return [...contentOf(file).matchAll(typed)].map((match) => degreesOf(Number(match[1]), Number(match[2])));
}

const marksPanel = (page: Page) => page.getByRole("complementary", { name: "Marks" });

for (const [degrees, id] of [[2, "ocr-tilt-2-degrees"], [5, "ocr-tilt-5-degrees"]] as const) {
  test(`a name on a scan tilted ${degrees} degrees is selected from its first letter to its last, and redacted under a box that leans with it (CUJ 4)`, async ({ page }) => {
    const vector = entry(id);
    const { mark, value } = vector;
    if (mark === null || !("select" in mark) || value === null) throw new Error("The entry marks no text");
    await openFixture(page, vector.fixture);
    // The drag runs from the name's first letter to its last, and takes the letters it passes over (T25).
    await selectText(page, mark.page, pointBox(mark.select));
    await pickType(page, "Person");
    await expect(marksPanel(page)).toContainText(value);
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

for (const [degrees, id] of [[2, "ocr-tilt-2-degrees"], [5, "ocr-tilt-5-degrees"]] as const) {
  test(`with type printed, each box over a name on a scan tilted ${degrees} degrees prints it along the line`, async ({ page }) => {
    const vector = entry(id);
    const { value } = vector;
    if (value === null) throw new Error("The entry has no value");
    await openFixture(page, vector.fixture);
    await printTypes(page);
    await makeMark(page, vector);
    const output = await downloadIn(page, "Redact");
    // The in-app check read each type back in its leaning box; the outside checker finds the type,
    // and the name gone, as without it.
    await judgeListed(fixturePath(vector.fixture), output, [...vector.checks, { check: "absent", values: value.split(" ") }, { check: "present", text: "[PERSON]" }]);
    const turns = leaningTypes(output);
    expect(turns).toHaveLength(value.split(" ").length);
    for (const turn of turns) expect(Math.abs(Math.abs(turn) - degrees)).toBeLessThan(0.5);
    expect(textOf(output).join("").replace(/\s/g, "")).toBe("[PERSON]".repeat(turns.length));
  });
}

for (const id of ["ocr-part-first-tilt-5", "ocr-part-middle-level"]) {
  test(`${id}: a drag inside a scanned word selects only the letters dragged over, and only their part of the word is redacted (T25, T26)`, async ({ page }) => {
    const vector = entry(id);
    const { mark, value } = vector;
    if (mark === null || !("select" in mark) || value === null) throw new Error("The entry marks no text");
    await openFixture(page, vector.fixture);
    await selectText(page, mark.page, pointBox(mark.select));
    await pickType(page, "Person");
    await expect(marksPanel(page)).toContainText(value);
    const word = scanWords(vector.fixture).find(({ text }) => text.includes(value) && text !== value)?.text;
    if (word === undefined) throw new Error("The value is part of no word");
    await expect(marksPanel(page)).not.toContainText(word);
    await approve(page, undefined);
    const output = await downloadIn(page, "Redact");
    // The marked letters' ink is gone, and the picture outside their part of the word, the word's
    // other letters included, is as it was.
    await judgeListed(fixturePath(vector.fixture), output, vector.checks);
    expect(leaningBoxes(output)).toHaveLength(1);
  });
}

test("a double click on a scanned word selects the whole word, as on typed text (T25)", async ({ page }) => {
  const vector = entry("ocr-part-first-level");
  const { mark } = vector;
  const word = scanWords(vector.fixture).find(({ text }) => text.startsWith("ROSALIND/"));
  if (mark === null || !("select" in mark) || word === undefined) throw new Error("No such word");
  await openFixture(page, vector.fixture);
  await page.getByRole("button", { name: "Select text" }).click();
  // The middle of the entry's selection, which lies inside the word.
  const [x0, y0, x1, y1] = pointBox(mark.select);
  await page.mouse.dblclick(...(await toScreen(page, mark.page, (x0 + x1) / 2, (y0 + y1) / 2)));
  await pickType(page, "Person");
  await expect(marksPanel(page)).toContainText(word.text);
});

test("with type printed, the box over part of a scanned word prints it once, along the line (T26)", async ({ page }) => {
  const vector = entry("ocr-part-last-tilt-5");
  const { value } = vector;
  if (value === null) throw new Error("The entry has no value");
  await openFixture(page, vector.fixture);
  await printTypes(page);
  await makeMark(page, vector);
  const output = await downloadIn(page, "Redact");
  await judgeListed(fixturePath(vector.fixture), output, [...vector.checks, { check: "present", text: "[PERSON]" }]);
  const turns = leaningTypes(output);
  expect(turns).toHaveLength(1);
  for (const turn of turns) expect(Math.abs(Math.abs(turn) - 5)).toBeLessThan(0.5);
  expect(textOf(output).join("").replace(/\s/g, "")).toBe("[PERSON]");
});

for (const mode of ["Redact", "Pseudonymise"] as const) {
  test(`a mark on part of a word of a scan that came with another program's layer takes only the marked letters out of our layer, which stays, in ${mode} (T26, T33)`, async ({ page }) => {
    const vector = entry("ocr-foreign-layer-displaced");
    const { mark } = vector;
    const [first, word] = ["Annika", "Strandberg"].map((text) => scanWords(vector.fixture).find((each) => each.text === text));
    if (mark === null || !("select" in mark) || first === undefined || word === undefined) throw new Error("No such words");
    await openFixture(page, vector.fixture);
    // The entry's box runs from "Annika" to the end of "Strandberg", whose letters are equal parts of it:
    // from a third into its "S" to a third short of the end of its "d".
    const [x0, y0, x1, y1] = pointBox(mark.select);
    const [start, end] = [first.quad[0]?.[0] ?? 0, word.quad[1]?.[0] ?? 0];
    const toPoints = (x: number) => x0 + ((x - start) * (x1 - x0)) / (end - start);
    const from = word.quad[0]?.[0] ?? 0;
    const letter = ((word.quad[1]?.[0] ?? 0) - from) / word.text.length;
    await markText(page, mark.page, [toPoints(from + letter / 3), y0, toPoints(from + 6 * letter - letter / 3), y1], "Person");
    await expect(marksPanel(page)).toContainText("Strand");
    await expect(marksPanel(page)).not.toContainText("Strandberg");
    const output = await downloadIn(page, mode);
    // Our layer leaves in the font the app builds for it, named for the product.
    await judgeListed(fixturePath(vector.fixture), output, [{ check: "absent", values: ["Strand"] }, { check: "kept", values: ["LocalGuardOCR"] }]);
    const text = textOf(output).join("");
    expect(text).toContain("berg");
    expect(text).toContain("Annika");
  });
}

test("a scan that came with no text layer leaves with none, with or without a mark (CUJ 10)", async ({ page }) => {
  const vector = entry("ocr-scan-name-on-page-2");
  await openFixture(page, vector.fixture);
  const unmarked = await downloadIn(page, "Redact");
  expect(textOf(unmarked).join("").trim()).toBe("");
  // Approved for its download, so the mark goes in a draft of version 2.
  await newVersion(page);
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

test("while a name on a scan tilted 5 degrees is dragged over, the selection is drawn by its words' own boxes, which lean as the mark's then do", async ({ page }) => {
  const vector = entry("ocr-tilt-5-degrees");
  const { mark } = vector;
  if (mark === null || !("select" in mark)) throw new Error("The entry marks no text");
  await openFixture(page, vector.fixture);
  const leaning = page.locator(`#page-${mark.page} [style*="rotate"]`);
  // A first selection, put away, so the page's text is here when the drag starts.
  await selectText(page, mark.page, pointBox(mark.select));
  await page.getByRole("combobox", { name: "Type for this mark" }).press("Escape");
  await expect(leaning).toHaveCount(0);

  // From the name's first letter to its last, which takes both its words whole (T25).
  const [x0, y0, x1, y1] = pointBox(mark.select);
  const middle = (y0 + y1) / 2;
  await page.mouse.move(...(await toScreen(page, mark.page, x0 + 1, middle)));
  await page.mouse.down();
  await page.mouse.move(...(await toScreen(page, mark.page, x1 - 1, middle)), { steps: 5 });

  await expect(leaning).toHaveCount(2);
  await page.mouse.up();
  await pickType(page, "Person");
  await expect(leaning).toHaveCount(2);
});

test("a scan whose stored page text is gone is made again when it is opened, its words with it", async ({ page }) => {
  const vector = entry("ocr-tilt-2-degrees");
  await openFixture(page, vector.fixture);
  await addDocuments(page, oneWordPdf);
  await show(page, "one-word.pdf");
  const text = `${await projectFolder(page, firstProject)}/.localguard/${READER}/text/${await documentId(page, firstProject, "ocr-tilt-2.pdf")}.json`;
  await page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    let at = await navigator.storage.getDirectory();
    for (const each of names) at = await at.getDirectoryHandle(each);
    await at.removeEntry(name);
  }, inAccount(text));
  // The first try finds it being made again; once it is, it opens and its words take marks.
  await expect(async () => {
    await show(page, "ocr-tilt-2.pdf");
    await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await makeMark(page, vector);
  await expect(marksPanel(page)).toContainText(vector.value ?? "");
});
