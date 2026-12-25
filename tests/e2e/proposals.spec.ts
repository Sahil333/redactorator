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
  asks,
} from "./app";
import { accept, checked, chooseProfile, findingRows, preparedHits, runButton } from "./auto";
import { failReadFromStart, fakeDetection, fakeOcrEngine, holdApprovalSearch, holdReadFromStart, readAs } from "./fakes";
import { wordsOf } from "./leakVectors";
import { judge } from "./oracle";

// "1234 5678" in letter-a.pdf (tests/oracle/README.md), in the app's box convention.
const aAccount: PointBox = [72, 99.1, 128.7, 115.6];
// "Statement" in letter-b.pdf (tests/oracle/README.md).
const bStatement: PointBox = [72, 79.1, 126.7, 95.6];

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
  await approve(page, asks());
}

/** Presses Download, which saves the file unless a warning stands before it. */
async function pressDownload(page: Page): Promise<void> {
  await showCleaned(page);
  await downloadButton(page).click();
}

test("CUJ 5: approving one document leaves another approved, which says it has values to check, asks once at download, and asks at its gate", async ({ page }) => {
  await openLetters(page);
  // Invoice: letter-b.pdf, approved with nothing marked.
  await show(page, "letter-b.pdf");
  await approve(page, undefined);

  await approveJaneInA(page);
  await expect(notifications(page)).toContainText("letter-a.pdf is approved.");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Approved");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");

  await show(page, "letter-b.pdf");
  await expect(marks(page)).toHaveCount(0);
  await expect(proposalGate(page).getByRole("heading", { level: 3 })).toHaveText("These values are hidden in other documents");
  await expect(gateRow(page, "Jane Roe")).toContainText("Person · 2 places");
  await expect(gateRow(page, "Jane Roe")).not.toContainText("letter-a.pdf");

  // An approved file always downloads; first one line asks, and Check brings the gate forward, with the focus.
  await pressDownload(page);
  const warning = downloadWarning(page);
  await expect(warning).toHaveAccessibleName("1 value hidden in other documents is readable here.");
  await warning.getByRole("button", { name: "Check" }).click();
  await expect(proposalGate(page).getByRole("heading", { level: 3 })).toBeFocused();

  // Download anyway gives the approved file as it is.
  await showOriginal(page);
  await showCleaned(page);
  const anyway = await saveFile(page, async () => {
    await downloadButton(page).click();
    await downloadWarning(page).getByRole("button", { name: "Download anyway" }).click();
  });
  expect(anyway).toMatch(/letter-b-redacted\.pdf$/);
  await judge(letterB, anyway, [{ check: "present", text: "JANE" }, { check: "metadata" }]);

  await showOriginal(page);
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Approved");
  await expect(inExplorer(page, "letter-b.pdf")).not.toContainText("to check");

  // Nothing asks any more: the file downloads at once.
  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());
  await judge(letterB, output, [{ check: "present", text: "JANE" }, { check: "metadata" }]);

  // The answer is kept.
  await saved(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(proposalGate(page)).toHaveCount(0);
});

test("Hide marks every place of the value as one step of undo, and the file not yet approved then downloads, hiding it", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await show(page, "letter-b.pdf");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  // Not approved, so it can't be downloaded while the value waits.
  await expect(downloadButton(page)).toBeDisabled();
  await expect(downloadButton(page)).toHaveAccessibleDescription("Check the hidden values first");

  await gateRow(page, "Jane Roe").getByRole("button", { name: "Hide Jane Roe" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(marks(page)).toHaveText([/JANE ROE.*· 2 places/]);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("In review");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(proposalGate(page)).toHaveCount(0);

  await showCleaned(page);
  const output = await saveFile(page, () => downloadButton(page).click());
  expect(output).toMatch(/letter-b-preview\.pdf$/);
  await judge(letterB, output, [
    { check: "absent", values: ["JANE ROE", "Jane Roe"] },
    { check: "present", text: "Monroe Street" },
    { check: "metadata" },
  ]);
});

test("Hide on an approved document takes it back to In review", async ({ page }) => {
  await approveBThenA(page);
  await show(page, "letter-b.pdf");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Approved");
  await gateRow(page, "Jane Roe").getByRole("button", { name: "Hide Jane Roe" }).click();
  await expect(marks(page)).toHaveText([/JANE ROE.*· 2 places/]);
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("In review");
});

test("Hide all answers every value at once, in one step of undo", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await markText(page, 1, aAccount, "Financial account");
  await approve(page, asks());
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
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");

  await gateRow(page, "Jane Roe").getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Not started");
  await approve(page, undefined);
  await expect(notifications(page)).toContainText("letter-b.pdf is approved.");
});

