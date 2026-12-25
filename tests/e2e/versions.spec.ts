// Versions (docs/designs/phased-workbench.md, slice 2): approving writes and checks the redacted
// file while its dialog is open and keeps that exact file as a version; an approved document is
// read-only; New version starts a draft from the last one, Discard draft goes back to it; older
// versions can always be downloaded; the pseudonymised file is made the first time it is shown or downloaded.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  aJaneRoe,
  approvalDialog,
  approvalLands,
  eyeButton,
  firstProject,
  inAccount,
  projectFolder,
  saved,
  showCleaned,
  storedNamesIn,
  notifications,
  addDocuments,
  documentId,
  explorer,
  messageWith,
  openSettings,
  setMode,
  storeUnderOlderReader,
  writeStored,
  letterB,
  asks,
  downloadWarning,
  hideAll,
  proposalGate,
  show,
  storedJson,
  storedText,
  deleteStoredText,
  removeStored,
  RECORD,
  READER,
  asTodaysBuild,
  approve,
  approveButton,
  currentStep,
  downloadButton,
  inExplorer,
  letterA,
  longPdf,
  markText,
  marks,
  newVersion,
  openApp,
  openPdf,
  phaseBand,
  saveFile,
  standInForFolderPicker,
  standInForSaveDialog,
  type PointBox,
} from "./app";
import { judge } from "./oracle";
import { fakeDetection, type DetectionWorkerScope, failWritesTo, holdApplied, holdWrites, refuseApply, restoreWrites, warnApply } from "./fakes";
import { checked, chooseProfile, findingRows, preparedHits, runButton, stopButton } from "./auto";

// "1234 5678" in letter-a.pdf (tests/oracle/README.md), in the app's box convention.
const aAccount: PointBox = [72, 99.1, 128.7, 115.6];

