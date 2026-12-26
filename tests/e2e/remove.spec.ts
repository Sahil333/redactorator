// Removing a document from a project, and adding its file again (docs/designs/ocr-and-images.md,
// slice S4): CUJ 14 and the end of CUJ 7, what removal deletes and what it leaves (T40), and the
// same file taking its old id (T43). The fake engine reads the scans; the OCR worker and its layer
// step are the ones that ship.
import { copyFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  approve,
  documentButtons,
  documentId,
  downloadIn,
  explorer,
  firstProject,
  fixturePath,
  inAccount,
  inExplorer,
  letterA,
  markText,
  marks,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  pickType,
  projectFile,
  projectFolder,
  saved,
  selectText,
  show,
  storedFiles,
  storedPages,
  openStandIns,
  standInRows,
  storedText,
  twoPagePdf,
  hideAll,
  type PointBox,
  asks,
} from "./app";
import { chooseProfile, findingRows, findingsPanel, openWithModel, runButton, sectionHeader, statement } from "./auto";
import { fakeOcrEngine, holdPreparation, readAs } from "./fakes";
import { pointBox, vectors, wordsOf } from "./leakVectors";

const scan = "ocr-scan.pdf";
const scanPdf = fixturePath(`fixtures/${scan}`);
const scanWords = wordsOf(`fixtures/${scan}`);

/** The scan's words, with "Desmond Achterberg" on page 2 read as "Jane Roe", the value one-word.pdf holds. */
const janeRoeOnPage2 = readAs(scanWords, 2, { Desmond: "Jane", Achterberg: "Roe" });

/** Where the scan's name on page 2 is, as its leak entry selects it, cut short at each end so a drag starts and ends inside its words. */
const nameOnPage2: PointBox = (() => {
  const mark = vectors.find((vector) => vector.id === "ocr-scan-name-on-page-2")?.mark;
  if (mark === null || mark === undefined || !("select" in mark)) throw new Error("The scan's leak entry selects no name");
  const [x0, y0, x1, y1] = pointBox(mark.select);
  return [x0 + 12, y0, x1 - 12, y1];
})();

