// Opening files that need a password (docs/designs/password-protected-pdfs.md, slice 2): one password
// is tried on every such file, and the files it opens join as one add. What a free account may add is
// in account-free.spec.ts, and what the outside checker says of the cleaned files in leak-suite.spec.ts.
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  approvalDialog,
  approveAndDownload,
  approveButton,
  documentButtons,
  documentId,
  encryptedPassword,
  encryptedPdf,
  explorer,
  eyeButton,
  firstProject,
  fixturePath,
  janeRoe,
  leaveBehind,
  letterA,
  lockedLetterPdf,
  lockedPassword,
  lockedRows,
  lockedSection,
  markText,
  messageWith,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  passwordField,
  passwordResult,
  pastAuto,
  projectFile,
  projectFolder,
  removedKinds,
  removeStored,
  review,
  saved,
  show,
  storedFiles,
  storeUnderOlderReader,
  typePassword,
  unusableRows,
  RECORD,
} from "./app";
import { failRemovesOf, failUnlocks, failWrites, failWritesTo, fakeOcrEngine, holdApplied, holdPreparation, restoreWrites, stopWorkerOnPassword } from "./fakes";
import { judge } from "./oracle";
import { wordsOf } from "./leakVectors";

const xfaPdf = fixturePath("fixtures/locked-xfa.pdf");
const revisionsPdf = fixturePath("fixtures/locked-revisions.pdf");
const stopped = "The PDF engine stopped. Reload the page, then type the password again.";
const xfaReason = "This PDF is an XFA form, which can't be cleaned here. Save it as an ordinary PDF in the app that made it, then add it again.";
const damaged = "The project's copy of this file is damaged or missing. Remove it here, then add the file again.";
const saveFailed = "This file could not be saved in the project. Check that the disk has space, then type its password again.";
const openedNone = "That password opened no files.";
const wrongHere = "Wrong password";

/** The row of a locked file. */
const rowOf = (page: Page, file: string) => lockedSection(page).getByRole("listitem").filter({ hasText: file });

/** Copies of files on disk under the names given, in a new folder. */
async function copies(files: Readonly<Record<string, string>>): Promise<string[]> {
  const folder = await mkdtemp(join(tmpdir(), "unlock-"));
  return Promise.all(
    Object.entries(files).map(async ([name, from]) => {
      await copyFile(from, join(folder, name));
      return join(folder, name);
    }),
  );
}

/** Copies of locked-letter.pdf, which one password opens. */
const letters = (...names: readonly string[]) => copies(Object.fromEntries(names.map((name) => [name, lockedLetterPdf])));

/** The paths under `.localguard/` of the first project, of the waiting files and the unlocked copies. */
async function hiddenFiles(page: Page): Promise<string[]> {
  const records = `${await projectFolder(page, firstProject)}/.localguard/`;
  return [...(await storedFiles(page)).keys()].flatMap((path) => (path.startsWith(records) ? [path.slice(records.length)] : [])).filter((path) => /^(locked|unlocked)\//.test(path));
}

/** The files the project's record lists, by name. */
async function recordedFiles(page: Page): Promise<unknown[]> {
  const documents: unknown = Reflect.get(Object(await projectFile(page, firstProject)), "documents");
  return Array.isArray(documents) ? documents.map((document) => Reflect.get(Object(document), "file")) : [];
}

test("CUJ 2: a batch with two passwords: each opens its files at once, a wrong one opens none, and one of the files is reviewed, approved and downloaded with no password", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, ...(await copies({ "a.pdf": lockedLetterPdf, "b.pdf": encryptedPdf, "c.pdf": fixturePath("fixtures/locked-letter-2.pdf"), "d.pdf": encryptedPdf, "e.pdf": lockedLetterPdf })));
  await expect(explorer(page).getByRole("heading", { name: "Need a password (5)" })).toBeVisible();
  await expect(lockedSection(page)).toContainText("This project keeps a non-encrypted copy of the original files.");

  await typePassword(page, "not the password");
  await expect(passwordResult(page)).toHaveText(openedNone);
  await expect(rowOf(page, "a.pdf")).toContainText(openedNone);
  await expect(passwordField(page)).toHaveValue("not the password");
  await expect(passwordField(page)).toBeFocused();
  await expect(passwordField(page)).toBeEditable();
  await expect(lockedRows(page)).toHaveCount(5);

  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("3 files added.");
  await expect(passwordField(page)).toHaveValue("");
  await expect(passwordField(page)).toBeFocused();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^a\.pdf/, /^c\.pdf/, /^e\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf", "d.pdf"]);
  // They open no tabs.
  await expect(page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab")).toHaveText([/one-word\.pdf/]);

  await typePassword(page, encryptedPassword);
  await expect(passwordResult(page)).toHaveText("2 files added.");
  await expect(lockedRows(page)).toHaveCount(0);
  await expect(passwordField(page)).toHaveCount(0);
  await expect(documentButtons(page)).toHaveCount(6);
  await saved(page);
  await expect.poll(() => hiddenFiles(page).then((files) => files.map((path) => path.split("/")[0]))).toEqual(Array.from({ length: 5 }, () => "unlocked"));
  // The file in the project's folder is still the client's own, protected.
  const own = (await storedFiles(page)).get(`${await projectFolder(page, firstProject)}/a.pdf`);
  expect(Buffer.from(own ?? []).equals(await readFile(lockedLetterPdf))).toBe(true);

  await review(page, "a.pdf");
  await markText(page, 1, janeRoe, "Person");
  await judge(oneWordPdf, await approveAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, { check: "metadata" }, { check: "positions", words: ["Jane Roe"] }]);
});

