// One undo for a run (docs/designs/model-stage.md, appendix C, C-5; CUJ 5): the one Accept of a
// run is one change, so one undo takes back the marks of both stages and redo puts them back; the
// undo dialog gives one pair of counts. A reload during the run, or another document's approval
// before the Accept, no longer splits it. Rejected values are not undone. The model worker is a
// fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { keyOf } from "../../engine/model/match";
import { approve, asks, firstProject, fixturePath, hideAll, inExplorer, markText, marks, openPdf, projectFile, saved, show, type PointBox } from "./app";
import { accept, chooseProfile, field, marksStored, openWithModel, runButton, sectionHeader, sectionHeaders, sectionRows, statement } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-card.pdf's "Reference", before its near-miss card number (tests/oracle/make_fixtures.py).
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };

const undoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const undoDialog = (page: Page) => page.getByRole("dialog", { name: "Undo Auto's marks?" });

/** Presses Undo and agrees to the undo dialog, once it holds `line` and nothing else. */
async function undoAfterDialog(page: Page, line: string): Promise<void> {
  await undoButton(page).click();
  await expect(undoDialog(page).locator("p")).toHaveText([`${line} The findings do not come back.`]);
  await undoDialog(page).getByRole("button", { name: "Remove marks" }).click();
  await expect(undoDialog(page)).toHaveCount(0);
}

/** Runs Auto on auto-card.pdf, whose pattern stage finds its one card number, and waits for the end of the run. */
async function runToEnd(page: Page): Promise<void> {
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText(/^Model · \d+$/);
}

/** The first document's rejected values, as last saved. */
async function rejectedStored(page: Page): Promise<unknown> {
  await saved(page);
  const documents = field(await projectFile(page, firstProject), "documents");
  return Array.isArray(documents) ? field(documents[0], "rejected") : undefined;
}

test("one undo after the one Accept removes both stages' marks, after a dialog with one line; redo puts them back, and undo asks again", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await expect(undoButton(page)).toBeDisabled();
  await accept(page, 3);
  await expect(marks(page)).toHaveCount(3);
  await expect(inExplorer(page, "auto-card.pdf")).not.toContainText("Findings to review");

  const both = "3 marks for 3 values.";
  await undoAfterDialog(page, both);

  await expect(marks(page)).toHaveCount(0);
  await expect(undoButton(page)).toBeDisabled();
  await expect.poll(() => marksStored(page)).toBe(0);
  await redoButton(page).click();
  await expect(marks(page)).toHaveCount(3);
  await undoAfterDialog(page, both);
  await expect(marks(page)).toHaveCount(0);
});

test("a value unticked in the model's section is left visible at the Accept, and the undo of its marks takes that back too", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await sectionRows(page, "Model").filter({ hasText: "Reference" }).getByRole("checkbox").uncheck();
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(3);

  await undoAfterDialog(page, "2 marks for 2 values.");

  await expect(marks(page)).toHaveCount(0);
  expect(await rejectedStored(page)).toEqual([]);
});

test("an Accept whose marks all come from one section is one step too: the dialog counts them alone", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await sectionRows(page, "Model").getByRole("checkbox").uncheck();
  await accept(page, 1);
  await expect(marks(page)).toHaveCount(2);

  await undoAfterDialog(page, "1 mark for 1 value.");

  await expect(marks(page)).toHaveCount(0);
  await expect(undoButton(page)).toBeDisabled();
  expect(await rejectedStored(page)).toEqual([]);
});

test("after a reload during the run, the one Accept of the stored reviews is one undo step that removes the marks of both sections", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await saved(page);

  await page.reload();
  await expect(sectionHeaders(page)).toHaveText(["Patterns · 3", "Model · 1"]);
  await accept(page, 4);
  await expect(marks(page)).toHaveCount(4);

  // "Statement" stands on each of the 12 pages.
  await undoAfterDialog(page, "15 marks for 4 values.");

  await expect(marks(page)).toHaveCount(0);
  await expect(undoButton(page)).toBeDisabled();
});

test("Hide of a value another document's approval proposes, while this one's reviews are open, leaves the one Accept one undo step, which keeps the mark Hide made", async ({ page }) => {
  // auto-pages.pdf's "Statement page 1" is at x 72, y 700, in 12 pt Helvetica: "Statement" ends at x 126.7.
  const statementOnPages: PointBox = [72, 79.1, 126.7, 95.6];
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf, pagesPdf);
  await chooseProfile(page, []);
  await show(page, "auto-card.pdf");
  await runToEnd(page);

  await show(page, "auto-pages.pdf");
  await markText(page, 1, statementOnPages, "Redacted");
  await approve(page, asks());
  await show(page, "auto-card.pdf");
  const tabs = page.getByRole("tablist", { name: "Findings and marks" });
  await tabs.getByRole("tab", { name: /^Marks/ }).click();
  await hideAll(page);
  await tabs.getByRole("tab", { name: /^Findings/ }).click();
  await expect.poll(() => marksStored(page)).toBe(1);
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(3);

  await undoAfterDialog(page, "2 marks for 2 values.");

  await expect(marks(page)).toHaveText([/Statement/]);
  // Hide is a step of its own, before the Accept.
  await expect(undoButton(page)).toHaveAccessibleDescription("hide Statement");
});