const shot = (page: Page, name: string) => (process.env.SHOTS === undefined ? Promise.resolve() : page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

const hashOf = async (path: string) => createHash("sha256").update(await readFile(path)).digest("hex");

/** The top bar's menu of versions. */
const versionsMenu = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Versions", exact: true });

/** Saves version `number` of the open document from the top bar's menu. */
async function downloadVersion(page: Page, number: number): Promise<string> {
  return saveFile(page, async () => {
    await versionsMenu(page).click();
    await page.getByRole("menuitem", { name: new RegExp(`^Download version ${number}\\b`) }).click();
  });
}

/** Stands in for Chrome's save dialog for a download expected to save nothing. */
const standInSave = (page: Page) => standInForSaveDialog(page, "save");

/** Copies the folder at `from` in the account's folder to `into` at the store's root, as a project brought from another computer. */
async function copyStored(page: Page, from: string, into: string): Promise<void> {
  await page.evaluate(
    async ({ from, into }) => {
      const root = await navigator.storage.getDirectory();
      let source = root;
      for (const name of from.split("/")) source = await source.getDirectoryHandle(name);
      let target = root;
      for (const name of into.split("/")) target = await target.getDirectoryHandle(name, { create: true });
      const copy = async (at: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle) => {
        for await (const [name, entry] of at.entries()) {
          if (entry instanceof FileSystemFileHandle) {
            const writable = await (await to.getFileHandle(name, { create: true })).createWritable();
            await writable.write(await entry.getFile());
            await writable.close();
          } else if (entry instanceof FileSystemDirectoryHandle) await copy(entry, await to.getDirectoryHandle(name, { create: true }));
        }
      };
      await copy(source, target);
    },
    { from: inAccount(from), into },
  );
}

/** Opens the band's ⋯ menu of a later draft and picks `item`. */
async function draftMenu(page: Page, item: "Download preview" | "Discard draft"): Promise<void> {
  await phaseBand(page).getByRole("button", { name: "More for this draft" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("an approval keeps its file as version 1; the approved document is read-only; New version, Discard draft and version 2", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA);
  await expect(currentStep(page)).toContainText("Not run yet");
  await markText(page, 1, aJaneRoe, "Person");
  await expect(currentStep(page)).toContainText("In review");
  await expect(phaseBand(page).getByRole("listitem").first()).toContainText("Marked by hand");
  await shot(page, "1-first-draft");

  await approveButton(page).click();
  await expect(approvalDialog(page)).toHaveAccessibleName("Approve “letter-a.pdf” as version 1?");
  await expect(approvalDialog(page)).toContainText("1 value hidden");
  await shot(page, "2-dialog");
  await expect(approvalDialog(page).getByRole("status")).toHaveText("The file is ready.");
  await approvalDialog(page).getByRole("button", { name: "Approve" }).click();

  // Approved: read-only, with no marking tools, undo, redo or Auto.
  await expect(currentStep(page)).toContainText("Version 1");
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("version 1");
  const banner = page.getByRole("banner");
  for (const control of ["Select text", "Undo", "Redo"]) await expect(banner.getByRole("button", { name: control, exact: true })).toHaveCount(0);
  await expect(banner.getByRole("button", { name: /^Auto/ })).toHaveCount(0);
  await shot(page, "3-approved");
  const first = await saveFile(page, () => downloadButton(page).click());
  expect(first).toMatch(/letter-a-v1-redacted\.pdf$/);
  await judge(letterA, first, [{ check: "absent", values: ["Jane Roe"] }, { check: "present", text: "1234" }, { check: "metadata" }]);

  // A draft of version 2, then discarded: back at version 1.
  await newVersion(page);
  await expect(currentStep(page)).toContainText("Draft of version 2");
  await markText(page, 1, aAccount, "Financial account");
  await expect(marks(page)).toHaveCount(2);
  await shot(page, "4-draft");
  await draftMenu(page, "Discard draft");
  const discard = page.getByRole("dialog", { name: "Discard this draft?" });
  await expect(discard).toContainText("Changes since version 1 are lost for good.");
  await discard.getByRole("button", { name: "Discard draft" }).click();
  await expect(currentStep(page)).toContainText("Version 1");
  await expect(marks(page)).toHaveCount(1);

  // Version 2 hides the account number too.
  await newVersion(page);
  await markText(page, 1, aAccount, "Financial account");
  await approve(page, /^Approve “letter-a\.pdf” as version 2\?1 newly hidden/);
  await expect(currentStep(page)).toContainText("Version 2");
  await versionsMenu(page).click();
  await expect(page.getByRole("menuitem", { name: /^Download version 1\b/ })).toContainText("Replaced by version 2");
  await expect(page.getByRole("menuitem", { name: /^Download version 2\b/ })).not.toContainText("Replaced");
  await shot(page, "5-versions-menu");
  await page.keyboard.press("Escape");

  // Version 1 gives back the exact file; version 2 hides both values.
  const again = await downloadVersion(page, 1);
  expect(again).toMatch(/letter-a-v1-redacted\.pdf$/);
  expect(await hashOf(again)).toBe(await hashOf(first));
  const second = await saveFile(page, () => downloadButton(page).click());
  expect(second).toMatch(/letter-a-v2-redacted\.pdf$/);
  await judge(letterA, second, [{ check: "absent", values: ["Jane Roe", "1234 5678"] }, { check: "metadata" }]);
});

/** The folders kept in the open project's versions folder for its one document. */
async function versionFolders(page: Page): Promise<string[]> {
  const records = inAccount(`${await projectFolder(page, firstProject)}/.localguard/versions`);
  const documents = await storedNamesIn(page, records).catch((): string[] => []);
  const folders = await Promise.all(documents.map((document) => storedNamesIn(page, `${records}/${document}`)));
  return folders.flat();
}

/** Opens letter-a.pdf with "Jane Roe" marked, a first draft. */
async function janeMarked(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, letterA);
  await markText(page, 1, aJaneRoe, "Person");
}

test("CUJ 7: Cancel, before the file is checked and after, leaves the document in review with its marks and undo, and keeps no version", async ({ page }) => {
  const release = await holdApplied(page);
  await janeMarked(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  await expect(dialog.getByRole("status")).toHaveText("Making the file…");
  const agree = dialog.getByRole("button", { name: "Approve" });
  await expect(agree).toHaveAttribute("aria-disabled", "true");
  await expect(agree).toHaveAccessibleDescription("Works once the file is ready.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  // The worker's answer is dropped when it comes.
  await release();
  await expect(currentStep(page)).toContainText("In review");
  await expect(marks(page)).toHaveCount(1);

  await approveButton(page).click();
  await expect(dialog.getByRole("status")).toHaveText("The file is ready.");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(currentStep(page)).toContainText("In review");
  await expect(page.getByRole("banner").getByRole("button", { name: "Versions" })).toHaveCount(0);
  await saved(page);
  expect(await versionFolders(page)).toEqual([]);
  // Its undo is as it was.
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(marks(page)).toHaveCount(0);
});

for (const [step, file] of [
  ["the redacted file", /^redacted\.pdf$/],
  ["version.json", /^version\.json$/],
  ["the project record", /^project-4\.json$/],
] as const) {
  test(`CUJ 7: a full disk at ${step} keeps no version and leaves the dialog open to try again`, async ({ page }) => {
    await janeMarked(page);
    await saved(page);
    await approveButton(page).click();
    const dialog = approvalDialog(page);
    await expect(dialog.getByRole("status")).toHaveText("The file is ready.");
    await failWritesTo(page, file);
    await dialog.getByRole("button", { name: "Approve" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Your latest changes could not be saved. Check that the disk has space; the next change tries again.");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled();
    await expect(currentStep(page)).toContainText("In review");
    expect(await versionFolders(page)).toEqual([]);
    await restoreWrites(page);
    await dialog.getByRole("button", { name: "Approve" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(currentStep(page)).toContainText("Version 1");
    expect(await versionFolders(page)).toHaveLength(1);
  });
}

test("CUJ 7: a tab that closes while the record is written keeps no version, and the folder it left goes as the project opens; Cancel waits meanwhile", async ({ page }) => {
  await janeMarked(page);
  await saved(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  await expect(dialog.getByRole("status")).toHaveText("The file is ready.");
  await holdWrites(page, "project-4.json");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await expect.poll(() => versionFolders(page)).toHaveLength(1);
  await page.reload();
  await expect(currentStep(page)).toContainText("In review");
  await expect(marks(page)).toHaveCount(1);
  await expect.poll(() => versionFolders(page)).toEqual([]);
});

test("Cancel waits while the record is written, and the approval lands", async ({ page }) => {
  await janeMarked(page);
  await saved(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  await expect(dialog.getByRole("status")).toHaveText("The file is ready.");
  const release = await holdWrites(page, "project-4.json");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await release();
  await expect(dialog).toHaveCount(0);
  await expect(currentStep(page)).toContainText("Version 1");
});

test("the preview shows again after a cancelled approval", async ({ page }) => {
  await janeMarked(page);
  await showCleaned(page);
  await approveButton(page).click();
  await expect(approvalDialog(page).getByRole("status")).toHaveText("The file is ready.");
  await approvalDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("img", { name: "Page 1, cleaned" }).or(page.getByRole("img", { name: /Page 1/ }))).toBeVisible();
  const preview = await saveFile(page, () => downloadButton(page).click());
  expect(preview).toMatch(/letter-a-preview\.pdf$/);
  await judge(letterA, preview, [{ check: "absent", values: ["Jane Roe"] }]);
});

test("an approval whose check warns says so in its dialog, and approves", async ({ page }) => {
  await warnApply(page, [{ findings: [{ code: "text-moved", page: 0 }], more: 0 }]);
  await janeMarked(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  await expect(dialog.getByRole("status")).toContainText("other text on page 1 moved in it");
  await approvalLands(page, undefined);
  await expect(currentStep(page)).toContainText("Version 1");
});

test("a file that can't be written leaves only Cancel, and nothing is approved", async ({ page }) => {
  await refuseApply(page, [{ code: "apply-failed" }]);
  await janeMarked(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  await expect(dialog.getByRole("alert")).toHaveText("The marks could not be applied. Try again.");
  await expect(dialog.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(currentStep(page)).toContainText("In review");
  await expect(notifications(page)).not.toContainText("approved");
});

/** The path, in the account's folder, of the first version folder's `file`. */
async function keptPath(page: Page, file: string): Promise<string> {
  const folder = await projectFolder(page, firstProject);
  const id = await documentId(page, firstProject, "letter-a.pdf");
  const [name] = await versionFolders(page);
  if (name === undefined) throw new Error("No version folder");
  return `${folder}/.localguard/versions/${id}/${name}/${file}`;
}

/** letter-a.pdf with "Jane Roe" marked, approved as version 1. */
async function versionOne(page: Page): Promise<void> {
  await janeMarked(page);
  await approve(page, /1 value hidden/);
}

test("a kept file changed outside the app is never made again under its number", async ({ page }) => {
  await versionOne(page);
  await saved(page);
  await writeStored(page, await keptPath(page, "redacted.pdf"), "not the file");
  await standInSave(page);
  await downloadButton(page).click();
  await expect(messageWith(page, "This file was changed or removed outside the app.")).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: "New version" })).toBeVisible();
});

test("a version downloads with its original gone, as the document can't be opened", async ({ page }) => {
  await versionOne(page);
  const first = await saveFile(page, () => downloadButton(page).click());
  await saved(page);
  // Without its original or its working copy, the document can't be prepared again or opened.
  const folder = await projectFolder(page, firstProject);
  await removeStored(page, `${folder}/.localguard/pdf-5/working/${await documentId(page, firstProject, "letter-a.pdf")}.not-redacted.pdf`);
  await removeStored(page, `${folder}/letter-a.pdf`);
  await page.reload();
  await expect(notifications(page)).toContainText("letter-a.pdf is missing from the project's folder");
  // It can't be checked against the other documents, so the latest version's download asks first.
  const again = await saveFile(page, async () => {
    await versionsMenu(page).click();
    await page.getByRole("menuitem", { name: /^Download version 1\b/ }).click();
    await expect(downloadWarning(page)).toHaveAccessibleName("Couldn't check against your other documents.");
    await downloadWarning(page).getByRole("button", { name: "Download anyway" }).click();
  });
  expect(await hashOf(again)).toBe(await hashOf(first));
});

test("removing a document says how many versions go with it; added again, its next version takes the next number", async ({ page }) => {
  await versionOne(page);
  await explorer(page).getByRole("button", { name: "Remove letter-a.pdf" }).click();
  const asking = page.getByRole("dialog", { name: "Remove letter-a.pdf from this project?" });
  await expect(asking).toContainText("Its marks and its 1 version are deleted for good.");
  await asking.getByRole("button", { name: "Remove" }).click();
  await addDocuments(page, letterA);
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("Not started");
  expect(await versionFolders(page)).toEqual([]);
  await markText(page, 1, aJaneRoe, "Person");
  await approveButton(page).click();
  await expect(approvalDialog(page)).toHaveAccessibleName("Approve “letter-a.pdf” as version 2?");
});

test("a new colour, with nothing else changed, approves as a new version with a file of its own", async ({ page }) => {
  await versionOne(page);
  const first = await saveFile(page, () => downloadButton(page).click());
  await newVersion(page);
  const settings = await openSettings(page, "Appearance");
  await settings.getByRole("radiogroup", { name: "Redaction box colour" }).getByText("White", { exact: true }).click();
  await page.keyboard.press("Escape");
  await approve(page, /^Approve “letter-a\.pdf” as version 2\?Nothing has changed\./);
  const second = await saveFile(page, () => downloadButton(page).click());
  expect(await hashOf(second)).not.toBe(await hashOf(first));
  // Version 1 keeps its own colour.
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(first));
});

test("version 1 gives back its file after version 2, and after an update; an update during a draft, then Discard, is back at version 1", async ({ page }) => {
  await versionOne(page);
  const first = await saveFile(page, () => downloadButton(page).click());
  await newVersion(page);
  await markText(page, 1, aAccount, "Financial account");
  await approve(page, /1 newly hidden/);
  await newVersion(page);
  await page.getByRole("button", { name: "Remove mark Jane Roe on page 1" }).click();
  await expect(marks(page)).toHaveCount(1);
  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await expect(currentStep(page)).toContainText("Draft of version 3");
  await expect(marks(page)).toHaveCount(1);
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(first));
  await draftMenu(page, "Discard draft");
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await expect(currentStep(page)).toContainText("Version 2");
  await expect(marks(page)).toHaveCount(2);
});

test("the pseudonymised file is made at its first download, kept, judged, and shown; after a reader change too", async ({ page }) => {
  await versionOne(page);
  await setMode(page, "Pseudonymise");
  const made = await saveFile(page, () => downloadButton(page).click());
  expect(made).toMatch(/letter-a-v1-pseudonymised\.pdf$/);
  await judge(letterA, made, [{ check: "absent", values: ["Jane Roe"] }, { check: "present", text: "PERSON_1" }, { check: "metadata" }]);
  // Made, it shows: the kept file's page is drawn.
  await showCleaned(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // Kept: the same bytes again.
  expect(await hashOf(await saveFile(page, () => downloadButton(page).click()))).toBe(await hashOf(made));

  // After a reader change, version 2's pseudonymised file is made on the new text.
  await newVersion(page);
  await markText(page, 1, aAccount, "Financial account");
  await setMode(page, "Redact");
  await approve(page, /1 newly hidden/);
  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 2");
  await setMode(page, "Pseudonymise");
  const after = await saveFile(page, () => downloadButton(page).click());
  await judge(letterA, after, [{ check: "absent", values: ["Jane Roe", "1234 5678"] }, { check: "present", text: "PERSON_1" }, { check: "metadata" }]);
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(made));
});

test("a version's pseudonymised file made while a draft's preview shows is that version's, and the preview shows again", async ({ page }) => {
  await versionOne(page);
  await newVersion(page);
  await page.getByRole("button", { name: "Remove mark Jane Roe on page 1" }).click();
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  // Made now, from version 1's marks: the preview waits meanwhile.
  const made = await downloadVersion(page, 1);
  expect(made).toMatch(/letter-a-v1-pseudonymised\.pdf$/);
  await judge(letterA, made, [{ check: "absent", values: ["Jane Roe"] }, { check: "present", text: "PERSON_1" }, { check: "metadata" }]);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(made));
});

test("an approved document's kept file is shown again after an older version's file is made, so its pages still draw", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  await openPdf(page, longPdf);
  await approve(page, /Nothing is hidden\./);
  await newVersion(page);
  await approve(page, /Nothing has changed\./);
  await setMode(page, "Pseudonymise");
  await saveFile(page, () => downloadButton(page).click());
  await showCleaned(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // Making version 1's file in the PDF worker drops version 2's on show, which is shown again.
  await downloadVersion(page, 1);
  for (let step = 0; step < 3; step++) await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Zoom in" }).click();
  const fine = await page.evaluate(() => 612 * (96 / 72) * devicePixelRatio * 2);
  for (const number of [1, 9]) {
    await page.locator(`#page-${number}`).scrollIntoViewIfNeeded();
    await expect.poll(() => page.getByRole("img", { name: `Page ${number}` }).evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.width : 0))).toBe(fine);
  }
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
});

test("a kept pseudonymised file warns again at each download, as its check did when it was made", async ({ page }) => {
  await versionOne(page);
  await setMode(page, "Pseudonymise");
  await warnApply(page, [{ findings: [{ code: "text-moved", page: 0 }], more: 0 }]);
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 1");
  await setMode(page, "Pseudonymise");
  await saveFile(page, () => downloadButton(page).click());
  const warned = messageWith(page, "other text on page 1 moved in it");
  await expect(warned).toBeVisible();
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 1");
  await setMode(page, "Pseudonymise");
  await expect(warned).toHaveCount(0);
  await saveFile(page, () => downloadButton(page).click());
  await expect(warned).toBeVisible();
});

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

test("Discard draft waits, saying why, while Auto runs on the draft", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await versionOne(page);
  await newVersion(page);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stopButton(page)).toBeVisible();
  await phaseBand(page).getByRole("button", { name: "More for this draft" }).click();
  const discard = page.getByRole("menuitem", { name: "Discard draft" });
  await expect(discard).toBeDisabled();
  await expect(discard).toHaveAccessibleDescription("Auto is still running. Wait for it to finish, or press Stop.");
  await page.keyboard.press("Escape");
  await stopButton(page).click();
  await draftMenu(page, "Discard draft");
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await expect(currentStep(page)).toContainText("Version 1");
});

test("a version's warnings show at its download in a draft, beside the preview's own", async ({ page }) => {
  await warnApply(page, [{ findings: [], more: 0 }, { findings: [{ code: "text-moved", page: 0 }], more: 0 }]);
  await versionOne(page);
  await newVersion(page);
  await setMode(page, "Pseudonymise");
  // Version 1's pseudonymised file, made now, warns; the draft's preview, made after it, does not take its warning away.
  await downloadVersion(page, 1);
  const warned = messageWith(page, "other text on page 1 moved in it");
  await expect(warned).toBeVisible();
  await showCleaned(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(warned).toBeVisible();
});

test("in Approved, the eye shows the pseudonymised file at once, made and kept the first time it is shown; a download then gives back that file", async ({ page }) => {
  await versionOne(page);
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(messageWith(page, "Made at its first download.")).toHaveCount(0);
  await saved(page);
  expect(await storedJson(page, await keptPath(page, "pseudonymised.json"))).toMatchObject({ format: "redactorator-pseudonymised" });
  const first = await saveFile(page, () => downloadButton(page).click());
  expect(first).toMatch(/letter-a-v1-pseudonymised\.pdf$/);
  await judge(letterA, first, [{ check: "absent", values: ["Jane Roe"] }, { check: "present", text: "PERSON_1" }, { check: "metadata" }]);
  // Kept: after a reload it shows and downloads the same file.
  await page.reload();
  await expect(currentStep(page)).toContainText("Version 1");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  expect(await hashOf(await saveFile(page, () => downloadButton(page).click()))).toBe(await hashOf(first));
});

test("a duplicate and an import with a new id carry the versions, and leave out every project.json", async ({ page }) => {
  await versionOne(page);
  const first = await saveFile(page, () => downloadButton(page).click());
  await saved(page);
  const folder = await projectFolder(page, firstProject);
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = `${firstProject} (copy)`;
  await page.getByRole("button", { name: copy, exact: true }).click();
  await expect(currentStep(page)).toContainText("Version 1");
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(first));
  const copied = await projectFolder(page, copy);
  expect(await storedNamesIn(page, inAccount(`${copied}/.localguard`))).toContain("project-4.json");
  expect(await storedNamesIn(page, inAccount(`${copied}/.localguard/pdf-5`)).catch((): string[] => [])).not.toContain("project.json");

  // An import of the same project gets an id of its own, and its versions.
  await page.getByRole("link", { name: "Projects" }).click();
  await copyStored(page, folder, "Brought/From laptop");
  await standInForFolderPicker(page, "Brought/From laptop");
  await page.getByRole("button", { name: "Import a project" }).click();
  await page.getByRole("button", { name: `${firstProject} (2)`, exact: true }).click();
  expect(await hashOf(await downloadVersion(page, 1))).toBe(await hashOf(first));
});

/** Both letters, letter-b.pdf approved with nothing hidden, then letter-a.pdf approved hiding "Jane Roe", which letter-b.pdf writes "JANE ROE". */
async function invoiceToCheck(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-b.pdf");
  await approve(page, /Nothing is hidden\./);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await show(page, "letter-b.pdf");
  await expect(currentStep(page)).toContainText("1 to check");
}

test("in Approved, the versions menu's latest version asks first, as the band's Download does", async ({ page }) => {
  await invoiceToCheck(page);
  await saveFile(page, async () => {
    await versionsMenu(page).click();
    await page.getByRole("menuitem", { name: /^Download version 1\b/ }).click();
    await expect(downloadWarning(page)).toHaveAccessibleName("1 value hidden in other documents is readable here.");
    await downloadWarning(page).getByRole("button", { name: "Download anyway" }).click();
  });
});

test("CUJ 6: Hide starts a draft; Download of version 1 still asks first; Discard leaves the proposal unanswered again", async ({ page }) => {
  await invoiceToCheck(page);
  await hideAll(page);
  await expect(currentStep(page)).toContainText("Draft of version 2");
  await expect(inExplorer(page, "letter-b.pdf")).not.toContainText("to check");

  // Version 1 still shows the name, so its Download asks first.
  const anyway = await saveFile(page, async () => {
    await phaseBand(page).getByRole("button", { name: "Download version 1" }).click();
    await expect(downloadWarning(page)).toHaveAccessibleName("1 value hidden in other documents is readable here.");
    await downloadWarning(page).getByRole("button", { name: "Download anyway" }).click();
  });
  expect(anyway).toMatch(/letter-b-v1-redacted\.pdf$/);
  await judge(letterB, anyway, [{ check: "present", text: "JANE" }, { check: "metadata" }]);
  // The versions menu's entry for the same version asks too.
  await saveFile(page, async () => {
    await versionsMenu(page).click();
    await page.getByRole("menuitem", { name: /^Download version 1\b/ }).click();
    await expect(downloadWarning(page)).toHaveAccessibleName("1 value hidden in other documents is readable here.");
    await downloadWarning(page).getByRole("button", { name: "Download anyway" }).click();
  });

  await draftMenu(page, "Discard draft");
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await expect(proposalGate(page)).toBeVisible();
  await expect(currentStep(page)).toContainText("1 to check");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
});

test("Hide, the mark removed, and the draft discarded: the gate is back", async ({ page }) => {
  await invoiceToCheck(page);
  await hideAll(page);
  await expect(marks(page).first()).toBeVisible();
  // Removing the marks keeps the value visible here, which answers the gate.
  await marks(page).first().getByRole("button", { name: /^Remove mark/ }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page)).toHaveCount(0);
  await draftMenu(page, "Discard draft");
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await expect(currentStep(page)).toContainText("Approved");
  await expect(currentStep(page)).toContainText("1 to check");
  await expect(proposalGate(page)).toBeVisible();
});

