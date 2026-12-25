// Proposals (docs/designs/phased-workbench.md, slice 1): approving a document changes no other
// document; its values are proposed in each other document that shows them, at a gate at the top
// of the Marks panel, and a file that shows one warns before it is downloaded.
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  aJaneRoe,
  approve,
  approveButton,
  documentId,
  downloadButton,
  downloadWarning,
  drawBox,
  explorer,
  fixturePath,
  hideAll,
  inExplorer,
  letterA,
  letterB,
  logoA,
  logoB,
  markText,
  marks,
  mostOfLogo,
  oneWordPdf,
  openApp,
  openPdf,
  proposalGate,
  saved,
  saveFile,
  show,
  showCleaned,
  showOriginal,
  firstProject,
  type PointBox,
  notifications,
} from "./app";
import { accept, checked, chooseProfile, findingRows, preparedHits, runButton } from "./auto";
import { failReadFromStart, fakeDetection, fakeOcrEngine, holdApprovalSearch, readAs } from "./fakes";
import { wordsOf } from "./leakVectors";
import { judge } from "./oracle";

// "1234 5678" in letter-a.pdf (tests/oracle/README.md), in the app's box convention.
const aAccount: PointBox = [72, 99.1, 128.7, 115.6];

/** The row of the gate that proposes `value`. */
const gateRow = (page: Page, value: string | RegExp) => proposalGate(page).getByRole("listitem").filter({ hasText: value });

/** Starts a project from both letters, with letter-a.pdf open. */
async function openLetters(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/letter-a\.pdf/);
}

/** Marks "Jane Roe" in letter-a.pdf, which letter-b.pdf writes "JANE ROE" and across a line, and approves it. */
async function approveJaneInA(page: Page): Promise<void> {
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, /letter-b\.pdf shows some of its values/);
}

/** Presses Download, which saves the file unless a warning stands before it. */
async function pressDownload(page: Page): Promise<void> {
  await showCleaned(page);
  await downloadButton(page).click();
}

test("CUJ 5: approving one document leaves another approved, which says it has values to check, warns at download and asks at its gate", async ({ page }) => {
  await openLetters(page);
  // Invoice: letter-b.pdf, approved with nothing marked.
  await show(page, "letter-b.pdf");
  await approve(page, undefined);

  await approveJaneInA(page);
  await expect(notifications(page)).toContainText("letter-b.pdf now asks whether to hide values that this document hides.");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Approved");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");

  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page).getByRole("heading")).toHaveText("Hidden in letter-a.pdf");
  await expect(gateRow(page, "Jane Roe")).toContainText("Person · 2 places");

  // The download warns first, naming the value; Review brings the gate forward, with the focus.
  await pressDownload(page);
  const warning = downloadWarning(page);
  await expect(warning.getByRole("heading")).toHaveText("This file shows 1 value you hid in other documents");
  await expect(warning).toContainText("It shows Jane Roe.");
  await warning.getByRole("button", { name: "Review" }).click();
  await expect(proposalGate(page).getByRole("heading")).toBeFocused();

  await showOriginal(page);
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Approved");
  await expect(inExplorer(page, "letter-b.pdf")).not.toContainText("to check");

  // The warning goes: the file downloads at once, with the name kept visible.
  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());
  await judge(letterB, output, [{ check: "present", text: "JANE" }, { check: "metadata" }]);

  // The answer is kept.
  await saved(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(proposalGate(page)).toHaveCount(0);
});

test("Hide marks every place of the value as one step of undo, and the file downloaded then hides it", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await show(page, "letter-b.pdf");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");

  await gateRow(page, "Jane Roe").getByRole("button", { name: "Hide Jane Roe" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([/JANE ROE.*· 2 places/]);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("In review");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(proposalGate(page)).toHaveCount(0);

  // No warning: the file shows no value hidden elsewhere.
  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());
  expect(output).toMatch(/letter-b-preview\.pdf$/);
  await judge(letterB, output, [
    { check: "absent", values: ["JANE ROE", "Jane Roe"] },
    { check: "present", text: "Monroe Street" },
    { check: "metadata" },
  ]);
});

test("Hide all answers every value at once, in one step of undo", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await markText(page, 1, aAccount, "Financial account");
  await approve(page, /letter-b\.pdf shows some of its values/);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("2 to check");

  await show(page, "letter-b.pdf");
  await hideAll(page);
  await expect(marks(page)).toHaveText([/JANE ROE.*· 2 places/, /1234-5678.*· 2 places/]);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAccessibleDescription(/hide 2 values/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(proposalGate(page).getByRole("listitem")).toHaveCount(2);
  await expect(marks(page)).toHaveCount(0);
});

test("Approve is refused while a proposal waits, and its button says why", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await show(page, "letter-b.pdf");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Values hidden in other documents are shown in this one. Hide them or keep them visible, then approve.");

  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await approve(page, undefined);
});

test("an approval whose own search finds a value to answer is refused, and the gate comes forward with the focus", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  // From the reload on, every search waits: the gate knows nothing yet, so Approve is taken.
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Checking…");
  await approveButton(page).click();
  await release();

  await expect(proposalGate(page).getByRole("heading")).toBeFocused();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
});

test("a part of an image is proposed with its picture, and Hide covers every copy of it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA, logoB);
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await approve(page, /logo-b\.pdf shows some of its values/);

  await show(page, "logo-b.pdf");
  const row = gateRow(page, "Redacted · 3 places");
  await expect(row.getByRole("img", { name: "Part of an image" })).toBeVisible();
  await row.getByRole("button", { name: "Hide Part of an image" }).click();
  await expect(marks(page)).toHaveText([/Box.*· 3 places/]);
  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());
  await judge(logoB, output, [
    { check: "pixels", at: [100, 550, 244, 646], region: [100, 550, 229.6, 646] },
    { check: "pixels", at: [304, 550, 400, 694], region: [304, 550, 400, 679.6] },
    { check: "unchanged", at: [420, 300, 564, 396] },
    { check: "metadata" },
  ]);
});

