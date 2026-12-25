import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  applyAndDownload,
  asks,
  aJaneRoe,
  approvalLands,
  approve,
  approveButton,
  bStatement,
  dear,
  downloadButton,
  drawBox,
  dropFiles,
  explorer,
  fixturePath,
  encryptedPdf,
  expectNotAdded,
  firstProject,
  storedJson,
  flagNew,
  hideAll,
  inAccount,
  inExplorer,
  janeRoe,
  letterA,
  letterB,
  logoA,
  logoB,
  markText,
  marks,
  mostOfLogo,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  projectFolder,
  proposalGate,
  reference,
  saved,
  saveFile,
  show,
  showCleaned,
  showOriginal,
  standInForSaveDialog,
  storedNamesIn,
  toScreen,
  type PointBox,
  READER,
  newVersion,
  approveAndDownload,
  downloadVersionFile,
  pickDownload,
} from "./app";
import { fakeOcrEngine, holdApprovalSearch, holdPreparation, readAs, stopWorkerOnSearch } from "./fakes";
import { wordsOf } from "./leakVectors";
import { judge } from "./oracle";

const lineFeedGlyph = new URL("../../fixtures/line-feed-glyph.pdf", import.meta.url).pathname;
const unmatchableImages = new URL("../../fixtures/unmatchable-images.pdf", import.meta.url).pathname;
const signatures = new URL("../../fixtures/signatures.pdf", import.meta.url).pathname;
const formPdf = new URL("../../fixtures/form.pdf", import.meta.url).pathname;

// More words of letter-a.pdf, from tests/oracle/README.md, in the app's box convention.
const aAccount: PointBox = [72, 99.1, 128.7, 115.6];
const aRoe: PointBox = [72, 119.1, 94.0, 135.6];
// letter-b.pdf's line "Her account 1234-5678 was closed, and 1234.5678 too.", from Helvetica's widths.
const bAccountLine: PointBox = [72, 99.1, 370.2, 115.6];
// Across logo-a.pdf's logo's lower right corner, less than half of it on the logo.
const offLogo: PointBox = [330, 250, 530, 350];
// Where logo-b.pdf draws each image, in user space (tests/oracle/README.md).
const logoHalf = [100, 550, 244, 646] as const;
const logoTurned = [304, 550, 400, 694] as const;
const logoResaved = [100, 250, 388, 442] as const;
const otherImage = [420, 300, 564, 396] as const;
// "Jane Roe" and the line-feed glyph after it in line-feed-glyph.pdf.
const janeRoeAndLineFeed: PointBox = [101.3, 79.1, 156.0, 95.6];

/** The sentence about the open document's new marks, in the notification area. */
const newMarks = (page: Page) => notifications(page).getByRole("listitem").filter({ hasText: /new marks?\. Check each one/ });


/** The strip under the Marks panel's heading that steps through the new marks. */
const newMarksStrip = (page: Page) => page.getByRole("complementary", { name: "Marks" }).getByRole("region", { name: "New marks" });

/**
 * Rewrites the stored project named `project` as phase 2's slice 1 kept it: in `.localguard/` itself, version 1,
 * no review fields or piece letters, and no stored text, images or working copies; and deletes
 * `gone` from its folder.
 */
async function storeAsVersion1(page: Page, project: string, gone: readonly string[] = []): Promise<void> {
  await saved(page);
  const folder = inAccount(await projectFolder(page, project));
  await page.evaluate(
    async ({ folder, gone, tag }) => {
      let project = await navigator.storage.getDirectory();
      for (const name of folder.split("/")) project = await project.getDirectoryHandle(name);
      const records = await project.getDirectoryHandle(".localguard");
      // From this build's record, `project-4.json`, every field version 1 did not have is left out.
      const added = new Set(["hidden", "review", "download", "shown", "isNew", "reader", "visible", "versions", "draft", "source", "reach", "merged", "lastVersion", "takenFrom", "removedSeen", "rejected", "held"]);
      const text = (await (await (await records.getFileHandle("project-4.json")).getFile()).text()).replace('"version":4', '"version":1');
      // A piece is the only record with boxes; its letters came with Phase 3.
      const older = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(older);
        if (typeof value !== "object" || value === null) return value;
        const kept = Object.entries(value).filter(([key]) => !added.has(key) && !(key === "text" && "boxes" in value));
        return Object.fromEntries(kept.map(([key, each]) => [key, older(each)]));
      };
      const writable = await (await records.getFileHandle("project.json", { create: true })).createWritable();
      await writable.write(JSON.stringify(older(JSON.parse(text))));
      await writable.close();
      await records.removeEntry(tag, { recursive: true });
      await records.removeEntry("project-4.json");
      for (const name of gone) await project.removeEntry(name);
    },
    { folder, gone, tag: READER },
  );
  await page.reload();
}

