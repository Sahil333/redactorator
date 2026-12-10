// Auto mode's lock (docs/designs/model-stage.md, Technical Plan, sections 8 and 13): hand marking,
// undo and a new run are refused on a document while a run is going on it or a findings review is
// open on it, and so is approving it. Each control the lock disables says why, as its description
// and the message area shows one line for them all; nothing in the top bar moves.
import { expect, type Page } from "@playwright/test";
import { approve, approveButton, fixturePath, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, saved, show } from "./app";
import { chooseProfile, findingsPanel, openWithModel, runButton, stageDot, stopButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

// Each control's description, and the one line the message area shows for them all.
const duringRun = {
  marking: "Auto is running on this document. When it finishes, or you stop it, accept or close its findings to mark by hand or undo.",
  approve: "Auto is running on this document. When it finishes, or you stop it, accept or close its findings before you approve.",
  line: "Auto is running on this document. When it finishes, or you stop it, accept or close its findings to mark by hand, undo or approve.",
};
const withReview = {
  approve: "This document has findings waiting. Accept or close them before you approve.",
  auto: "Accept or close the findings first.",
  line: "This document has findings waiting. Accept or close them to mark by hand, undo, approve or run Auto again.",
};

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
    await expect(tool(page, name)).toHaveAccessibleDescription(duringRun.marking);
  }
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(duringRun.marking);
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription(duringRun.approve);
  await expect(notifications(page).getByRole("listitem").filter({ hasText: /^Auto is running/ })).toHaveText([duringRun.line]);
  expect(await placesOf(page)).toEqual(idle);

  await stopButton(page).click();

  await expect(runButton(page)).toBeEnabled();
  await expect(tool(page, "Select text")).toBeEnabled();
  await expect(tool(page, "Select text")).not.toHaveAccessibleDescription(duringRun.marking);
  await expect(undoButton(page)).toBeEnabled();
  await expect(undoButton(page)).not.toHaveAccessibleDescription(duringRun.marking);
  await expect(approveButton(page)).toBeEnabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await expect(notifications(page)).not.toContainText(duringRun.line);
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
  await expect(tool(page, "Select text")).toHaveAccessibleDescription(withReview.line);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(withReview.line);
  await expect(runButton(page)).toBeDisabled();
  await expect(runButton(page)).toHaveAccessibleDescription(withReview.auto);
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription(withReview.approve);
  await expect(notifications(page).getByRole("listitem").filter({ hasText: /^This document has findings waiting/ })).toHaveText([withReview.line]);
  await expect(notifications(page)).not.toContainText(withReview.approve);
  await expect(notifications(page)).not.toContainText(withReview.auto);
  expect(await placesOf(page)).toEqual(idle);

  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(runButton(page)).toBeEnabled();
  await expect(runButton(page)).toHaveAccessibleDescription("");
  await expect(tool(page, "Select text")).toBeEnabled();
  await expect(approveButton(page)).toBeEnabled();
  await expect(notifications(page)).not.toContainText(withReview.line);
});

test("during a run on another document, Auto is disabled here and names that document, and this document can still be marked and approved", async ({ page }) => {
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
  await expect(runButton(page)).toHaveAccessibleDescription(why);
  await expect(notifications(page)).toContainText(why);
  await markText(page, 1, janeRoe, "Person");
  await expect(marks(page)).toHaveCount(1);
  await expect(approveButton(page)).toHaveAccessibleDescription("");
  await approve(page, undefined);
});

test("while the model reads after the pattern stage was accepted, the lock holds, with the sentences of a run going and one line in the message area", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold" }, hits: { 0: [{ text: "Statement", identifier: "company", label: "company", strong: true }] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  const idle = await placesOf(page);
  await runButton(page).click();
  const panel = findingsPanel(page);
  await panel.getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByRole("dialog", { name: "Accept 1 finding?" }).getByRole("button", { name: "Accept" }).click();

  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: accepted");
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: reading page 1 of 1");
  for (const name of ["Select text", "Draw box"] as const) {
    await expect(tool(page, name)).toBeDisabled();
    await expect(tool(page, name)).toHaveAccessibleDescription(duringRun.marking);
  }
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(duringRun.marking);
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription(duringRun.approve);
  await expect(notifications(page).getByRole("listitem").filter({ hasText: /^(Auto is running|This document has findings waiting)/ })).toHaveText([duringRun.line]);
  await expect(notifications(page)).toContainText("The model is reading page 1 of 1");
  expect(await placesOf(page)).toEqual(idle);

  await model.release();

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");
  await expect(tool(page, "Select text")).toHaveAccessibleDescription(withReview.line);
  await expect(approveButton(page)).toHaveAccessibleDescription(withReview.approve);
  await expect(notifications(page).getByRole("listitem").filter({ hasText: /^This document has findings waiting/ })).toHaveText([withReview.line]);
  expect(await placesOf(page)).toEqual(idle);
});