test("a value whose document was removed is still proposed, as hidden in a removed document", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await explorer(page).getByRole("button", { name: "Remove letter-a.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove letter-a.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(inExplorer(page, "letter-a.pdf")).toHaveCount(0);

  await show(page, "letter-b.pdf");
  await expect(proposalGate(page).getByRole("heading")).toHaveText("Hidden in a removed document");
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
});

test("a document added later, and one that joins after its pictures are read, join with no marks and are asked", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: readAs(wordsOf("fixtures/ocr-scan.pdf"), 2, { Desmond: "Jane", Achterberg: "Roe" }) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await markText(page, 1, [101.3, 99.1, 152.7, 115.6], "Person");
  await approve(page, undefined);

  await addDocuments(page, letterB);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await expect(gateRow(page, "Jane Roe")).toContainText("2 places");

  await addDocuments(page, fixturePath("fixtures/ocr-scan.pdf"));
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("1 to check", { timeout: 15000 });
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Not started");
});

test("a document whose check fails says so, with Try again, and its download says it was not checked", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  // Its stored text and images are files of one name, each read once as the project opens to place
  // the marks, then by its check: the third read of that name is the check's.
  await failReadFromStart(page, `${await documentId(page, firstProject, "letter-b.pdf")}.json`, 3);
  await page.reload();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Couldn't check");

  await show(page, "letter-b.pdf");
  await pressDownload(page);
  const warning = downloadWarning(page);
  await expect(warning.getByRole("heading")).toHaveText("Not checked against your other documents");
  await warning.getByRole("button", { name: "Review" }).click();
  await showOriginal(page);

  await explorer(page).getByRole("button", { name: "Check letter-b.pdf again" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
});

test("a download waits while the document is still being checked", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await expect(downloadWarning(page)).toHaveCount(0);
  await release();
  await expect(downloadWarning(page)).toContainText("It shows Jane Roe.");
});

test("a download waiting for its document's check is dropped when another document comes in front", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
  // Neither the warning nor a save of letter-a.pdf comes, though letter-b.pdf's check has landed.
  await expect(downloadWarning(page)).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, "savedFile"))).toBeUndefined();
});

test("a value that one document stops hiding stays hidden while another hides it, and its marks gone keep it visible there", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await show(page, "letter-b.pdf");
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Hide Jane Roe" }).click();
  await approve(page, undefined);

  await show(page, "letter-a.pdf");
  await page.getByRole("button", { name: "Remove mark Jane Roe on page 1" }).click();
  // Hidden in letter-b.pdf, so removing it keeps it visible here: nothing is proposed.
  await expect(proposalGate(page)).toHaveCount(0);
  await approve(page, undefined);
  await page.getByRole("button", { name: "Whole project" }).click();
  await expect(page.getByRole("group", { name: "Hidden in this project" }).getByRole("listitem")).toHaveText([/Jane Roe.*2 places in 1 document/]);

  await addDocuments(page, oneWordPdf);
  await expect(proposalGate(page).getByRole("heading")).toHaveText("Hidden in letter-b.pdf");
});

test("a document removed and added again is asked about its own old values, and approving it without them leaves the other asked", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await explorer(page).getByRole("button", { name: "Remove letter-a.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove letter-a.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(inExplorer(page, "letter-a.pdf")).toHaveCount(0);

  await addDocuments(page, letterA);
  await expect(inExplorer(page, "letter-a.pdf")).toContainText("Not started");
  await expect(marks(page)).toHaveCount(0);
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await approve(page, undefined);

  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
});

for (const order of ["before", "after"] as const) {
  test(`Auto's finding accepted at 1 of 2 places ${order} the other document's approval leaves Hide alone, holds no approval, and still warns`, async ({ page }) => {
    await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
    await openLetters(page);
    const acceptInB = async () => {
      await show(page, "letter-b.pdf");
      await chooseProfile(page, []);
      await runButton(page).click();
      await expect(findingRows(page)).toHaveCount(1);
      await accept(page, 1);
    };
    if (order === "before") await acceptInB();
    await show(page, "letter-a.pdf");
    await markText(page, 1, aAccount, "Financial account");
    await approve(page, /letter-b\.pdf shows some of its values/);
    if (order === "after") await acceptInB();

    await show(page, "letter-b.pdf");
    const row = gateRow(page, "1234 5678");
    await expect(row).toContainText("1 place");
    await expect(row.getByRole("button", { name: /^Keep/ })).toHaveCount(0);
    // Found here as a bank account, hidden in letter-a.pdf as a financial account.
    await expect(row).toContainText("so its stand-in here will differ from the other document's.");
    await pressDownload(page);
    await expect(downloadWarning(page)).toContainText("It shows 1234 5678.");
    await downloadWarning(page).getByRole("button", { name: "Review" }).click();
    await showOriginal(page);

    // The approval hides the other place itself; then nothing is shown that another document hides.
    await approve(page, /It also hides 1 place more in this document/);
    await expect(proposalGate(page)).toHaveCount(0);
    await showCleaned(page);
    const output = await saveFile(page, () => downloadButton(page).click());
    await judge(letterB, output, [{ check: "absent", values: ["1234-5678", "1234.5678"] }, { check: "present", text: "Monroe Street" }]);
  });
}

test("a document not started shows the gate, and Keep visible leaves it not started", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await show(page, "letter-b.pdf");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});