test("a password is typed for one file in its row, and opens that file alone; the next file's field then opens with the focus", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, ...(await letters("a.pdf", "b.pdf", "c.pdf")));
  // The first file's field is open, and takes no focus by itself.
  await expect(passwordField(page)).toHaveAccessibleName("Password for a.pdf");
  await expect(passwordField(page)).not.toBeFocused();
  await expect(lockedSection(page).getByRole("checkbox", { name: "Use for all 3 files" })).not.toBeChecked();

  await rowOf(page, "b.pdf").getByRole("button", { name: "Enter password for b.pdf" }).click();
  await expect(passwordField(page)).toHaveAccessibleName("Password for b.pdf");
  await expect(passwordField(page)).toBeFocused();
  await page.keyboard.type("wrong");
  await page.keyboard.press("Enter");
  await expect(rowOf(page, "b.pdf")).toContainText(wrongHere);
  await expect(passwordResult(page)).toHaveText(wrongHere);
  await expect(passwordField(page)).toHaveValue("wrong");

  await passwordField(page).fill(lockedPassword);
  await page.keyboard.press("Enter");
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^b\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["a.pdf", "c.pdf"]);
  await expect(lockedSection(page)).toContainText("1 file added.");
  await expect(lockedSection(page)).not.toContainText(wrongHere);
  await expect(passwordField(page)).toHaveAccessibleName("Password for a.pdf");
  await expect(passwordField(page)).toBeFocused();
  await expect(passwordField(page)).toHaveValue("");

  // The list hidden and shown again, the message of a file is still in its row.
  await rowOf(page, "c.pdf").getByRole("button", { name: "Enter password for c.pdf" }).click();
  await page.keyboard.type("wrong");
  await page.keyboard.press("Enter");
  await expect(rowOf(page, "c.pdf")).toContainText(wrongHere);
  const list = page.getByRole("button", { name: "Documents", exact: true });
  await list.click();
  await list.click();
  await expect(rowOf(page, "c.pdf")).toContainText(wrongHere);

  // The next thing the user does takes the message away.
  await documentButtons(page).first().click();
  await expect(passwordResult(page)).toHaveText("");
  await expect(lockedSection(page)).not.toContainText(wrongHere);
  await typePassword(page, lockedPassword);
  await expect(explorer(page)).toContainText("2 files added.");
  await expect(lockedSection(page)).toHaveCount(0);
  await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: "one-word.pdf" }).click();
  await expect(explorer(page)).not.toContainText("2 files added.");
});

test("CUJ 3: a file that waited over a reload opens, and files join in the order they are listed, not by name", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("z.pdf")));
  await expect(page.getByText("Type a password in the list to open a file, or drop PDFs, images or text files here to add them.", { exact: true })).toBeVisible();
  await addDocuments(page, ...(await letters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveText(["z.pdf", "a.pdf", "b.pdf"]);
  await page.reload();
  await expect(messageWith(page, "3 files need a password.")).toBeVisible();

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("3 files added.");
  await expect(documentButtons(page)).toHaveText([/^z\.pdf/, /^a\.pdf/, /^b\.pdf/]);
  await expect(messageWith(page, "a password.")).toHaveCount(0);
});