test("an update needed during an approval waits for its end", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await saved(page);
  const text = `${await projectFolder(page, firstProject)}/.localguard/${READER}/text/${await documentId(page, firstProject, "letter-b.pdf")}.json`;
  // letter-b.pdf's stored text is gone: the approval's search finds it missing.
  await deleteStoredText(page, "letter-b.pdf");
  await approveButton(page).click();
  await expect(notifications(page)).toContainText("The documents' text could not be read, so nothing was approved.");
  // Once the hold is over, the update prepares letter-b.pdf again, and the approval goes through.
  await expect.poll(() => storedText(page, text)).not.toBeUndefined();
  await approve(page, /1 value hidden/);
});

test("CUJ 9: a project from today's build opens with its documents as first drafts, findings as they were; approving makes the file; project.json is never written", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, /1 value hidden/);
  await show(page, "letter-b.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  const folder = await projectFolder(page, firstProject);
  const written = await asTodaysBuild(page);

  await page.reload();
  await expect(notifications(page)).toContainText("Approve each document once more to keep its file.");
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("In review");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("In review");
  await show(page, "letter-b.pdf");
  await expect(findingRows(page)).toHaveCount(1);
  await expect(currentStep(page)).toContainText("1 finding to accept or close");
  await show(page, "letter-a.pdf");
  await expect(page.getByRole("banner").getByRole("button", { name: "Versions" })).toHaveCount(0);
  await approve(page, /^Approve “letter-a\.pdf” as version 1\?1 value hidden/);
  const file = await saveFile(page, () => downloadButton(page).click());
  await judge(letterA, file, [{ check: "absent", values: ["Jane Roe"] }, { check: "metadata" }]);
  await saved(page);
  // An earlier release still opens the project as it last saved it.
  expect(await storedText(page, `${folder}/.localguard/${READER}/project.json`)).toBe(written);
  expect(await storedNamesIn(page, inAccount(`${folder}/.localguard`))).toContain("project-4.json");
});
