// A file that arrives with another program's text layer over a picture (docs/designs/ocr-and-images.md,
// slice S6): CUJ 9 with OCR on, CUJ 17 with it off, a file the app cleaned added again, and what
// preparation deletes and keeps around such a layer (T30, T31). The fake engine gives a scan the
// words its leak entry gives; preparation, the OCR worker, the writer and its check are the ones that ship.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { addDocuments, approve, documentId, downloadIn, firstProject, fixturePath, inExplorer, openApp, openPdf, projectFolder, READER, removedKinds, saved, show, storedJson, workingCopy } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, vectors, wordsOf } from "./leakVectors";
import { judge, judgeListed } from "./oracle";

const displaced = vectors.find((vector) => vector.id === "ocr-foreign-layer-displaced");
if (displaced === undefined) throw new Error("No leak entry for the displaced layer");

/** The text of the PDF at `path`, as MuPDF reads it, its white space run together. */
function textOf(path: string): string {
  const document = new mupdf.PDFDocument(readFileSync(path));
  const pages = Array.from({ length: document.countPages() }, (_, index) => document.loadPage(index).toStructuredText("preserve-whitespace").asText());
  return pages.join(" ").replace(/\s+/g, " ").trim();
}

/** The text of the document `file` as its stored reading holds it, its white space run together. */
async function storedTextOf(page: Page, file: string): Promise<string> {
  const reading = await storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/${READER}/text/${await documentId(page, firstProject, file)}.json`);
  const pages: unknown = typeof reading === "object" && reading !== null ? Reflect.get(reading, "pages") : undefined;
  if (!Array.isArray(pages)) throw new Error("No stored pages");
  return pages
    .map((each: unknown) => {
      const chars: unknown = typeof each === "object" && each !== null ? Reflect.get(each, "chars") : undefined;
      return Array.isArray(chars) ? chars.join("") : "";
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The scan's words as our reading gives them, the name left out. */
const ourWords = "Visit record Patient: Seen by the nurse at ten.";

/** Adds fixture `name` with OCR off: its stored working copy, and the kinds preparing it recorded. */
async function prepared(page: Page, name: string): Promise<{ readonly working: string; readonly kinds: unknown[] }> {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/${name}`));
  await saved(page);
  return { working: await workingCopy(page, firstProject, name), kinds: await removedKinds(page, firstProject, name) };
}

test("with OCR on, a scan with another program's layer is marked on our reading, and its cleaned file carries our layer without the name and none of theirs (CUJ 9)", async ({ page }) => {
  await openFixture(page, displaced.fixture);
  await makeMark(page, displaced);
  // The approval lists the layer that preparing the file deleted.
  await approve(page, /Text another program read from the picture: removed/);
  const output = await downloadIn(page, "Redact");
  await judgeListed(fixturePath(displaced.fixture), output, displaced.checks);
  // Ours, once: the other program's layer held the same words, set off from the print.
  expect(textOf(output)).toBe(ourWords);
});

test("with OCR on and no mark, the cleaned file of a scan that came with a layer is the working copy, carrying our whole layer and none of theirs (T33)", async ({ page }) => {
  await openFixture(page, displaced.fixture);
  const output = await downloadIn(page, "Redact");
  expect(textOf(output)).toBe("Visit record Patient: Annika Strandberg Seen by the nurse at ten.");
  // Their layer, set 6 pt right and 9 pt down from the print, is gone: every letter left lies in one of our words' boxes.
  // The scan's picture is 1020 pixels across a 612-point page.
  const words = wordsOf(displaced.fixture).flatMap(({ words: each = [] }) => each.map(({ quad }) => quad.map(([x = 0, y = 0]): [number, number] => [x * 0.6, y * 0.6])));
  const letters = new mupdf.PDFDocument(readFileSync(output)).loadPage(0).toStructuredText("preserve-whitespace");
  const outside: string[] = [];
  letters.walk({
    onChar(c, _origin, _font, _size, quad) {
      const [cx, cy] = [(quad[0] + quad[6]) / 2, (quad[1] + quad[7]) / 2];
      const within = words.some((box) => cx >= Math.min(...box.map(([x]) => x)) && cx <= Math.max(...box.map(([x]) => x)) && cy >= Math.min(...box.map(([, y]) => y)) && cy <= Math.max(...box.map(([, y]) => y)));
      if (c.trim() !== "" && !within) outside.push(c);
    },
  });
  expect(outside).toEqual([]);
});