test("while a document is still checked, Approve and its Download are off, and say why", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Checking for hidden values");
  await expect(downloadButton(page)).toBeDisabled();
  await expect(downloadButton(page)).toHaveAccessibleDescription("Checking for hidden values");
  // The list says nothing while the check goes.
  await expect(inExplorer(page, "letter-b.pdf")).not.toContainText(/to check|Couldn't check/);
  await release();
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");
});

test("each row's arrows step through its value's places in page order, and the page draws every proposed place, the one shown stronger", async ({ page }) => {
  await openLetters(page);
  await markText(page, 1, aJaneRoe, "Person");
  await markText(page, 1, aAccount, "Financial account");
  await approve(page, asks());
  await show(page, "letter-b.pdf");
  const drawn = page.locator("#page-1 [data-proposed]");
  const current = page.locator('#page-1 [data-proposed="current"]');
  // Four places, "Jane / Roe" across a line drawn in two parts; none is shown yet.
  await expect(drawn).toHaveCount(5);
  await expect(current).toHaveCount(0);
  const jane = gateRow(page, "Jane Roe");
  const account = gateRow(page, "1234 5678");
  await expect(jane).toContainText("Person · 2 places");
  // Under a heading per type, as the marks are.
  const groups = proposalGate(page).locator("[data-type-group]");
  await expect(groups.getByRole("button", { expanded: true })).toHaveText(["Person · 1", "Financial account · 1"]);
  // A step brings its place into view: from the foot of the page, back up to the letter's name.
  const pane = page.getByRole("main");
  const bottom = await pane.evaluate((main) => {
    main.scrollTo({ top: main.scrollHeight });
    return main.scrollTop;
  });
  expect(bottom).toBeGreaterThan(0);
  const next = jane.getByRole("button", { name: "Next place of Jane Roe" });
  const before = await next.boundingBox();
  expect(before).not.toBeNull();
  await next.click();
  await expect(jane).toContainText("Place 1 of 2");
  // "2 places" becoming "Place 1 of 2" leaves the arrow under the pointer.
  expect((await next.boundingBox())?.x).toBe(before?.x);
  await expect(jane).toHaveAttribute("aria-current", "true");
  await expect(current).toHaveCount(1);
  await expect.poll(() => pane.evaluate((main) => main.scrollTop)).toBeLessThan(bottom);
  await next.click();
  await expect(jane).toContainText("Place 2 of 2");
  await expect(current).toHaveCount(2);
  await expect(page.locator(".sr-only[aria-live=polite]", { hasText: "Place 2 of 2, page 1" })).toBeAttached();
  // Round from the last place to the first, and back.
  await next.click();
  await expect(jane).toContainText("Place 1 of 2");
  await jane.getByRole("button", { name: "Previous place of Jane Roe" }).click();
  await expect(jane).toContainText("Place 2 of 2");
  // Choosing a row goes to its first place.
  await account.getByRole("button", { name: "1234 5678", exact: true }).click();
  await expect(account).toContainText("Place 1 of 2");
  await expect(account).toHaveAttribute("aria-current", "true");
  await expect(jane).not.toHaveAttribute("aria-current");
  await expect(jane).toContainText("Person · 2 places");
  // A type's group folds; Hide all still counts its value.
  await groups.getByRole("button", { name: "Person · 1" }).click();
  await expect(jane).toHaveCount(0);
  await expect(proposalGate(page).getByRole("button", { name: "Hide all, 2 values" })).toBeVisible();
  await groups.getByRole("button", { name: "Person · 1" }).click();
  // An answer to another row leaves the place shown where it is.
  await jane.getByRole("button", { name: "Keep Jane Roe visible" }).click();
  await expect(account).toContainText("Place 1 of 2");
  await expect(account).toHaveAttribute("aria-current", "true");
  await expect(drawn).toHaveCount(2);
});

