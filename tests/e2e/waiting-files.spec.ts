// Files that need a password (docs/designs/password-protected-pdfs.md): they are saved with
// the project and listed above its documents, never refused or counted. unlock.spec.ts opens them. fixtures/encrypted.pdf
// is the protected file, under several names where a test needs more than one.
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  documentButtons,
  encryptedPdf,
  expectNotAdded,
  explorer,
  firstProject,
  inAccount,
  leaveBehind,
  letterA,
  lockedRows,
  messageWith,
  noPagesPdf,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  projectFolder,
  removeStored,
  saved,
  standInForFolderPicker,
  storedFiles,
  storedJson,
  storedNamesIn,
  twoPagePdf,
  unusableRows,
  writeStored,
  READER,
  RECORD,
} from "./app";
import { failRemovesOf, failWrites, holdPreparation } from "./fakes";

const breadcrumb = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" });
const tileOf = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("button", { name, exact: true }) });
const damaged = "The project's copy of this file is damaged or missing. Remove it here, then add the file again.";
const saveFailed = "This file could not be saved in the project. Check that the disk has space, then add it again.";

async function goHome(page: Page): Promise<void> {
  await breadcrumb(page).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
}

/** Copies of encrypted.pdf under `names`, in a new folder on disk. */
async function lockedCopies(...names: readonly string[]): Promise<string[]> {
  const folder = await mkdtemp(join(tmpdir(), "locked-"));
  const paths = names.map((name) => join(folder, name));
  for (const path of paths) await copyFile(encryptedPdf, path);
  return paths;
}

const lockedFolder = async (page: Page, project = firstProject) => `${await projectFolder(page, project)}/.localguard/locked`;

/** The ids of the project's waiting files, by name, as their entries hold them. */
async function idsByName(page: Page): Promise<Map<string, string>> {
  const locked = await lockedFolder(page);
  const ids = await storedNamesIn(page, inAccount(locked));
  const named = ids.map(async (id) => [String(Reflect.get(Object(await storedJson(page, `${locked}/${id}/entry.json`)), "file")), id] as const);
  return new Map(await Promise.all(named));
}

async function idOf(page: Page, file: string): Promise<string> {
  const id = (await idsByName(page)).get(file);
  if (id === undefined) throw new Error(`${file} is not stored as a waiting file`);
  return id;
}

/** Presses Remove on `file` and agrees. */
async function remove(page: Page, file: string): Promise<void> {
  await explorer(page).getByRole("button", { name: `Remove ${file}` }).click();
  const dialog = page.getByRole("dialog", { name: `Remove ${file} from this project?` });
  await expect(dialog).toContainText("The project's copy is deleted. Your own file stays where it is.");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toHaveCount(0);
}