/** Deletes the stored text this build keeps of document `file` in the project named `project`, as a disk might lose it. */
async function loseReading(page: Page, project: string, file: string): Promise<void> {
  await saved(page);
  const folder = inAccount(`${await projectFolder(page, project)}/.localguard`);
  await page.evaluate(
    async ({ folder, file, tag }) => {
      let records = await navigator.storage.getDirectory();
      for (const name of folder.split("/")) records = await records.getDirectoryHandle(name);
      const tagged = await records.getDirectoryHandle(tag);
      const project: unknown = JSON.parse(await (await (await records.getFileHandle("project-4.json")).getFile()).text());
      const documents: unknown = typeof project === "object" && project !== null ? Reflect.get(project, "documents") : undefined;
      const document: unknown = Array.isArray(documents) ? documents.find((each: unknown) => typeof each === "object" && each !== null && Reflect.get(each, "file") === file) : undefined;
      const id: unknown = typeof document === "object" && document !== null ? Reflect.get(document, "id") : undefined;
      if (typeof id !== "string") throw new Error(`${file} is not in the project`);
      await (await tagged.getDirectoryHandle("text")).removeEntry(`${id}.json`);
    },
    { folder, file, tag: READER },
  );
}

/** Starts a project from both letters, with letter-a.pdf open. */
async function openLetters(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/letter-a\.pdf/);
}

test("approving a document asks another about its values, however they are written there, and Hide there marks them all", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await markText(page, 1, aAccount, "Financial account");
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("In review");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");

  await approve(page, asks());
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("Approved");
  // The other document is not changed: it asks.
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("2 to check");

  // Reload: the values are still proposed there.
  await saved(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page).getByRole("listitem")).toHaveText([/Jane Roe.*2 places/, /1234 5678.*2 places/]);
  await hideAll(page);
  await expect(marks(page)).toHaveText([/JANE ROE.*· 2 places/, /1234-5678.*· 2 places/]);
  // Holding only values taken from other documents, it is still at Auto.
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");

  const output = await applyAndDownload(page);
  expect(output).toMatch(/letter-b-v1-redacted\.pdf$/);
  await judge(letterB, output, [
    { check: "absent", values: ["JANE ROE", "Jane Roe", "1234-5678", "1234.5678"] },
    { check: "present", text: "Monroe Street" },
    { check: "present", text: "Ref 91234 5678 is not hers." },
    // The line above the hidden "Roe" sits closer than the letters are tall, and stays whole.
    { check: "present", text: "The form was signed by" },
    { check: "metadata" },
  ]);
});

test("a value wholly inside a wider mark of another value is hidden there already, so that document is not asked", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aAccount, "Financial account");
  await show(page, "letter-b.pdf");
  // Both places of the account in letter-b.pdf lie inside this mark.
  await markText(page, 1, bAccountLine, "Redacted");

  await show(page, "letter-a.pdf");
  await approve(page, undefined);
  await show(page, "letter-b.pdf");
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([/^Her account 1234-5678/]);

  await approve(page, undefined);
  await judge(letterB, await applyAndDownload(page), [
    { check: "absent", values: ["1234-5678", "1234.5678", "Her account"] },
    { check: "present", text: "She lives on Monroe Street." },
  ]);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await expect(marks(page)).toHaveText([/1234 5678/]);
  await judge(letterA, await applyAndDownload(page), [
    { check: "absent", values: ["1234 5678"] },
    { check: "present", text: "is the account she named." },
  ]);
});

test("a value marked but not approved stays in the other documents", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");

  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await markText(page, 1, bStatement, "Redacted");
  const output = await applyAndDownload(page);
  await judge(letterB, output, [{ check: "present", text: "JANE ROE" }, { check: "present", text: "Jane Roe in person" }]);
});