test("a part of an image is proposed with its picture, and Hide covers every copy of it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoA, logoB);
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await approve(page, asks());

  await show(page, "logo-b.pdf");
  // The only row: its name is the picture.
  const row = proposalGate(page).getByRole("listitem");
  await expect(row).toContainText("Redacted · 3 places");
  await expect(row.getByRole("img", { name: "Part of an image" })).toBeVisible();
  // The arrows step through its three places, though all are on one page.
  for (const at of ["Place 1 of 3", "Place 2 of 3", "Place 3 of 3"]) {
    await row.getByRole("button", { name: "Next place of Part of an image" }).click();
    await expect(row).toContainText(at);
  }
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

test("a value whose document was removed is still proposed", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await explorer(page).getByRole("button", { name: "Remove letter-a.pdf" }).click();
  await page.getByRole("dialog", { name: "Remove letter-a.pdf from this project?" }).getByRole("button", { name: "Remove" }).click();
  await expect(inExplorer(page, "letter-a.pdf")).toHaveCount(0);

  await show(page, "letter-b.pdf");
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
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

/** Approves letter-b.pdf with nothing marked, then letter-a.pdf with "Jane Roe" marked, so letter-b.pdf is approved and asked. */
async function approveBThenA(page: Page): Promise<void> {
  await openLetters(page);
  await show(page, "letter-b.pdf");
  await approve(page, undefined);
  await approveJaneInA(page);
  await saved(page);
}

/** From the next load on, the check of letter-b.pdf fails: its stored text and images are files of one name, each read once as the project opens to place the marks, then by its check, so the third read of that name is the check's. */
async function failCheckOfB(page: Page): Promise<void> {
  await failReadFromStart(page, `${await documentId(page, firstProject, "letter-b.pdf")}.json`, 3);
}

test("a document not yet approved can't be downloaded before its check has started", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  const release = await holdReadFromStart(page, `${await documentId(page, firstProject, "letter-b.pdf")}.json`, 1);
  await page.reload();
  await show(page, "letter-b.pdf");
  await expect(downloadButton(page)).toBeDisabled();
  await expect(downloadButton(page)).toHaveAccessibleDescription("Checking for hidden values");
  await release();
  await expect(downloadButton(page)).toHaveAccessibleDescription("Check the hidden values first");
});

test("a document not yet approved whose check fails says so, can't be downloaded, and Try again checks it", async ({ page }) => {
  await openLetters(page);
  await approveJaneInA(page);
  await saved(page);
  await failCheckOfB(page);
  await page.reload();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Couldn't check");

  await show(page, "letter-b.pdf");
  await expect(downloadButton(page)).toBeDisabled();
  await expect(downloadButton(page)).toHaveAccessibleDescription("Couldn't check against your other documents.");
  await explorer(page).getByRole("button", { name: "Check letter-b.pdf again" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
});

test("an approved document whose check fails still downloads, after one line with Try again", async ({ page }) => {
  await approveBThenA(page);
  await failCheckOfB(page);
  await page.reload();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Couldn't check");

  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await expect(downloadWarning(page)).toHaveAccessibleName("Couldn't check against your other documents.");
  await downloadWarning(page).getByRole("button", { name: "Try again" }).click();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
});

test("an approved document's download waits while it is still checked, then asks", async ({ page }) => {
  await approveBThenA(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await expect(downloadWarning(page)).toHaveCount(0);
  await release();
  await expect(downloadWarning(page)).toHaveAccessibleName("1 value hidden in other documents is readable here.");
});

test("a download waiting for its document's check is dropped when another document comes in front", async ({ page }) => {
  await approveBThenA(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await showOriginal(page);
  await show(page, "letter-a.pdf");
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
  // Neither the line nor a save of letter-a.pdf comes, though letter-b.pdf's check has landed.
  await expect(downloadWarning(page)).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, "savedFile"))).toBeUndefined();
});

test("a download waiting for its document's check is dropped when the document stops being approved", async ({ page }) => {
  await approveBThenA(page);
  const release = await holdApprovalSearch(page);
  await page.reload();
  await show(page, "letter-b.pdf");
  await pressDownload(page);
  await showOriginal(page);
  await markText(page, 1, bStatement, "Person");
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("In review");
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("1 to check");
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

  // Still hidden across the project: a document added now is asked.
  await addDocuments(page, oneWordPdf);
  await expect(gateRow(page, "Jane Roe")).toBeVisible();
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
  test(`Auto's finding accepted at 1 of 2 places ${order} the other document's approval leaves Hide alone, holds no approval, and keeps the download off`, async ({ page }) => {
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
    await approve(page, asks());
    if (order === "after") await acceptInB();

    await show(page, "letter-b.pdf");
    const row = gateRow(page, "1234 5678");
    await expect(row).toContainText("1 place · partly hidden here");
    await expect(row.getByRole("button", { name: /^Keep/ })).toHaveCount(0);
    // Found here as a US bank account, hidden in letter-a.pdf as a financial account: Hide keeps this document's type.
    await expect(row).not.toContainText("Financial account");
    await expect(downloadButton(page)).toBeDisabled();
    await expect(downloadButton(page)).toHaveAccessibleDescription("Check the hidden values first");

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