test("a password typed in the other Unicode form, with a space pasted after it, opens its file", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/locked-accent.pdf"));
  await typePassword(page, "cl\u00e9-de-voute ");
  await expect(passwordResult(page)).toHaveText("1 file added.");
  await expect(documentButtons(page)).toHaveText([/^locked-accent\.pdf/]);
});

test("CUJ 6: a file that opens but can't be cleaned moves to a group of its own with the reason, stays there, and no later password is tried on it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await copies({ "form.pdf": xfaPdf, "letter.pdf": lockedLetterPdf, "other.pdf": encryptedPdf })));

  await typePassword(page, lockedPassword);

  await expect(passwordResult(page)).toHaveText("1 file added. form.pdf can't be used.");
  await expect(unusableRows(page)).toHaveText([`form.pdf${xfaReason}`]);
  await page.reload();
  await expect(explorer(page).getByRole("heading", { name: "Can't be used (1)" })).toBeVisible();
  await expect(unusableRows(page)).toHaveText([`form.pdf${xfaReason}`]);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText(wrongHere);

  await explorer(page).getByRole("button", { name: "Remove form.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove form.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(unusableRows(page)).toHaveCount(0);
});

test("a file whose unlocked copy fails its check can't be cleaned, and the reason says what to do", async ({ page }) => {
  await failUnlocks(page);
  await openApp(page);
  await openPdf(page, lockedLetterPdf);
  await typePassword(page, lockedPassword);
  const reason = "The password was right, but this PDF can't be opened here. Save a copy without its password in another app, then add that copy.";
  await expect(unusableRows(page)).toHaveText([`locked-letter.pdf${reason}`]);
  await expect(passwordResult(page)).toHaveText("locked-letter.pdf can't be used.");
  await expect(notifications(page)).not.toContainText("not added");
  await expect(documentButtons(page)).toHaveCount(0);
});

test("CUJ 7: another build prepares unlocked documents again from their unlocked copies, asks for no password, and approving still lists the file's earlier versions", async ({ page }) => {
  await openApp(page);
  await openPdf(page, revisionsPdf, lockedLetterPdf);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("2 files added.");
  await saved(page);
  expect(await removedKinds(page, firstProject, "locked-revisions.pdf")).toContain("old-revisions");
  await storeUnderOlderReader(page, firstProject);

  await page.reload();

  await expect(documentButtons(page)).toHaveCount(2);
  await expect(lockedRows(page)).toHaveCount(0);
  await saved(page);
  await expect.poll(() => removedKinds(page, firstProject, "locked-revisions.pdf").catch(() => [])).toContain("old-revisions");
  await review(page, "locked-revisions.pdf");
  await approveButton(page).click();
  await expect(approvalDialog(page)).toContainText("Earlier versions of the file: removed");
});

test("an unlocked document whose copy is gone can't be prepared again by another build, and the others are", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf")));
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("2 files added.");
  await saved(page);
  const id = await documentId(page, firstProject, "a.pdf");
  await removeStored(page, `${await projectFolder(page, firstProject)}/.localguard/unlocked/${id}.not-redacted.pdf`);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await expect(documentButtons(page)).toHaveCount(2);
  await show(page, "b.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await show(page, "a.pdf");
  await expect(page.getByRole("tabpanel", { name: "a.pdf" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Page 1" })).toHaveCount(0);
});

test("a stray copy never takes the place of a PDF that had no password", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  const id = await documentId(page, firstProject, "one-word.pdf");
  await leaveBehind(page, `.localguard/unlocked/${id}.not-redacted.pdf`, await readFile(letterA));
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await review(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await expect(page.getByRole("complementary", { name: "Values" })).toContainText("Jane Roe");
});

test("CUJ 8: a tab closed while the files are added leaves every one waiting, and one closed before the last deletes leaves every one a document", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf", "c.pdf")));
  await expect(lockedRows(page)).toHaveCount(3);
  await saved(page);
  await holdPreparation(page, 1);
  await page.reload();
  await typePassword(page, lockedPassword);
  await expect(explorer(page).getByText("Preparing…")).toHaveCount(3);
  await expect(passwordField(page)).not.toBeEditable();
  await expect(passwordField(page)).toBeFocused();
  await page.unroute("**/assets/worker-*.js");
  await page.reload();
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf", "c.pdf"]);
  await expect(documentButtons(page)).toHaveCount(0);

  await failRemovesOf(page, "entry.json");
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("3 files added.");
  await saved(page);
  await page.reload();
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/, /^b\.pdf/, /^c\.pdf/]);
  await expect(lockedRows(page)).toHaveCount(0);
  expect((await hiddenFiles(page)).filter((path) => path.startsWith("locked/"))).toEqual([]);
});

test("a file whose add could not be recorded is one document, which the same password does not add again, and one after the project is opened again", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await copies({ "a.pdf": lockedLetterPdf, "b.pdf": encryptedPdf })));
  await expect(lockedRows(page)).toHaveCount(2);
  await saved(page);
  await failWritesTo(page, new RegExp(`^${RECORD}$`));
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("1 file added.");
  await expect(notifications(page)).toContainText("Your latest changes could not be saved.");

  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText(wrongHere);
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/]);

  await restoreWrites(page);
  await show(page, "a.pdf");
  await pastAuto(page);
  await saved(page);
  expect(await recordedFiles(page)).toEqual(["a.pdf"]);
  await page.reload();
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf"]);
});