/** Removes `file` from the open project with its row's Remove, agreeing to the question. */
async function remove(page: Page, file: string): Promise<void> {
  await explorer(page).getByRole("button", { name: `Remove ${file}` }).click();
  const dialog = page.getByRole("dialog", { name: `Remove ${file} from this project?` });
  // One approved has a version, which goes with it (docs/designs/phased-workbench.md, section 8).
  await expect(dialog).toContainText(/Its marks go with it\. This cannot be undone\.|Its marks and its \d+ versions? are deleted for good\./);
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Waits until `file` has joined: its row shows its review state. */
async function joins(page: Page, file: string): Promise<void> {
  await expect(inExplorer(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
}

/** The first project's record as stored, with its documents, hidden values and removed files. */
async function record(page: Page): Promise<{ readonly documents: readonly { readonly id: string; readonly file: string }[]; readonly hidden: readonly Record<string, unknown>[]; readonly held?: unknown }> {
  const stored = Object(await projectFile(page, firstProject));
  return { documents: Reflect.get(stored, "documents"), hidden: Reflect.get(stored, "hidden"), held: Reflect.get(stored, "held") };
}

/**
 * Every file of the first project, by its path inside the project's folder. A walk that meets a
 * folder the app is deleting at that moment starts again.
 */
async function projectFiles(page: Page): Promise<Map<string, Uint8Array>> {
  const folder = `${await projectFolder(page, firstProject)}/`;
  let stored: Map<string, Uint8Array> | undefined;
  await expect.poll(async () => (stored = await storedFiles(page).catch(() => undefined)) !== undefined).toBe(true);
  return new Map([...(stored ?? [])].flatMap(([path, bytes]) => (path.startsWith(folder) ? [[path.slice(folder.length), bytes] as const] : [])));
}

/** The paths of the first project's files that belong to document `id`, or are the original `file`. */
async function filesOf(page: Page, id: string, file: string): Promise<string[]> {
  return [...(await projectFiles(page)).keys()].filter((path) => path.includes(id) || path === file);
}

/** Puts `bytes` at `path` inside the first project's folder, as a delete that did not land leaves a file. */
async function leaveBehind(page: Page, path: string, bytes: Uint8Array): Promise<void> {
  await page.evaluate(
    async ({ path, bytes }) => {
      const names = path.split("/");
      const name = names.pop() ?? "";
      let at = await navigator.storage.getDirectory();
      for (const each of names) at = await at.getDirectoryHandle(each, { create: true });
      const writable = await (await at.getFileHandle(name, { create: true })).createWritable();
      await writable.write(Uint8Array.from(bytes));
      await writable.close();
    },
    { path: inAccount(`${await projectFolder(page, firstProject)}/${path}`), bytes: [...bytes] },
  );
}

/** Marks the name on page 2 of the scan open in front, read as "Jane Roe", as a person. */
async function markJaneRoeOnScan(page: Page): Promise<void> {
  await selectText(page, 2, nameOnPage2);
  await pickType(page, "Person");
  await expect(marks(page)).toContainText("Jane Roe");
}

test("a scan whose reading failed on a page, with a name approved in it, is removed and added again: it takes its old id, is read afresh, and the rest of the project is as it was (CUJ 14)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: janeRoeOnPage2.map((picture) => (picture.page === 3 ? { ...picture, does: "fail" } : picture)) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  await expect(notifications(page)).toContainText(`Page 3 of ${scan} was not read. Draw boxes on it by hand.`);
  await show(page, scan);
  await markJaneRoeOnScan(page);
  await approve(page, asks());
  // A stand-in is given for the name, so the table has a record.
  await show(page, "one-word.pdf");
  await hideAll(page);
  await expect(marks(page)).toContainText("Jane Roe");
  await downloadIn(page, "Pseudonymise");
  await show(page, scan);
  await saved(page);
  const id = await documentId(page, firstProject, scan);
  const standIns = await storedText(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`);
  expect(standIns).toContain("Jane Roe");
  const otherMarks = (await record(page)).documents.find(({ file }) => file === "one-word.pdf");
  expect(await filesOf(page, id, scan)).not.toEqual([]);

  await remove(page, scan);

  // Its row and its tab are gone, with the notice of its page not read; nothing of it is left in this build's folders.
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(page.getByRole("tab", { name: new RegExp(scan) })).toHaveCount(0);
  await expect(notifications(page)).not.toContainText(scan);
  await saved(page);
  await expect.poll(() => filesOf(page, id, scan)).toEqual([]);
  const removed = await record(page);
  expect(removed.documents.map(({ file }) => file)).toEqual(["one-word.pdf"]);
  // The other document keeps its marks, the name stays hidden with the removed document's id on its list but no `from`, and the table is as it was.
  expect(removed.documents[0]).toEqual(otherMarks);
  expect(removed.hidden).toEqual([expect.objectContaining({ text: "Jane Roe" })]);
  expect(removed.hidden[0]).not.toHaveProperty("from");
  // Its entry keeps the number of its last version, handed back if the file is added again (docs/designs/phased-workbench.md, section 8).
  expect(removed.held).toEqual([{ sha256: expect.any(String), id, lastVersion: 1 }]);
  expect(await storedText(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`)).toBe(standIns);

  // Added again, it is read from its first page, this time with no page failing, and it is asked about the name where it is read.
  engine.fromNextLoad(janeRoeOnPage2);
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  expect(await documentId(page, firstProject, scan)).toBe(id);
  expect(engine.reads().slice(-3)).toEqual(["1 0", "2 0", "3 0"]);
  await expect(notifications(page)).not.toContainText("was not read");
  await expect(inExplorer(page, scan)).toContainText("1 to check");
  await show(page, scan);
  await hideAll(page);
  await expect(marks(page)).toContainText("Jane Roe");
  await saved(page);
  expect((await record(page)).held).toBeUndefined();
});

test("a scan OCR could not read at all is removed and added again, and read (end of CUJ 7)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords.map((picture) => ({ ...picture, does: "fail" as const })) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await joins(page, scan);
  const couldNot = `${scan} could not be read. Draw boxes by hand, or remove it and add it again.`;
  await expect(notifications(page)).toContainText(couldNot);

  await remove(page, scan);

  await expect(documentButtons(page)).toHaveCount(0);
  await expect(notifications(page)).not.toContainText(couldNot);
  engine.fromNextLoad(scanWords);
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  expect((await storedPages(page, scan))[1]).toContain("Witness: Desmond Achterberg");
  await expect(notifications(page)).not.toContainText(couldNot);
});