test("CUJ 1: of a folder with protected files, the others join and the protected ones are listed above them, with their folder, and announced", async ({ page }) => {
  const folder = join(await mkdtemp(join(tmpdir(), "batch-")), "Harper");
  await mkdir(join(folder, "2025"), { recursive: true });
  await copyFile(oneWordPdf, join(folder, "a-letter.pdf"));
  await copyFile(encryptedPdf, join(folder, "b-statement.pdf"));
  await copyFile(encryptedPdf, join(folder, "2025", "payroll.pdf"));
  await copyFile(twoPagePdf, join(folder, "z-report.pdf"));
  await openApp(page);

  await page.getByLabel("Choose a folder").setInputFiles(folder);

  await expect(documentButtons(page)).toHaveText([/^a-letter\.pdf/, /^z-report\.pdf/]);
  await expect(explorer(page).getByRole("heading")).toHaveText(["Need a password (2)", "Documents 2"]);
  await expect(lockedRows(page)).toHaveText(["payroll.pdfHarper/2025", "b-statement.pdfHarper"]);
  await expect(messageWith(page, "2 files need a password.")).toBeVisible();
  await expect(notifications(page)).not.toContainText("not added");

  // Its bytes are the user's own, and the record does not mention it.
  const stored = await storedFiles(page);
  const locked = await lockedFolder(page);
  const id = await idOf(page, "b-statement.pdf");
  expect(Buffer.from(stored.get(`${locked}/${id}/file.pdf`) ?? []).equals(await readFile(encryptedPdf))).toBe(true);
  expect(JSON.stringify(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`))).not.toContain("b-statement.pdf");
});

test("the notice stays away once dismissed, also as a file is removed, and comes back when more are added", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, ...(await lockedCopies("a.pdf", "b.pdf")));
  await messageWith(page, "2 files need a password.").getByRole("button", { name: "Dismiss" }).click();
  await expect(messageWith(page, "a password.")).toHaveCount(0);

  await remove(page, "a.pdf");
  await expect(lockedRows(page)).toHaveText(["b.pdf"]);
  await expect(explorer(page).getByRole("heading", { name: "Needs a password (1)" })).toBeVisible();
  await expect(messageWith(page, "a password.")).toHaveCount(0);

  // The same file twice is two files, after those added before.
  await addDocuments(page, ...(await lockedCopies("a.pdf")));
  await expect(lockedRows(page)).toHaveText(["b.pdf", "a.pdf"]);
  await addDocuments(page, ...(await lockedCopies("a.pdf")));
  await expect(lockedRows(page)).toHaveText(["b.pdf", "a.pdf", "a.pdf"]);
  await expect(messageWith(page, "3 files need a password.")).toBeVisible();
});

test("CUJs 3 and 4: a drop of protected files alone makes a project that lists them, and days later Home and the project still say so", async ({ page }) => {
  await openApp(page);
  await openPdf(page, ...(await lockedCopies("w2.pdf", "1099.pdf")));

  await expect(breadcrumb(page)).toContainText(firstProject);
  await expect(lockedRows(page)).toHaveText(["1099.pdf", "w2.pdf"]);
  await expect(explorer(page).getByRole("heading", { name: "Documents 0" })).toBeVisible();
  await expect(page.getByText("Type a password in the list to open a file, or drop PDFs, images or text files here to add them.", { exact: true })).toBeVisible();

  await goHome(page);
  await expect(tileOf(page, firstProject)).toContainText("0 of 0 approved · 2 files need a password");
  // The first list after a reload is read in another way.
  await page.reload();
  await expect(tileOf(page, firstProject)).toContainText("2 files need a password");
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(lockedRows(page)).toHaveText(["1099.pdf", "w2.pdf"]);
  await expect(messageWith(page, "2 files need a password.")).toBeVisible();

  await remove(page, "w2.pdf");
  await expect(lockedRows(page)).toHaveText(["1099.pdf"]);
  await goHome(page);
  await expect(tileOf(page, firstProject)).toContainText("1 file needs a password");
});

test("CUJ 9: a removed file's copy is deleted, and it stays gone", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, encryptedPdf);
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  // As a password's add that could not be undone leaves it.
  const id = await idOf(page, "encrypted.pdf");
  await leaveBehind(page, `.localguard/${READER}/working/${id}.not-redacted.pdf`, await readFile(oneWordPdf));

  await remove(page, "encrypted.pdf");

  await expect(explorer(page).getByRole("heading")).toHaveText(["Documents 1"]);
  expect(await storedNamesIn(page, inAccount(await lockedFolder(page)))).toEqual([]);
  expect([...(await storedFiles(page)).keys()].filter((path) => path.includes(id))).toEqual([]);
  await page.reload();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(lockedRows(page)).toHaveCount(0);
  await expect(messageWith(page, "a password.")).toHaveCount(0);
  await goHome(page);
  await expect(tileOf(page, firstProject)).toContainText("0 of 1 approved");
  await expect(tileOf(page, firstProject)).not.toContainText("password");
});

test("a file is not removed while work runs, or when its copy can't be deleted: the refusal says why, and it stays listed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, encryptedPdf);
  await saved(page);
  const release = await holdPreparation(page);
  await page.reload();
  await addDocuments(page, letterA);
  await expect(explorer(page)).toContainText("Preparing…");
  await remove(page, "encrypted.pdf");
  await expect(notifications(page)).toContainText("This file can't be removed yet. Try again once the current work is done.");
  await release();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^letter-a\.pdf/]);

  await failRemovesOf(page, "entry.json");
  await remove(page, "encrypted.pdf");
  await expect(notifications(page)).toContainText("That change could not be saved.");
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await page.reload();
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
});

test("a duplicate, an import and a move of a project keep its protected files", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, ...(await lockedCopies("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await saved(page);
  await goHome(page);

  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(tileOf(page, `${firstProject} (copy)`)).toContainText("2 files need a password");

  await standInForFolderPicker(page, inAccount(await projectFolder(page, firstProject)));
  await page.getByRole("button", { name: "Import a project" }).click();
  await expect(tileOf(page, `${firstProject} (2)`)).toContainText("2 files need a password");

  await standInForFolderPicker(page, "Picked");
  await page.getByRole("region", { name: "Keep your projects in a folder on this computer" }).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();
  for (const name of [firstProject, `${firstProject} (copy)`, `${firstProject} (2)`]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
    await goHome(page);
  }
});

test("a file whose entry or copy can't be used is listed as unusable, with Remove, and the others as usual", async ({ page }) => {
  await openApp(page);
  const names = ["damaged.pdf", "good.pdf", "missing.pdf", "newer.pdf"];
  await openPdf(page, oneWordPdf, ...(await lockedCopies(...names)));
  await expect(lockedRows(page)).toHaveText(names);
  const locked = await lockedFolder(page);
  const [cut, newer, missing, good] = [await idOf(page, "damaged.pdf"), await idOf(page, "newer.pdf"), await idOf(page, "missing.pdf"), await idOf(page, "good.pdf")];
  await writeStored(page, `${locked}/${cut}/entry.json`, '{"format":"redactorator-waiting-file","version":1,');
  const later = JSON.stringify({ ...Object(await storedJson(page, `${locked}/${newer}/entry.json`)), version: 2 });
  await writeStored(page, `${locked}/${newer}/entry.json`, later);
  await removeStored(page, `${locked}/${missing}/file.pdf`);
  // A folder copied by hand: its entry has the id of the one it was copied from.
  await writeStored(page, `${locked}/by-hand/entry.json`, JSON.stringify(await storedJson(page, `${locked}/${good}/entry.json`)));
  await writeStored(page, `${locked}/by-hand/file.pdf`, "%PDF");

  await page.reload();

  await expect(lockedRows(page)).toHaveText(["good.pdf"]);
  await expect(explorer(page).getByRole("heading", { name: "Can't be used (4)" })).toBeVisible();
  // One whose entry can't be read goes by its folder's name.
  expect((await unusableRows(page).allTextContents()).toSorted()).toEqual([cut, "good.pdf", "missing.pdf", newer].map((file) => `${file}${damaged}`).toSorted());
  await expect(messageWith(page, "1 file needs a password.")).toBeVisible();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await remove(page, cut);
  await expect(explorer(page).getByRole("heading", { name: "Can't be used (3)" })).toBeVisible();
  expect(JSON.stringify(await storedJson(page, `${locked}/${newer}/entry.json`))).toBe(later);
  await goHome(page);
  await expect(tileOf(page, firstProject)).toContainText("1 file needs a password");
});

test("a folder left by an add that did not finish is gone after opening, and nothing is deleted while a newer release keeps a record of the project", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, encryptedPdf);
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await saved(page);
  const locked = await lockedFolder(page);
  const id = await idOf(page, "encrypted.pdf");
  const newer = `${await projectFolder(page, firstProject)}/.localguard/project-5.json`;
  await writeStored(page, newer, "{}");
  await writeStored(page, `${locked}/cut-short/file.pdf`, "%PDF");

  await page.reload();
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  await expect(unusableRows(page)).toHaveCount(0);
  await remove(page, "encrypted.pdf");
  await expect(notifications(page)).toContainText("This file was not removed. Remove it in the newer version that changed this project.");
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  expect(await storedNamesIn(page, inAccount(locked))).toEqual([id, "cut-short"].toSorted());

  await removeStored(page, newer);
  await page.reload();
  await expect(lockedRows(page)).toHaveText(["encrypted.pdf"]);
  expect(await storedNamesIn(page, inAccount(locked))).toEqual([id]);
});

test("a protected file that can't be saved is refused alone, in a new project and in an open one", async ({ page }) => {
  await openApp(page);
  await failWrites(page, 1);
  await openPdf(page, oneWordPdf, ...(await lockedCopies("a.pdf", "b.pdf")));
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf"]);
  await expectNotAdded(page, saveFailed, ["a.pdf"]);
  await saved(page);

  await failWrites(page, 1);
  await addDocuments(page, letterA, ...(await lockedCopies("c.pdf", "d.pdf")));
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/, /^letter-a\.pdf/]);
  await expect(lockedRows(page)).toHaveText(["b.pdf", "d.pdf"]);
  await expectNotAdded(page, saveFailed, ["c.pdf"]);
  expect(await storedNamesIn(page, inAccount(await lockedFolder(page)))).toHaveLength(2);
});

test("a new project whose only file is protected and can't be saved is not made", async ({ page }) => {
  await openApp(page);
  await failWrites(page, 1);
  await openPdf(page, encryptedPdf, noPagesPdf);
  await expectNotAdded(page, saveFailed, ["encrypted.pdf"]);
  await expectNotAdded(page, "This PDF has no pages. Choose another file.", ["no-pages.pdf"]);
  await expect(page.getByLabel("Choose files")).toBeEnabled();
  expect((await storedNamesIn(page, inAccount(""))).filter((name) => name !== ".localguard")).toEqual([]);
});

test("a protected file takes the id the project keeps for it as removed, once: the same file again gets another", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  // As a build that can open such a file leaves the record once its document is removed.
  const record = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  const held = [{ sha256: createHash("sha256").update(await readFile(encryptedPdf)).digest("hex"), id: "kept-id" }];
  await writeStored(page, record, JSON.stringify({ ...Object(await storedJson(page, record)), held }));
  await page.reload();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);

  await addDocuments(page, ...(await lockedCopies("a.pdf", "b.pdf")));
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf"]);
  await addDocuments(page, ...(await lockedCopies("c.pdf")));
  await expect(lockedRows(page)).toHaveText(["a.pdf", "b.pdf", "c.pdf"]);

  const ids = await idsByName(page);
  expect(ids.get("a.pdf")).toBe("kept-id");
  expect(new Set(ids.values()).size).toBe(3);
});

test("a project made before there were waiting files opens, and is listed on Home, as before", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  expect(await storedNamesIn(page, inAccount(`${await projectFolder(page, firstProject)}/.localguard`))).not.toContain("locked");

  await goHome(page);
  await page.reload();
  await expect(tileOf(page, firstProject)).toContainText("0 of 1 approved");
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(documentButtons(page)).toHaveText([/^one-word\.pdf/]);
});