test("files that can't be saved all go on waiting, with what to do, and the same password adds them later", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveCount(2);
  await saved(page);
  await failWrites(page, 6);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText(saveFailed);
  // It is about both files, so it is under the section's title and not in the row the password was typed in.
  await expect(lockedSection(page)).toContainText(saveFailed);
  await expect(rowOf(page, "a.pdf")).not.toContainText(saveFailed);
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await expect(documentButtons(page)).toHaveCount(0);
  expect((await hiddenFiles(page)).filter((path) => path.startsWith("unlocked/"))).toEqual([]);

  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("2 files added.");
  await expect(lockedSection(page)).toHaveCount(0);
});

test("an engine that stops as the password is tried leaves every file waiting, and never says that the password opened none", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveCount(2);
  await saved(page);
  await stopWorkerOnPassword(page, "tryPassword", 1);
  await page.reload();
  await typePassword(page, lockedPassword);
  await expect(rowOf(page, "a.pdf")).toContainText(stopped);
  await expect(passwordResult(page)).toHaveText(stopped);
  await expect(passwordField(page)).toHaveValue(lockedPassword);
  await expect(passwordField(page)).not.toBeEditable();
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await expect(unusableRows(page)).toHaveCount(0);
});

test("an engine that stops half way: the files prepared are added, the rest wait, and none is said to be one that can't be cleaned", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf", "c.pdf")));
  await expect(lockedRows(page)).toHaveCount(3);
  await saved(page);
  await stopWorkerOnPassword(page, "unlock", 1);
  await page.reload();
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText(`1 file added. ${stopped}`);
  await expect(lockedSection(page)).toContainText(stopped);
  await expect(documentButtons(page)).toHaveText([/^a\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf", "c.pdf"]);
  await expect(unusableRows(page)).toHaveCount(0);
});

test("while a preview is made the field takes no password and says why, and keeps what was typed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, lockedLetterPdf);
  await saved(page);
  const release = await holdApplied(page);
  await page.reload();
  await review(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await passwordField(page).fill(lockedPassword);
  await eyeButton(page).click();

  await expect(explorer(page)).toContainText("You can type a password once the current work is done.");
  await expect(passwordField(page)).not.toBeEditable();
  await passwordField(page).press("Enter");
  await expect(passwordField(page)).toHaveValue(lockedPassword);
  await expect(lockedRows(page)).toHaveCount(1);

  await release();
  await expect(passwordField(page)).toBeEditable();
  await expect(explorer(page)).not.toContainText("You can type a password once");
  await passwordField(page).press("Enter");
  await expect(passwordResult(page)).toHaveText("1 file added.");
});

test("a waiting file whose copy was changed on disk is listed as unusable, and the others are tried", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await letters("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveCount(2);
  const [first] = (await hiddenFiles(page)).filter((path) => path.endsWith("file.pdf"));
  await leaveBehind(page, `.localguard/${first ?? ""}`, await readFile(oneWordPdf));
  await typePassword(page, "wrong");
  await expect(unusableRows(page)).toHaveCount(1);
  await expect(unusableRows(page)).toContainText(damaged);
  await expect(passwordResult(page)).toHaveText(/^[ab]\.pdf can't be used\.$/);
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("1 file added.");
});

/** A protected scan with an earlier version, as an editor saving it in place leaves: a revision that adds an empty object. */
async function revisedScan(): Promise<string> {
  const scan = await readFile(fixturePath("fixtures/locked-scan.pdf"));
  const text = scan.toString("latin1");
  const previous = Number(text.slice(text.lastIndexOf("startxref") + 9).trim().split(/\s/)[0]);
  const trailer = text.slice(text.lastIndexOf("trailer"), text.lastIndexOf("startxref"));
  const entry = (pattern: RegExp) => pattern.exec(trailer)?.[0] ?? "";
  const size = Number(/\/Size (\d+)/.exec(trailer)?.[1]);
  const object = `${size} 0 obj\nnull\nendobj\n`;
  const update = `${object}xref\n${size} 1\n${String(scan.length).padStart(10, "0")} 00000 n \ntrailer\n<< /Size ${size + 1} /Prev ${previous} ${entry(/\/Root \d+ 0 R/)} ${entry(/\/Encrypt \d+ 0 R/)} ${entry(/\/ID \[.*?\]/s)} >>\nstartxref\n${scan.length + object.length}\n%%EOF\n`;
  const path = join(await mkdtemp(join(tmpdir(), "unlock-")), "scan.pdf");
  await writeFile(path, Buffer.concat([scan, Buffer.from(update, "latin1")]));
  return path;
}

test("a protected scan whose reading goes on after a reload is prepared again from its unlocked copy, and still lists its earlier versions", async ({ page }) => {
  const words = wordsOf("fixtures/locked-scan.pdf");
  const fake = await fakeOcrEngine(page, { pictures: words.map((picture) => (picture.page === 3 ? { ...picture, does: "hold" } : picture)) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, await revisedScan());
  await typePassword(page, "quay-side-7");
  await expect(passwordResult(page)).toHaveText("1 file added.");
  await expect(explorer(page)).toContainText(/Reading page 3 of 3/);
  await expect.poll(() => fake.holds()).toBe(1);
  await saved(page);
  await page.reload();
  await expect(explorer(page)).toContainText(/Reading page 3 of 3/);
  await expect.poll(() => fake.holds()).toBe(2);
  await fake.release();
  await expect(explorer(page).getByRole("button", { name: /^scan\.pdf/ })).toContainText("Not started", { timeout: 15000 });
  await saved(page);
  expect(await removedKinds(page, firstProject, "scan.pdf")).toContain("old-revisions");
});

test("while a newer release keeps a record of the project, nothing of the waiting files or the unlocked copies is deleted or changed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await copies({ "form.pdf": xfaPdf, "letter.pdf": lockedLetterPdf })));
  await expect(lockedRows(page)).toHaveCount(2);
  await saved(page);
  await leaveBehind(page, ".localguard/project-5.json", new TextEncoder().encode("{}"));
  await leaveBehind(page, ".localguard/unlocked/of-the-newer-release.not-redacted.pdf", await readFile(oneWordPdf));
  const contents = async () => {
    const records = `${await projectFolder(page, firstProject)}/.localguard/`;
    return new Map([...(await storedFiles(page))].filter(([path]) => path.startsWith(`${records}locked/`) || path.includes("of-the-newer-release")));
  };
  const before = await contents();
  expect(before.size).toBe(5);

  await page.reload();
  await typePassword(page, lockedPassword);
  await expect(passwordResult(page)).toHaveText("1 file added. form.pdf can't be used.");
  await expect(unusableRows(page)).toHaveText([`form.pdf${xfaReason}`]);
  await saved(page);
  await page.reload();

  // The letter is a document, so its folder is not listed, and the form is listed as its entry still says.
  await expect(documentButtons(page)).toHaveText([/^letter\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["form.pdf"]);
  expect(await contents()).toEqual(before);
});