test("a value approved in a removed document stays hidden: a document added afterwards is asked about it, and when the same file, added again, no longer shows it, approving it hides it still", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: janeRoeOnPage2 });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await joins(page, scan);
  await show(page, scan);
  await markJaneRoeOnScan(page);
  await approve(page, undefined);
  const id = await documentId(page, firstProject, scan);

  await remove(page, scan);
  await addDocuments(page, oneWordPdf);

  await expect(inExplorer(page, "one-word.pdf")).toContainText("1 to check");
  await show(page, "one-word.pdf");
  await hideAll(page);
  await expect(marks(page)).toContainText("Jane Roe");

  // The same file again, read with its own name on page 2: no "Jane Roe" in it.
  engine.fromNextLoad(scanWords);
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  expect(await documentId(page, firstProject, scan)).toBe(id);
  await show(page, scan);
  await approve(page, undefined);

  await show(page, "one-word.pdf");
  await expect(marks(page)).toContainText("Jane Roe");
  await saved(page);
  expect((await record(page)).hidden).toEqual([expect.objectContaining({ text: "Jane Roe" })]);
});

test("a scan removed while it is read, and added again, is read from its first page, with nothing of the old reading", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords.map((picture) => (picture.page === 2 ? { ...picture, does: "hold" as const } : picture)) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, scanPdf);
  await expect(inExplorer(page, scan)).toContainText("Reading page 2 of 3");
  const id = await documentId(page, firstProject, scan);
  await expect.poll(async () => [...(await projectFiles(page)).keys()].filter((path) => path.startsWith(`.localguard/ocr/${id}/`)).toSorted()).toEqual([`.localguard/ocr/${id}/0.json`, `.localguard/ocr/${id}/1.json`]);

  await remove(page, scan);

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect.poll(() => filesOf(page, id, scan)).toEqual([]);
  // Read again with "Marisol" on page 1 read as "Rosalind", so a word of the old reading would show.
  engine.fromNextLoad(readAs(scanWords, 1, { Marisol: "Rosalind" }));
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  expect(await documentId(page, firstProject, scan)).toBe(id);
  expect(engine.reads()).toEqual(["1 0", "2 0", "1 0", "2 0", "3 0"]);
  const pages = await storedPages(page, scan);
  expect(pages[0]).toContain("Claimant: Rosalind Quintero-Hale");
  expect(pages.join("")).not.toContain("Marisol");
});

test("two copies of a removed file chosen together become two documents: the first takes the old id, the second a new one", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, letterA);
  await saved(page);
  const id = await documentId(page, firstProject, "one-word.pdf");
  await remove(page, "one-word.pdf");
  const folder = await mkdtemp(join(tmpdir(), "copies-"));
  const [first, second] = [join(folder, "one-word copy.pdf"), join(folder, "one-word.pdf")];
  await copyFile(oneWordPdf, first);
  await copyFile(oneWordPdf, second);

  await addDocuments(page, first, second);

  await expect(documentButtons(page)).toHaveText([/^letter-a\.pdf/, /^one-word copy\.pdf/, /^one-word\.pdf/]);
  await saved(page);
  expect(await documentId(page, firstProject, "one-word copy.pdf")).toBe(id);
  expect(await documentId(page, firstProject, "one-word.pdf")).not.toBe(id);
  expect((await record(page)).held).toBeUndefined();
});

test("a document is not removed while work runs: the refusal says why, and nothing is removed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  const release = await holdPreparation(page);
  await page.reload();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await addDocuments(page, letterA);
  await expect(explorer(page)).toContainText("Preparing…");

  await remove(page, "one-word.pdf");

  await expect(notifications(page)).toContainText("This document cannot be removed while work is running on it.");
  await release();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^letter-a\.pdf/]);
});

test("what a removal's deletes left behind is deleted when the project next opens, and a file no document lists that is no removed file stays", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, letterA);
  await saved(page);
  const id = await documentId(page, firstProject, "one-word.pdf");
  const left = new Map([...(await projectFiles(page))].filter(([path]) => path.includes(id) || path === "one-word.pdf"));
  expect([...left.keys()]).toContain(`.localguard/pdf-5/working/${id}.not-redacted.pdf`);
  await remove(page, "one-word.pdf");
  await saved(page);
  await expect.poll(() => filesOf(page, id, "one-word.pdf")).toEqual([]);
  // As if each delete had failed, with a stored page of words and a findings file besides.
  for (const [path, bytes] of left) await leaveBehind(page, path, bytes);
  await leaveBehind(page, `.localguard/ocr/${id}/0.json`, new TextEncoder().encode("{}"));
  await leaveBehind(page, `.localguard/pdf-5/findings-4/${id}.hits.json`, new TextEncoder().encode("{}"));
  await leaveBehind(page, "notes.pdf", await readFile(twoPagePdf));
  expect((await filesOf(page, id, "one-word.pdf")).length).toBeGreaterThan(left.size);

  await page.reload();

  await expect(documentButtons(page)).toHaveText([/^letter-a\.pdf/]);
  await expect.poll(() => filesOf(page, id, "one-word.pdf")).toEqual([]);
  expect([...(await projectFiles(page)).keys()]).toContain("notes.pdf");
});