test("a mark hides every other place of its value in its own document at once, and one Undo takes them all back", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  // The Roe of "Jane Roe" is marked too, with no approval; letter-b.pdf waits for one.
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  // The place it spread to records the source of the mark made by hand.
  await saved(page);
  const stored = Object(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/project-4.json`));
  const sources = (stored.documents as { file: string; marks: { source?: string }[] }[]).find(({ file }) => file === "letter-a.pdf")?.marks.map(({ source }) => source);
  expect(sources).toEqual(["manual", "manual"]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  // Back, and selected at the place marked by hand, the third line's.
  await expect(marks(page)).toHaveText([/Roe.*· Place 2 of 2/]);
  await judge(letterA, await applyAndDownload(page), [
    { check: "absent", values: ["Roe"] },
    { check: "present", text: "Jane" },
    { check: "present", text: "1234 5678" },
  ]);
});

test("a mark undone before its other places are found spreads nothing, and marked again it spreads once", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await markText(page, 1, aRoe, "Person");
  await release();
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
});

test("a mark's places found after later edits join the mark's own step, and Redo stays", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openLetters(page);
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });
  await markText(page, 1, aRoe, "Person");
  await undo.click();
  await redo.click();
  await markText(page, 1, aAccount, "Financial account");
  await undo.click();
  await release();
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);

  await redo.click();
  await expect(marks(page)).toHaveCount(2);
  await expect(marks(page).filter({ hasText: "Roe" })).toContainText("2 places");
  await undo.click();
  await undo.click();
  await expect(marks(page)).toHaveCount(0);
  await expect(undo).toBeDisabled();
});

test("a mark's places found while another document is being approved are marked once it is", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  await show(page, "letter-b.pdf");
  await markText(page, 1, bStatement, "Redacted");
  await approveButton(page).click();
  await expect(approveButton(page)).toBeDisabled();
  await release();
  await approvalLands(page, undefined);

  await show(page, "letter-a.pdf");
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
});

test("a file approved while a mark's other places are being found hides them too", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  // The approval waits until the places are found.
  await approveButton(page).click();
  await expect(approveButton(page)).toBeDisabled();
  await release();
  await approvalLands(page, undefined);
  await judge(letterA, await downloadVersionFile(page), [{ check: "absent", values: ["Roe"] }, { check: "present", text: "Jane" }]);
});

test("a project closed while a mark's other places are being found keeps them", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await release();
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await show(page, "letter-a.pdf");
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
});

test("a mark whose other places can't be found says so, and approving the document marks them", async ({ page }) => {
  await openLetters(page);
  await loseReading(page, firstProject, "letter-a.pdf");
  await markText(page, 1, aRoe, "Person");
  const failed = page.getByRole("alert").filter({ hasText: "The other places of this value couldn't be marked. Approving the document marks them." });
  await expect(failed).toBeVisible();
  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page)).not.toContainText("2 places");

  await approve(page, /1 value hidden/);
  await expect(failed).toHaveCount(0);
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
});

test("a mark whose other places can't be found because the engine stopped says so", async ({ page }) => {
  await stopWorkerOnSearch(page);
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  await expect(page.getByRole("alert").filter({ hasText: "The other places of this value couldn't be marked." })).toBeVisible();
  await expect(marks(page)).toHaveCount(1);
});

test("a whole word only: hiding Roe leaves Monroe", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aRoe, "Person");
  await expect(marks(page)).toHaveText([/Roe.*· 2 places/]);
  await approve(page, asks());

  await show(page, "letter-b.pdf");
  await expect(proposalGate(page).getByRole("listitem")).toHaveText([/Roe.*2 places/]);
  await hideAll(page);
  const output = await applyAndDownload(page);
  await judge(letterB, output, [
    { check: "absent", values: ["ROE", "Roe in person"] },
    { check: "present", text: "Monroe Street" },
    { check: "present", text: "JANE" },
    { check: "present", text: "The form was signed by Jane" },
  ]);
});

test("a document added later joins with no marks, asked about the approved values, and Hide there hides them", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());

  await addDocuments(page, oneWordPdf);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/one-word\.pdf/);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("Not started");
  await expect(inExplorer(page, "one-word.pdf")).toContainText("1 to check");
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page)).toBeVisible();
  await hideAll(page);
  await expect(marks(page)).toHaveText([/Jane Roe/]);

  const output = await applyAndDownload(page);
  await judge(oneWordPdf, output, [
    { check: "absent", values: ["Jane Roe"] },
    { check: "covered", word: "Jane Roe" },
    { check: "positions", words: ["Jane Roe"] },
    { check: "metadata" },
  ]);
});

test("a document whose search for the approved values fails is added all the same, and says it couldn't be checked", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await approve(page, undefined);
  await saved(page);
  // The search as the project opens is answered; the added document's stops the engine.
  await stopWorkerOnSearch(page, 1);
  await page.reload();
  await expect(marks(page)).toHaveText([/Jane Roe/]);

  await addDocuments(page, letterB);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Couldn't check");
  await expect(explorer(page).getByRole("button", { name: "Check letter-b.pdf again" })).toBeVisible();
});

test("Keep visible keeps a value in one document only", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());

  await show(page, "letter-b.pdf");
  await proposalGate(page).getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  // Listed with its places unticked (docs/designs/phased-workbench.md, section 9).
  await expect(marks(page)).toHaveText([/^JANE ROE.*2 places, left visible/]);
  await expect(newMarksStrip(page)).toHaveCount(0);
  // The value is still hidden across the project: a document added now is asked.
  await addDocuments(page, oneWordPdf);
  await show(page, "one-word.pdf");
  await expect(proposalGate(page).getByRole("listitem").filter({ hasText: "Jane Roe" })).toBeVisible();
  await show(page, "letter-b.pdf");

  await markText(page, 1, bStatement, "Redacted");
  const output = await applyAndDownload(page);
  await judge(letterB, output, [{ check: "present", text: "JANE ROE" }, { check: "present", text: "Jane Roe in person" }]);
});

test("a box over most of a logo is proposed for the same part of every copy of it in another document, however it is drawn there", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA, logoB);
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await approve(page, asks());

  // Reload: the part of the image is still proposed.
  await saved(page);
  await page.reload();
  await show(page, "logo-b.pdf");
  await expect(inExplorer(page, "logo-b.pdf")).toContainText("1 to check");
  await expect(proposalGate(page).getByRole("listitem")).toHaveText([/Redacted · 3 places/]);
  await hideAll(page);
  await expect(inExplorer(page, "logo-b.pdf")).toContainText("Not started");
  const output = await applyAndDownload(page);
  await judge(logoB, output, [
    { check: "pixels", at: logoHalf, region: [100, 550, 229.6, 646] },
    { check: "pixels", at: logoTurned, region: [304, 550, 400, 679.6] },
    { check: "pixels", at: logoResaved, region: [100, 250, 359.2, 442] },
    { check: "unchanged", at: otherImage },
    { check: "present", text: "Acme Ltd invoice" },
    { check: "metadata" },
  ]);
});

test("a document added later is asked about the hidden parts of images", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA);
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await approve(page, undefined);

  await addDocuments(page, logoB);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/logo-b\.pdf/);
  await expect(inExplorer(page, "logo-b.pdf")).toContainText("Not started");
  await expect(proposalGate(page).getByRole("listitem")).toHaveText([/Redacted · 3 places/]);
});

test("Keep visible keeps the copies of a logo in one document", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA, logoB);
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await approve(page, asks());

  await show(page, "logo-b.pdf");
  await proposalGate(page).getByRole("button", { name: "Keep Part of an image visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([/Redacted · 3 places, left visible/]);
});

test("a box not mostly on an image, or on an image too big, small or plain to tell apart, stays in its document", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA, logoB, unmatchableImages);
  await drawBox(page, 1, reference, "Redacted");
  await drawBox(page, 1, offLogo, "Redacted");
  await expect(marks(page)).toHaveText([/Stays in this document/, /Stays in this document/]);
  // Nothing spreads, so there is no heads-up.
  await approve(page, undefined);
  await expect(inExplorer(page, "logo-b.pdf")).toContainText("Not started");

  // Page 2 draws the same three images; a scan's page is one image, and two scans of one form would look alike.
  await show(page, "unmatchable-images.pdf");
  await drawBox(page, 1, [150, 250, 350, 350], "Redacted");
  await drawBox(page, 1, [100, 96, 196, 192], "Redacted");
  await drawBox(page, 1, [300, 64, 428, 192], "Redacted");
  await approve(page, undefined);
  await expect(marks(page)).toHaveText([/1 place.*Stays/, /1 place.*Stays/, /1 place.*Stays/]);
});

test("a signature drawn as a stencil, and a logo shaped by its mask, spread to their copies", async ({ page }) => {
  await openApp(page);
  await openPdf(page, signatures);
  // The left 90% of each on page 1, spilling past their other edges.
  await drawBox(page, 1, [90, 154, 272.8, 302], "Redacted");
  await drawBox(page, 1, [90, 454, 272.8, 602], "Redacted");
  // Each box covers the same part of its image's copy on page 2 at once, in the box's own undo step.
  await expect(marks(page)).toHaveText([/· 2 places/, /· 2 places/]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveText([/· 2 places/]);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(marks(page)).toHaveText([/· 2 places/, /· Place 1 of 2/]);
  await approve(page, undefined);

  const output = await applyAndDownload(page);
  await judge(signatures, output, [
    { check: "pixels", at: [300, 600, 396, 664], region: [300, 600, 386.4, 664] },
    { check: "pixels", at: [300, 300, 396, 364], region: [300, 300, 386.4, 364], mask: true },
    { check: "metadata" },
  ]);
});

test("a value its only document stops hiding, once approved so, is no longer hidden or asked about", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");

  await newVersion(page);
  await page.getByRole("button", { name: "Remove mark Jane Roe on page 1" }).click();
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("In review");
  // Not yet approved, so letter-b.pdf is still asked.
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");

  await approve(page, undefined);
  await expect(inExplorer(page, "letter-b.pdf")).not.toContainText("to check");
});

test("a value's type is the one it was last approved with, as the other documents are asked", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());

  await newVersion(page);
  await page.getByRole("button", { name: "Change type of Jane Roe on page 1" }).click();
  const picker = page.getByRole("combobox", { name: "Type for this mark" });
  await picker.fill("Redacted");
  await picker.press("Enter");
  await approve(page, asks());

  await show(page, "letter-b.pdf");
  await expect(proposalGate(page).getByRole("listitem")).toHaveText([/Redacted · 2 places/]);
  await hideAll(page);
  await expect(marks(page)).toHaveText([/Redacted · 2 places/]);
});

test("approval names the file and ends undo; marks an earlier build flagged new are stepped through until it", async ({ page }) => {
  await openLetters(page);
  await show(page, "letter-b.pdf");
  await markText(page, 1, bStatement, "Redacted");
  await applyAndDownload(page);
  await showOriginal(page);

  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
  await approve(page, asks());
  // An approved document shows no undo.
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);

  await show(page, "letter-b.pdf");
  await hideAll(page);
  // As an earlier build left them: its approval of another document brought them, flagged new.
  await flagNew(page, "letter-b.pdf");
  await show(page, "letter-b.pdf");
  await expect(newMarks(page)).toHaveText(/^3 new marks\. Check each one, then approve this document\./);
  const strip = newMarksStrip(page);
  await expect(strip).toHaveText(/^New · 3 marks/);
  await strip.getByRole("button", { name: "Next new mark" }).click();
  await expect(strip).toHaveText(/^New · 1 of 3, page 1/);
  // Stepping to a new mark shows its type on the page.
  await expect(page.locator("#page-1").getByText("Redacted", { exact: true })).toBeVisible();
  await strip.getByRole("button", { name: "Next new mark" }).focus();
  await page.keyboard.press("Enter");
  await expect(strip).toHaveText(/^New · 2 of 3, page 1/);
  await strip.getByRole("button", { name: "Previous new mark" }).click();
  await expect(strip).toHaveText(/^New · 1 of 3, page 1/);
  await expect(strip.getByRole("button", { name: "Previous new mark" })).toHaveAttribute("title", "Previous new mark");
  await newMarks(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(newMarks(page)).toHaveCount(0);
  await expect(strip).toBeVisible();
  // The sentence shows again each time the document is opened.
  await show(page, "letter-a.pdf");
  await show(page, "letter-b.pdf");
  await expect(newMarks(page)).toHaveCount(1);

  await approve(page, undefined);
  await expect(newMarksStrip(page)).toHaveCount(0);
  await showCleaned(page);
  // Approved, Download is the band's.
  await expect(downloadButton(page)).toHaveAccessibleName("Download");
  const output = await approveAndDownload(page);
  // Version 1 was approved for the first download; Hide all started the draft of version 2.
  expect(output).toMatch(/letter-b-v2-redacted\.pdf$/);
});

test("a PDF that draws a line break as a glyph is added, and its text is marked, spread and removed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lineFeedGlyph, oneWordPdf);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/line-feed-glyph\.pdf/);
  await expect(inExplorer(page, "one-word.pdf")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The glyph reads as a space, so the value is "Jane Roe", which one-word.pdf holds too.
  await markText(page, 1, janeRoeAndLineFeed, "Person");
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await approve(page, asks());

  const output = await applyAndDownload(page);
  await judge(lineFeedGlyph, output, [
    { check: "absent", values: ["Jane Roe"] },
    { check: "present", text: "thank you for writing to us." },
    { check: "present", text: "We will reply within ten working days." },
    { check: "metadata" },
  ]);
});

// form.pdf's filled field "Jane Roe", flattened into the page by preparation, in the app's box convention.
const formValue: PointBox = [162, 39.1, 213.4, 55.6];

test("a form field's value, made part of the page, is marked, spread and removed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, formPdf, oneWordPdf);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/form\.pdf/);

  await markText(page, 1, formValue, "Person");
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await approve(page, asks());
  await judge(formPdf, await applyAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, { check: "structure" }]);

  await showOriginal(page);
  await show(page, "one-word.pdf");
  await hideAll(page);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await judge(oneWordPdf, await applyAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }, { check: "positions", words: ["Jane Roe"] }]);
});

test("a cancelled save says nothing, a failed one says so, and a second press while a save runs saves once", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await approve(page, undefined);

  await standInForSaveDialog(page, "cancel");
  await pickDownload(page, "redacted");
  await expect(downloadButton(page)).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await standInForSaveDialog(page, "fail");
  await pickDownload(page, "redacted");
  await expect(page.getByRole("alert")).toHaveText(/could not be saved.*Try again/);

  // A second press while the first save runs saves once: a second dialog while the first opens would be refused.
  await saveFile(page, async () => {
    await pickDownload(page, "redacted");
    await pickDownload(page, "redacted");
  });
  expect(await page.evaluate(() => Reflect.get(window, "refusedDialogs") ?? 0)).toBe(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a project saved before review states opens with its marks, in review, and can be approved", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await storeAsVersion1(page, firstProject);

  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("In review");
  await approve(page, undefined);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("Approved");
  // Opening it prepared the document again for this build, keeping the text the old project never kept.
  expect(await storedNamesIn(page, inAccount(`${await projectFolder(page, firstProject)}/.localguard/${READER}/text`))).toHaveLength(1);
});

test("in a project saved before review states, a document whose original is gone doesn't stop another being approved", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, letterB);
  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await storeAsVersion1(page, firstProject, ["letter-b.pdf"]);

  await show(page, "one-word.pdf");
  await approve(page, undefined);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("Approved");
});

test("an approval that can't read the documents approves nothing and says so, until the next approval", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  // Approving needs the text, which it never reads from the original: it is prepared again.
  await loseReading(page, firstProject, "one-word.pdf");

  await approveButton(page).click();
  const failed = page.getByRole("alert").filter({ hasText: "The documents' text could not be read, so nothing was approved. Reload the page and approve again." });
  await expect(failed).toBeVisible();
  await expect(inExplorer(page, "one-word.pdf")).toContainText("In review");

  await approve(page, undefined);
  await expect(failed).toHaveCount(0);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("Approved");
});

test("an approval that can't read the documents says so only in its project", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await loseReading(page, firstProject, "one-word.pdf");
  await approveButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("The documents' text could not be read, so nothing was approved. Reload the page and approve again.");

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("while an approval is worked out, the page and the marks panel take no marks, and the approval then lands", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await approveButton(page).click();
  await expect(approveButton(page)).toBeDisabled();

  // The page offers no marking tool, so a drag across it makes no mark waiting for its type.
  await expect(page.getByRole("application", { name: /^Page 1, / })).toHaveCount(0);
  const [x0, y0, x1, y1] = dear;
  const start = await toScreen(page, 1, x0 + 1, (y0 + y1) / 2);
  const end = await toScreen(page, 1, x1 - 1, (y0 + y1) / 2);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
  const panel = page.getByRole("complementary", { name: "Marks" });
  await expect(panel.getByRole("button", { name: /^Remove mark Jane Roe/ })).toBeDisabled();
  await expect(panel.getByRole("button", { name: /^Change type of Jane Roe/ })).toBeDisabled();

  await release();
  await approvalLands(page, undefined);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  // Approved, the document takes no marks until New version: its marks have no remove cross.
  await expect(panel.getByRole("button", { name: /^Remove mark Jane Roe/ })).toHaveCount(0);
  await saved(page);
  await page.reload();
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  await expect(inExplorer(page, "one-word.pdf")).toContainText("Approved");
});

test("a file dropped while an approval is worked out isn't added, and says why", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await addDocuments(page, encryptedPdf);
  await expect(page.getByText(/This PDF is encrypted/)).toBeVisible();
  await approveButton(page).click();

  await dropFiles(page, page.locator("#page-1"), [letterB]);
  await expect(page.getByText("This file wasn't added while a document was being approved. Add it again once the approval is done.")).toBeVisible();
  // The earlier refusal is still listed with it.
  await expect(page.getByText(/This PDF is encrypted/)).toBeVisible();
  await release();
  await approvalLands(page, undefined);
  await expect(inExplorer(page, "letter-b.pdf")).toHaveCount(0);
});

test("a file dropped while other files are being added isn't added, and says why", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  // Held from here on: the next file's preparation, which keeps the add under way.
  const release = await holdPreparation(page);
  await page.reload();
  await addDocuments(page, letterB);

  await dropFiles(page, page.locator("#page-1"), [letterA]);

  const busy = "Documents are being added. Try again once they are in the project.";
  const refused = await expectNotAdded(page, busy, ["letter-a.pdf"]);
  // Dismissed, it does not come back with the next file refused for the same reason.
  await refused.getByRole("button", { name: "Dismiss" }).click();
  await dropFiles(page, page.locator("#page-1"), [letterA]);
  await expectNotAdded(page, busy, ["letter-a.pdf"]);
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toBeVisible();
  await expect(inExplorer(page, "letter-a.pdf")).toHaveCount(0);
});

test("a document can't be approved or switched while files are being added, and can once they're in", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  // Held from here on: the next file's preparation, which keeps the add under way.
  const release = await holdPreparation(page);
  await page.reload();
  await expect(marks(page)).toHaveText([/Jane Roe/]);

  await addDocuments(page, letterB);
  await expect(approveButton(page)).toBeDisabled();
  // No other document opens while the add runs either.
  await expect(inExplorer(page, "one-word.pdf")).toBeDisabled();
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toBeVisible();
  await show(page, "one-word.pdf");
  await approve(page, asks());
});

test("no document can be added while the approval heads-up is open, and one can once it is answered", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approveButton(page).click();
  const dialog = page.getByRole("dialog", { name: /^Approve/ });
  await expect(dialog).toContainText(asks());

  await expect(page.getByLabel("Add documents")).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Add documents")).toBeEnabled();
});

test("cancelling the approval heads-up approves nothing and asks no other document", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await approveButton(page).click();
  const dialog = page.getByRole("dialog", { name: /^Approve/ });
  await expect(dialog).toContainText(asks());
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("In review");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await saved(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page)).toHaveCount(0);
});

test("an approval reaches OCR text in a joined scan, which is asked about it", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: readAs(wordsOf("fixtures/ocr-scan.pdf"), 2, { Desmond: "Jane", Achterberg: "Roe" }) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, fixturePath("fixtures/ocr-scan.pdf"));
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Not started", { timeout: 15000 });

  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await approve(page, asks());

  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("1 to check");
  await show(page, "ocr-scan.pdf");
  await hideAll(page);
  await expect(marks(page)).toHaveText([/Jane Roe.*1 place/]);
  await expect(marks(page).getByRole("button", { name: "Change type of Jane Roe on page 2" })).toHaveCount(1);
});
