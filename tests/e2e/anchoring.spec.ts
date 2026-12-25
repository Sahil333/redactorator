// Marks staying on their words when a build reads text otherwise (docs/designs/pdf-leak-suite.md,
// part 4): storage written by the build before reader tags, fixtures/golden/pre-phase-3/, opened
// by this one.
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { parseProject4, parseTexts } from "../../engine/core/formats/project";
import { isPageIndex } from "../../engine/model/geometry";
import { rangeText } from "../../engine/model/pageText";
import { applyAndDownload, crossPagePdf, eyeButton, filesIn, inAccount, janeRoe, loadStorage, markText, marks, oneWordPdf, openApp, saved, show, storedFiles, storedNamesIn, READER } from "./app";
import { test } from "./coverage";
import { holdPreparation } from "./fakes";
import { judge } from "./oracle";

const prePhase3 = new URL("../../fixtures/golden/pre-phase-3/", import.meta.url).pathname;
const decoder = new TextDecoder();

test("a project stored before reader tags keeps its older files, and its marks on their words, and exports clean", async ({ page }) => {
  await openApp(page);
  await loadStorage(page, prePhase3);
  await page.getByRole("button", { name: "cross-page", exact: true }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await show(page, "cross-page.pdf");
  await expect(marks(page)).toHaveText([/Jane Roe,/]);
  await saved(page);

  // The older build's files are as it left them, and this build's are in a folder of their own.
  const stored = await storedFiles(page);
  const before = await filesIn(join(prePhase3, "cross-page/.localguard"));
  for (const [path, bytes] of before) expect(stored.get(`cross-page/.localguard/${path}`), path).toEqual(new Uint8Array(bytes));
  expect(await storedNamesIn(page, inAccount("cross-page/.localguard"))).toContain(READER);

  // Every text piece reads, in the text this build stored, as the letters it was made on.
  const read = parseProject4(decoder.decode(stored.get(`cross-page/.localguard/project-4.json`)));
  if (typeof read === "string") throw new Error(`The migrated project is ${read}`);
  const { project } = read;
  const pieces = project.documents.flatMap((document) =>
    document.marks.flatMap((mark) => (mark.target.kind === "text" ? mark.target.pieces.map((piece) => ({ document, piece })) : [])),
  );
  expect(pieces.length).toBeGreaterThan(0);
  for (const { document, piece } of pieces) {
    const texts = parseTexts(decoder.decode(stored.get(`cross-page/.localguard/${READER}/text/${document.id}.json`)), document.pages);
    if (typeof texts === "string") throw new Error(`${document.file}'s text is ${texts}`);
    const text = isPageIndex(piece.page) ? texts.pages[piece.page] : undefined;
    expect(piece.text, document.file).not.toBe("");
    expect(text && rangeText(text, piece.start, piece.end), document.file).toBe(piece.text);
  }

  // The mark across the page break still removes both its words, and nothing else moves.
  const output = await applyAndDownload(page);
  await judge(crossPagePdf, output, [
    { check: "absent", values: ["Jane", "Roe,"] },
    { check: "positions", words: ["Jane", "Roe,"] },
  ]);
});

test("while its documents are prepared again for this build, the status line says so (CUJ 5)", async ({ page }) => {
  const release = await holdPreparation(page);
  await openApp(page);
  await loadStorage(page, prePhase3);
  await page.getByRole("button", { name: "cross-page", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Updating documents…");
  await release();
  await expect(page.getByRole("status")).toHaveText(/^Page 1 of/);
});

test("a mark whose offsets point at other letters in this build's text is placed on its words again", async ({ page }) => {
  // The older build's project, with one-word.pdf's "Jane Roe" three characters off, as if that
  // build had read the page with three more characters before it.
  const storage = await mkdtemp(join(tmpdir(), "pre-phase-3-"));
  await cp(prePhase3, storage, { recursive: true });
  const file = join(storage, "cross-page/.localguard/project.json");
  const project: unknown = JSON.parse(await readFile(file, "utf8"));
  const documents: unknown = typeof project === "object" && project !== null ? Reflect.get(project, "documents") : undefined;
  const oneWord: unknown = Array.isArray(documents) ? documents.find((each: unknown) => Reflect.get(Object(each), "file") === "one-word.pdf") : undefined;
  const marked: unknown = Reflect.get(Object(oneWord), "marks");
  const jane: unknown = Array.isArray(marked) ? marked.find((mark: unknown) => Reflect.get(Object(Reflect.get(Object(mark), "target")), "text") === "Jane Roe") : undefined;
  const [piece]: unknown[] = Reflect.get(Object(Reflect.get(Object(jane), "target")), "pieces");
  Reflect.set(Object(piece), "start", Number(Reflect.get(Object(piece), "start")) - 3);
  Reflect.set(Object(piece), "end", Number(Reflect.get(Object(piece), "end")) - 3);
  await writeFile(file, JSON.stringify(project));

  await openApp(page);
  await loadStorage(page, storage);
  await page.getByRole("button", { name: "cross-page", exact: true }).click();
  // Its documents are prepared again for this build first; until then none can be switched to.
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await show(page, "one-word.pdf");
  await expect(marks(page)).toHaveText([/Jane Roe/, /Dear/]);
  await saved(page);

  const output = await applyAndDownload(page);
  await judge(oneWordPdf, output, [
    { check: "absent", values: ["Jane Roe", "Dear"] },
    { check: "positions", words: ["Jane Roe", "Dear"] },
  ]);
});

test("a mark whose stored letters are on its page no more is lost: the panel says mark it again, and Preview refuses", async ({ page }) => {
  // The older build's reading of cross-page.pdf, with the letters under the first piece of the
  // "Jane Roe," mark across the page break changed, as if that build had read other letters there.
  const storage = await mkdtemp(join(tmpdir(), "pre-phase-3-"));
  await cp(prePhase3, storage, { recursive: true });
  const file = join(storage, "cross-page/.localguard/text/fa7f4a62-dcf3-40fa-81fc-84eca19027d8.json");
  const reading: unknown = JSON.parse(await readFile(file, "utf8"));
  const [first]: unknown[] = Reflect.get(Object(reading), "pages");
  const chars: unknown = Reflect.get(Object(first), "chars");
  if (!Array.isArray(chars) || chars.slice(84, 88).join("") !== "Jane") throw new Error("The stored reading is not as this test expects");
  chars.splice(84, 4, ..."Joan");
  await writeFile(file, JSON.stringify(reading));

  await openApp(page);
  await loadStorage(page, storage);
  await page.getByRole("button", { name: "cross-page", exact: true }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await show(page, "cross-page.pdf");
  await expect(marks(page)).toHaveText([/Mark again/]);

  await eyeButton(page).click();

  // The project was taken over with an approved document, which also says so once.
  await expect(page.getByRole("alert").filter({ hasText: "no longer matches" })).toHaveText("A mark on page 1 no longer matches the page. Mark it again.");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("marking a lost mark's word again takes its place, and the cleaned file then passes (CUJ 7)", async ({ page }) => {
  // The older build's "Jane Roe" in one-word.pdf, three characters off and with its box moved past
  // "thank you", so neither its offsets nor its box find it in this build's text.
  const storage = await mkdtemp(join(tmpdir(), "pre-phase-3-"));
  await cp(prePhase3, storage, { recursive: true });
  const file = join(storage, "cross-page/.localguard/project.json");
  const project: unknown = JSON.parse(await readFile(file, "utf8"));
  const documents: unknown = Reflect.get(Object(project), "documents");
  const oneWord: unknown = Array.isArray(documents) ? documents.find((each: unknown) => Reflect.get(Object(each), "file") === "one-word.pdf") : undefined;
  const marked: unknown = Reflect.get(Object(oneWord), "marks");
  const jane: unknown = Array.isArray(marked) ? marked.find((mark: unknown) => Reflect.get(Object(Reflect.get(Object(mark), "target")), "text") === "Jane Roe") : undefined;
  const [piece]: unknown[] = Reflect.get(Object(Reflect.get(Object(jane), "target")), "pieces");
  Reflect.set(Object(piece), "start", Number(Reflect.get(Object(piece), "start")) - 3);
  Reflect.set(Object(piece), "end", Number(Reflect.get(Object(piece), "end")) - 3);
  Reflect.set(Object(piece), "boxes", [{ x0: 230, y0: 99.1, x1: 290, y1: 115.6 }]);
  await writeFile(file, JSON.stringify(project));

  await openApp(page);
  await loadStorage(page, storage);
  await page.getByRole("button", { name: "cross-page", exact: true }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await show(page, "one-word.pdf");
  await expect(marks(page).filter({ hasText: "Mark again" })).toHaveText([/Jane Roe/]);

  await markText(page, 1, janeRoe, "Person");

  await expect(marks(page)).toHaveCount(2);
  await expect(marks(page).filter({ hasText: "Mark again" })).toHaveCount(0);
  // Until the project opens again, Approve stays off saying a place no longer matches the page,
  // though the lost mark's place is taken (seen 25 December 2026, reported to the owner).
  await saved(page);
  await page.reload();
  await show(page, "one-word.pdf");
  await expect(marks(page)).toHaveCount(2);
  const output = await applyAndDownload(page);
  await judge(oneWordPdf, output, [
    { check: "absent", values: ["Jane Roe", "Dear"] },
    { check: "positions", words: ["Jane Roe", "Dear"] },
  ]);
});
