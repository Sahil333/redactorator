// Auto mode's lock (docs/designs/model-stage.md, Technical Plan, sections 8 and 13): hand marking,
// undo of the marks and a new run are refused on a document while a run is going on it or a findings
// review is open on it, and so is approving it; undo takes back the review's own steps
// (docs/designs/review-undo.md). Each control the lock disables says why, as its description
// and its hover text, and the message area says nothing of it (owner, 11 December 2026); nothing in
// the top bar moves. Accept and Close wait for the end of the run, and say why, while the rows can
// be worked on (appendix C, C-2 and C-3).
import { expect, type Locator, type Page } from "@playwright/test";
import { approve, approveButton, fixturePath, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, saved, show } from "./app";
import { chooseProfile, findingsPanel, openWithModel, runButton, sectionHeader, sectionRows, statement, stopButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

// Each control's description and hover text.
const duringRun = {
  marking: "Auto is running on this document. When it finishes, or you stop it, accept or close its findings to mark by hand or undo.",
  approve: "Auto is running on this document. When it finishes, or you stop it, accept or close its findings before you approve.",
};
const withReview = {
  marking: "This document has findings waiting. Accept or close them to mark by hand, undo, approve or run Auto again.",
  approve: "This document has findings waiting. Accept or close them before you approve.",
  auto: "Accept or close the findings first.",
};

/** That `control`, named `name`, says `why` as its description and in its hover text, after its name when it has one there. */
async function saysWhy(control: Locator, why: string, name?: string): Promise<void> {
  await expect(control).toHaveAccessibleDescription(why);
  await expect(control).toHaveAttribute("title", name === undefined ? why : `${name}. ${why}`);
}

/** That the message area says none of the lock's sentences. */
async function noLockLine(page: Page): Promise<void> {
  await expect(notifications(page)).not.toContainText(/Auto is running|findings waiting|Accept or close the findings first/);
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
const undoButton = (page: Page) => banner(page).getByRole("button", { name: "Undo", exact: true });

/** Where every control of the top bar is. */
const placesOf = (page: Page) =>
  banner(page)
    .locator("button, a, label")
    .evaluateAll((controls) =>
      controls.map((control) => {
        const { x, y, width, height } = control.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }),
    );

test("during a run on the document, hand marking, undo and Approve are disabled and say why, until the run is stopped", async ({ page }) => {
  await fakeDetection(page, neverAnswers);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  await expect(undoButton(page)).toBeEnabled();
  const idle = await placesOf(page);

  await runButton(page).click();

  await expect(stopButton(page)).toBeVisible();
  for (const name of ["Select text", "Draw box"] as const) {
    await expect(tool(page, name)).toBeDisabled();
    await saysWhy(tool(page, name), duringRun.marking, name);
  }
  await expect(undoButton(page)).toBeDisabled();
  await saysWhy(undoButton(page), duringRun.marking, "Undo");
  await expect(approveButton(page)).toBeDisabled();
  await saysWhy(approveButton(page), duringRun.approve);
  await noLockLine(page);
  expect(await placesOf(page)).toEqual(idle);

  await stopButton(page).click();

  await expect(runButton(page)).toBeEnabled();
  await expect(tool(page, "Select text")).toBeEnabled();
  await expect(tool(page, "Select text")).not.toHaveAccessibleDescription(duringRun.marking);
  await expect(tool(page, "Select text")).toHaveAttribute("title", "Select text");
  await expect(undoButton(page)).toBeEnabled();
  await expect(undoButton(page)).toHaveAccessibleDescription("mark Jane Roe");
  await expect(undoButton(page)).toHaveAttribute("title", "Undo: mark Jane Roe");
  await expect(approveButton(page)).toBeEnabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await expect(approveButton(page)).not.toHaveAttribute("title");
  expect(await placesOf(page)).toEqual(idle);
});

test("with a findings review open, hand marking, undo, Auto and Approve are disabled; Auto and Approve say why; closing it lifts the lock", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  const idle = await placesOf(page);

  await runButton(page).click();

  const panel = findingsPanel(page);
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  await expect(tool(page, "Select text")).toBeDisabled();
  await saysWhy(tool(page, "Select text"), withReview.marking, "Select text");
  await expect(undoButton(page)).toBeDisabled();
  await saysWhy(undoButton(page), withReview.marking, "Undo");
  await expect(runButton(page)).toBeDisabled();
  await saysWhy(runButton(page), withReview.auto);
  await expect(approveButton(page)).toBeDisabled();
  await saysWhy(approveButton(page), withReview.approve);
  await noLockLine(page);
  expect(await placesOf(page)).toEqual(idle);

  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(runButton(page)).toBeEnabled();
  await expect(runButton(page)).toHaveAccessibleDescription("");
  await expect(runButton(page)).not.toHaveAttribute("title");
  await expect(tool(page, "Select text")).toBeEnabled();
  await expect(tool(page, "Select text")).toHaveAttribute("title", "Select text");
  await expect(approveButton(page)).toBeEnabled();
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

test("while the model reads, Accept and Close are refused and say why, the rows can still be ticked, and the lock holds with the sentences of a run going and nothing in the message area", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  const idle = await placesOf(page);
  await runButton(page).click();
  const panel = findingsPanel(page);
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 1 of 1");

  const waits = "Auto is still running. Wait for it to finish, or press Stop.";
  for (const name of ["Close", "Accept"]) {
    const button = panel.getByRole("button", { name, exact: true });
    await expect(button).toBeDisabled();
    await saysWhy(button, waits);
  }
  const row = sectionRows(page, "Patterns").getByRole("checkbox");
  await row.uncheck();
  await expect(row).not.toBeChecked();
  await row.check();
  for (const name of ["Select text", "Draw box"] as const) {
    await expect(tool(page, name)).toBeDisabled();
    await saysWhy(tool(page, name), duringRun.marking, name);
  }
  // Undo takes back the review's own steps, the tick then the untick (docs/designs/review-undo.md); then the lock holds.
  await expect(undoButton(page)).toBeEnabled();
  await undoButton(page).click();
  await undoButton(page).click();
  await expect(row).toBeChecked();
  await expect(undoButton(page)).toBeDisabled();
  await saysWhy(undoButton(page), duringRun.marking, "Undo");
  await expect(approveButton(page)).toBeDisabled();
  await saysWhy(approveButton(page), duringRun.approve);
  await noLockLine(page);
  await expect(notifications(page)).not.toContainText(/The model is reading|still running/);
  expect(await placesOf(page)).toEqual(idle);

  await model.release();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(panel.getByRole("button", { name: "Accept", exact: true })).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Close", exact: true })).toHaveAccessibleDescription("");
  await saysWhy(tool(page, "Select text"), withReview.marking, "Select text");
  await saysWhy(approveButton(page), withReview.approve);
  await noLockLine(page);
  expect(await placesOf(page)).toEqual(idle);
});