test("with OCR off, a scan with another program's layer joins at once with no text, and leaves with none (CUJ 17)", async ({ page }) => {
  const file = basename(displaced.fixture);
  const { working, kinds } = await prepared(page, file);
  expect(kinds).toContain("foreign-text-layer");
  await judge(fixturePath(displaced.fixture), working, [{ check: "absent", values: ["Annika Strandberg", "Visit record", "Seen by the nurse"] }]);
  expect(await storedTextOf(page, file)).toBe("");
  await show(page, file);
  expect(textOf(await downloadIn(page, "Redact"))).toBe("");
});

test("a file the app cleaned, added again, has our old layer deleted and is read afresh", async ({ page }) => {
  await openFixture(page, displaced.fixture);
  await makeMark(page, displaced);
  const cleaned = await downloadIn(page, "Redact");
  const file = basename(cleaned);
  await addDocuments(page, cleaned);
  await expect(inExplorer(page, file)).toContainText(/Not started|In review/, { timeout: 15000 });
  expect(await removedKinds(page, firstProject, file)).toContain("foreign-text-layer");
  // Its text is the new reading alone, which the fake engine gives with the name.
  expect(await storedTextOf(page, file)).toBe("Visit record Patient: Annika Strandberg Seen by the nurse at ten.");
});

test("a stamp drawn after a layer that the picture covers stays", async ({ page }) => {
  const { working, kinds } = await prepared(page, "ocr-foreign-stamp.pdf");
  expect(kinds).toContain("foreign-text-layer");
  expect(kinds).not.toContain("text-over-foreign-layer");
  expect(textOf(working)).toBe("APPROVED 4400 7301");
  await judge(fixturePath("fixtures/ocr-foreign-stamp.pdf"), working, [{ check: "absent", values: ["Teodor Malinowski", "Leave request"] }]);
});

test("a stamp printed over a layer's words stays", async ({ page }) => {
  const { working, kinds } = await prepared(page, "ocr-foreign-stamp-over.pdf");
  expect(kinds).toContain("foreign-text-layer");
  expect(kinds).not.toContain("text-over-foreign-layer");
  expect(textOf(working)).toBe("PAID");
  await judge(fixturePath("fixtures/ocr-foreign-stamp-over.pdf"), working, [{ check: "absent", values: ["Imogen Rask"] }]);
});

test("text filled with no opacity, drawn after the picture, is deleted", async ({ page }) => {
  const { working, kinds } = await prepared(page, "ocr-foreign-clear.pdf");
  expect(kinds).toContain("foreign-text-layer");
  expect(textOf(working)).toBe("");
  await judge(fixturePath("fixtures/ocr-foreign-clear.pdf"), working, [{ check: "absent", values: ["Imogen Rask"] }]);
});

test("a layer letter that only touches the picture's edge is deleted, and a visible letter over it goes with it and is listed", async ({ page }) => {
  const { working, kinds } = await prepared(page, "ocr-foreign-edge.pdf");
  expect(kinds).toEqual(expect.arrayContaining(["foreign-text-layer", "text-over-foreign-layer"]));
  expect(textOf(working)).toBe("Statement of account");
  await judge(fixturePath("fixtures/ocr-foreign-edge.pdf"), working, [{ check: "absent", values: ["Imogen Rask", "Account holder"] }]);
  await show(page, "ocr-foreign-edge.pdf");
  await approve(page, /Visible text printed over that text: removed/);
});

test("a typed form over a background picture keeps every letter and space where it was", async ({ page }) => {
  const fixture = fixturePath("fixtures/ocr-typed-over-picture.pdf");
  const { working, kinds } = await prepared(page, "ocr-typed-over-picture.pdf");
  expect(kinds).not.toContain("foreign-text-layer");
  const read = (path: string) => new mupdf.PDFDocument(readFileSync(path)).loadPage(0).toStructuredText("preserve-whitespace").asText();
  expect(read(working)).toBe(read(fixture));
  await judge(fixture, working, [{ check: "positions", words: [] }]);
});

test("a heading drawn twice a little apart over a picture, as a program draws bold, keeps both copies where they were", async ({ page }) => {
  const fixture = fixturePath("fixtures/ocr-twice-drawn.pdf");
  const { working, kinds } = await prepared(page, "ocr-twice-drawn.pdf");
  expect(kinds).not.toContain("foreign-text-layer");
  await judge(fixture, working, [{ check: "positions", words: [] }]);
});
