// What becomes of a run's findings and of undo once they settle (docs/designs/phased-workbench.md,
// section 6): the findings of both stages settle together, when Auto runs again or the document is
// approved, also after a reload during the run. The ticked ones are marks and the unticked ones are
// left visible, and the document's undo ends, since an older step would bring back marks without
// them. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { approve, asks, firstProject, fixturePath, hideAll, markText, marks, openPdf, projectFile, saved, show, type PointBox } from "./app";
import { chooseProfile, field, marksStored, openWithModel, runButton, sectionHeader, sectionHeaders, sectionRows, settle, statement } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-card.pdf's "Reference", before its near-miss card number (tests/oracle/make_fixtures.py).
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };

const undoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });

/** That there is nothing to undo or redo, and Undo gives no reason. */
async function nothingToUndo(page: Page): Promise<void> {
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("aria-description");
  await expect(redoButton(page)).toBeDisabled();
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

test("a second run makes marks of both stages' findings, and ends undo: the steps of the first one's review are gone", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await nothingToUndo(page);
  const tick = sectionRows(page, "Model").filter({ hasText: "Reference" }).getByRole("checkbox");
  await tick.uncheck();
  await tick.check();
  await undoButton(page).click();
  await redoButton(page).click();
  await expect(tick).toBeChecked();
  await expect(undoButton(page)).toBeEnabled();

  await settle(page);
  await expect(marks(page)).toHaveCount(3);
  await nothingToUndo(page);
  await expect.poll(() => marksStored(page)).toBe(3);
});

test("a value unticked in the model's section is left visible by a second run, and not rejected", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await sectionRows(page, "Model").filter({ hasText: "Reference" }).getByRole("checkbox").uncheck();
  await settle(page);
  await expect(marks(page)).toHaveCount(3);
  await expect(marks(page).filter({ hasText: "Reference" })).toContainText("1 place, left visible");
  await nothingToUndo(page);
  await expect.poll(() => marksStored(page)).toBe(2);
  expect(await rejectedStored(page)).toEqual([]);
});

test("after a reload during the run, an approval takes the stored findings of both sections with it", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await saved(page);

  await page.reload();
  await expect(sectionHeaders(page)).toHaveText(["Patterns · 3", "Model · 1"]);
  await approve(page, /4 values hidden/);
  await expect(marks(page)).toHaveCount(4);
  // "Statement" stands on each of the 12 pages.
  await saved(page);
  expect(await marksStored(page)).toBe(15);
});

test("Hide of a value another document's approval proposes, while this one's findings are open, is a step of undo, and its mark stands beside those a second run makes", async ({ page }) => {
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
  await page.getByRole("tablist", { name: "Findings and marks" }).getByRole("tab", { name: /^Marks/ }).click();
  await hideAll(page);
  await expect.poll(() => marksStored(page)).toBe(1);
  await expect(undoButton(page)).toHaveAccessibleDescription("hide Statement");
  await settle(page);
  await expect(marks(page)).toHaveCount(3);
  await expect(marks(page).filter({ hasText: "Statement" })).toHaveCount(1);
  await nothingToUndo(page);
});