test("a removed scan's stored words a delete left behind are cleared before the same file is added again, so it is read from its first page", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, scanPdf);
  await joins(page, scan);
  await saved(page);
  const id = await documentId(page, firstProject, scan);
  const words = [...(await projectFiles(page))].filter(([path]) => path.startsWith(`.localguard/ocr/${id}/`));
  expect(words).toHaveLength(3);
  await remove(page, scan);
  await saved(page);
  await expect.poll(() => filesOf(page, id, scan)).toEqual([]);
  // As if the delete of the stored words had not landed: every page holds the old reading.
  for (const [path, bytes] of words) await leaveBehind(page, path, bytes);

  engine.fromNextLoad(readAs(scanWords, 1, { Marisol: "Rosalind" }));
  await addDocuments(page, scanPdf);
  await joins(page, scan);

  expect(await documentId(page, firstProject, scan)).toBe(id);
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0", "1 0", "2 0", "3 0"]);
  expect((await storedPages(page, scan))[0]).toContain("Claimant: Rosalind Quintero-Hale");
});

test("a document Auto runs on is not removed, and the refusal says why; with its findings open it is, and they go with it", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, oneWordPdf, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await show(page, "auto-pages.pdf");
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");

  await remove(page, "auto-pages.pdf");

  await expect(notifications(page)).toContainText("This document cannot be removed while work is running on it.");
  await expect(documentButtons(page)).toHaveText([/^auto-pages\.pdf/, /^one-word\.pdf/]);
  await model.release();
  await expect(findingRows(page)).toHaveCount(4);
  await expect(runButton(page)).toBeVisible();
  await saved(page);
  const id = await documentId(page, firstProject, "auto-pages.pdf");
  expect((await filesOf(page, id, "auto-pages.pdf")).filter((path) => path.includes("/findings-4/"))).toHaveLength(6);

  await remove(page, "auto-pages.pdf");

  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(findingsPanel(page)).toHaveCount(0);
  await saved(page);
  await expect.poll(() => filesOf(page, id, "auto-pages.pdf")).toEqual([]);
  // Added again under its old id, it has none of them.
  await addDocuments(page, fixturePath("fixtures/auto-pages.pdf"));
  await show(page, "auto-pages.pdf");
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
});

test("a file added again under a removed document's id reads nothing of what stand-ins found in the old one: the Stand-ins tab counts none of it, and the table keeps its record", async ({ page }) => {
  const overlap = "pseudonym-overlap-c.pdf";
  // Two marks of one type that partly overlap: their stretch's value is known only once stand-ins are given to it.
  const marksOf = async () => {
    await markText(page, 1, [118, 79.1, 208.7, 95.6], "Person");
    await markText(page, 1, [168, 79.1, 249.4, 95.6], "Person");
  };
  await openApp(page);
  await openPdf(page, oneWordPdf, fixturePath(`fixtures/${overlap}`));
  await show(page, overlap);
  await marksOf();
  await downloadIn(page, "Pseudonymise");
  await openStandIns(page);
  await expect.poll(() => standInRows(page)).toEqual([["PERSON_1", "Rosalind Achebe-Nwosu", "Person", expect.any(String)]]);
  await saved(page);
  const id = await documentId(page, firstProject, overlap);
  const table = await storedText(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`);

  await remove(page, overlap);
  await addDocuments(page, fixturePath(`fixtures/${overlap}`));
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^pseudonym-overlap-c\.pdf/]);
  expect(await documentId(page, firstProject, overlap)).toBe(id);
  await show(page, overlap);
  await marksOf();

  await openStandIns(page);
  await expect.poll(() => standInRows(page)).toEqual([]);
  expect(await storedText(page, `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`)).toBe(table);
});
