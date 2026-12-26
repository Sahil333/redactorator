// The phase band under the top bar (docs/designs/phased-workbench.md, slice 2, and the owner's
// decisions of 25 December 2026): one line of steps, Auto, In review and Approved, a few words on
// the current step only, and the phase's main button at its end. The steps are not buttons, their
// state is said in words, and each change is announced.
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  aJaneRoe,
  approvalDialog,
  approve,
  approveButton,
  asks,
  currentStep,
  documentId,
  firstProject,
  inExplorer,
  letterA,
  letterB,
  markText,
  openApp,
  openPdf,
  phaseBand,
  projectFolder,
  RECORD,
  saved,
  show,
  storedJson,
  type PointBox,
  writeStored,
  review,
} from "./app";
import { checked, chooseProfile, findingRows, preparedHits, runButton, stopButton } from "./auto";
import { failReadFromStart, fakeDetection } from "./fakes";

// "Statement" in letter-b.pdf (tests/oracle/README.md).
const bStatement: PointBox = [72, 79.1, 126.7, 95.6];

/** What the band says aloud of the open document: its file, its current step and the step's words. */
const announced = (page: Page) => phaseBand(page).locator("p[aria-live=polite]");

/** Each step's name and state, as a screen reader reads them. */
const steps = (page: Page) => phaseBand(page).getByRole("list").getByRole("listitem");

/** A detection worker that never answers a page: the run stays on its first. */
function stalls(scope: Parameters<typeof preparedHits>[0], acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

test("a document not started, then its first run, says so on Auto; the steps are words, not buttons, and each change is announced", async ({ page }) => {
  await fakeDetection(page, stalls);
  await openApp(page);
  await openPdf(page, letterB);
  await expect(currentStep(page)).toContainText("Auto");
  await expect(currentStep(page)).toContainText("Not run yet");
  for (const [at, said] of ["Auto, current step", "In review, not yet", "Approved, not yet"].entries()) await expect(steps(page).nth(at)).toContainText(said);
  await expect(phaseBand(page).getByRole("list").getByRole("button")).toHaveCount(0);
  // Nothing is said as the document opens, nor as a run's page changes: only as the step does.
  await expect(announced(page)).toHaveText("");
  await expect(approveButton(page)).toHaveCount(0);

  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(currentStep(page)).toContainText("Page 1 of 1");
  await expect(announced(page)).toHaveText("");
  await stopButton(page).click();
  await expect(currentStep(page)).toContainText("In review");
  await expect(steps(page).first()).toContainText("Auto, done");
  await expect(announced(page)).toHaveText("letter-b.pdf: In review, Nothing listed.");
});

test("findings open are no reason to wait: the band counts the values that will be hidden, in marks and ticked findings together, and the document list says nothing of them", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, letterB);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await expect(currentStep(page)).toContainText("1 value");
  await markText(page, 1, bStatement, "Company");
  await expect(currentStep(page)).toContainText("2 values");
  await expect(approveButton(page)).toBeEnabled();
  await expect(inExplorer(page, "letter-b.pdf")).toHaveText(/In review$/);
  await findingRows(page).getByRole("checkbox").first().uncheck();
  await expect(currentStep(page)).toContainText("1 value");
  await approveButton(page).click();
  await expect(approvalDialog(page)).toContainText("1 value hidden");
});

test("a run saves the draft it starts and what it did: after a reload Auto is still done, also once a mark is made by hand", async ({ page }) => {
  await fakeDetection(page, preparedHits, []);
  await openApp(page);
  await openPdf(page, letterB);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(currentStep(page)).toContainText("In review");
  await saved(page);
  await page.reload();
  await expect(currentStep(page)).toContainText("In review");
  await markText(page, 1, bStatement, "Company");
  await expect(currentStep(page)).toContainText("1 value");
  await expect(steps(page).first()).toContainText("Auto, done");
});

test("values to answer, a failed check, and a lost place hold In review, with Approve off and its reason", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await show(page, "letter-b.pdf");
  await markText(page, 1, bStatement, "Company");
  await expect(currentStep(page)).toContainText("1 value");
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await review(page, "letter-b.pdf");
  await expect(currentStep(page)).toContainText("1 to answer");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");

  // The check fails as the project opens again, letter-a.pdf in front so the third read of letter-b.pdf's files is its check's.
  await show(page, "letter-a.pdf");
  await saved(page);
  await failReadFromStart(page, `${await documentId(page, firstProject, "letter-b.pdf")}.json`, 3);
  await page.reload();
  // The check has ended before letter-b.pdf is shown, which reads its files too and could take the read that fails.
  await expect(inExplorer(page, "letter-b.pdf")).toContainText("Couldn't check");
  await show(page, "letter-b.pdf");
  await expect(currentStep(page)).toContainText("Couldn't check");
});

test("a place that no longer matches the page holds Approve off, with its reason", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB);
  await markText(page, 1, bStatement, "Company");
  await saved(page);
  // As if this build read the page otherwise: the mark's letters are found nowhere.
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  await writeStored(page, path, JSON.stringify(await storedJson(page, path)).replaceAll("Statement", "Nowhere12"));
  await page.reload();
  await expect(currentStep(page)).toContainText("1 lost place");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("A place no longer matches the page.");
});
