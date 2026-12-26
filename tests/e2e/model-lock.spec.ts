// Auto mode's lock (docs/designs/model-stage.md, Technical Plan, sections 8 and 13): while a run is
// going on a document, a new run and approving it are refused. Marking by hand is not
// (docs/designs/mark-during-review.md), nor working on the rows found so far, and undo stops at the
// start of the run, saying so when earlier steps are left. Each control the lock disables says why, as its description
// and its hover text, and the message area says nothing of it (owner, 11 December 2026); nothing in
// the top bar moves. Once the run is over its findings lock nothing (docs/designs/phased-workbench.md, slice 5).
import { expect, type Locator, type Page } from "@playwright/test";
import { approve, approveButton, fixturePath, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, saved, show, valuesPanel } from "./app";
import { chooseProfile, openWithModel, runButton, stageText, sectionRows, statement, stopButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

// Undo's description and hover text at the start of the run, with steps from before it left.
const earlierSteps = "Earlier steps can be undone once Auto has finished.";
// Approve's description and hover text.

/** That `control`, named `name`, says `why` as its description and in its hover text, after its name when it has one there. */
async function saysWhy(control: Locator, why: string, name?: string): Promise<void> {
  await expect(control).toHaveAccessibleDescription(why);
  await expect(control).toHaveAttribute("title", name === undefined ? why : `${name}. ${why}`);
}

/** That the message area says none of the lock's sentences. */
async function noLockLine(page: Page): Promise<void> {
  await expect(notifications(page)).not.toContainText(/Auto is (still )?running/);
}

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

const banner = (page: Page) => page.getByRole("banner");
const tool = (page: Page, name: "Select text" | "Draw box") => banner(page).getByRole("button", { name, exact: true });
/** That the marking tools can be used, and give no reason. */
async function toolsWork(page: Page): Promise<void> {
  for (const name of ["Select text", "Draw box"] as const) {
    await expect(tool(page, name)).toBeEnabled();
    await expect(tool(page, name)).not.toHaveAttribute("aria-description");
    await expect(tool(page, name)).toHaveAttribute("title", name);
  }
}

const undoButton = (page: Page) => banner(page).getByRole("button", { name: "Undo", exact: true });

/** That Approve can be pressed, and gives no reason. */
async function canApprove(page: Page): Promise<void> {
  await expect(approveButton(page)).toBeEnabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await expect(approveButton(page)).not.toHaveAttribute("title");
}


test("during a run on the document, the marking tools work, undo stops before the run and says why, and Approve is gone, until the run is stopped", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  await expect(undoButton(page)).toBeEnabled();

  await runButton(page).click();

  await expect(stopButton(page)).toBeVisible();
  await toolsWork(page);
  await expect(undoButton(page)).toBeDisabled();
  await saysWhy(undoButton(page), earlierSteps, "Undo");
  await expect(approveButton(page)).toHaveCount(0);
  await noLockLine(page);

  await stopButton(page).click();

  await expect(runButton(page)).toBeEnabled();
  await toolsWork(page);
  await expect(undoButton(page)).toBeEnabled();
  await expect(undoButton(page)).toHaveAccessibleDescription("mark Jane Roe");
  await expect(undoButton(page)).toHaveAttribute("title", "Undo: mark Jane Roe");
  await canApprove(page);
});

test("with findings open, the marking tools, Auto and Approve can all be used and give no reason, and undo, with no step at all, says nothing", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);

  await runButton(page).click();

  await expect(valuesPanel(page).getByRole("listitem")).toHaveCount(1);
  await toolsWork(page);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("aria-description");
  await expect(undoButton(page)).toHaveAttribute("title", "Undo");
  await expect(runButton(page)).toBeEnabled();
  await expect(runButton(page)).toHaveAccessibleDescription("");
  await expect(runButton(page)).not.toHaveAttribute("title");
  await canApprove(page);
  await noLockLine(page);
});

test("during a run on another document, Auto is disabled here and names that document as its description and hover text, not in the message area, and this document can still be marked and approved", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, cardPdf, oneWordPdf);
  await chooseProfile(page, []);
  await show(page, "auto-card.pdf");
  await runButton(page).click();
  await expect(stopButton(page)).toBeVisible();

  await show(page, "one-word.pdf");

  const why = "Auto is running on auto-card.pdf. Wait for it to finish, or stop it there.";
  await expect(stopButton(page)).toHaveCount(0);
  await expect(runButton(page)).toBeDisabled();
  await saysWhy(runButton(page), why);
  await noLockLine(page);
  await markText(page, 1, janeRoe, "Person");
  await expect(marks(page)).toHaveCount(1);
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await approve(page, undefined);
});

test("while the model reads, the rows can still be ticked and the marking tools work, and Approve is gone, with nothing in the message area", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  await runButton(page).click();
  await expect(stageText(page, "Model")).toHaveText(/(^| · )reading page 1 of 1$/);

  const row = sectionRows(page, "Pattern").getByRole("checkbox");
  await row.uncheck();
  await expect(row).not.toBeChecked();
  await row.check();
  await toolsWork(page);
  // Undo takes back the review's own steps, the tick then the untick (docs/designs/review-undo.md); then there is none.
  await expect(undoButton(page)).toBeEnabled();
  await undoButton(page).click();
  await undoButton(page).click();
  await expect(row).toBeChecked();
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("aria-description");
  await expect(approveButton(page)).toHaveCount(0);
  await noLockLine(page);
  await expect(notifications(page)).not.toContainText(/The model is reading|still running/);

  await model.release();

  await expect(stageText(page, "Model")).toHaveText("1");
  await toolsWork(page);
  await canApprove(page);
  await noLockLine(page);
});
