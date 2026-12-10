// One undo for a run (docs/designs/model-stage.md, Technical Plan, section 9; CUJ 5): the second
// Accept of a run joins the first one's undo step, so one undo takes back both stages' marks and
// redo puts them back; the undo dialog gives each stage's counts. After a reload between the two
// Accepts, or another document's approval that spreads marks into this one, the second Accept has
// a step of its own, and the dialog names only its stage. The model worker is a fake (fakes.ts,
// fakeModel).
import { expect, type Page } from "@playwright/test";
import { keyOf } from "../../engine/model/match";
import { approve, firstProject, type PointBox, fixturePath, inExplorer, markText, marks, openPdf, projectFile, saved, show } from "./app";
import { accept, chooseProfile, field, findingRows, findingsPanel, marksStored, openWithModel, runButton, stageDot, statement } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-card.pdf's "Reference", before its near-miss card number (tests/oracle/make_fixtures.py).
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };

const undoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const undoDialog = (page: Page) => page.getByRole("dialog", { name: "Undo Auto's marks?" });

/** Presses Undo and agrees to the undo dialog, once it holds `lines` and nothing else. */
async function undoAfterDialog(page: Page, lines: readonly string[]): Promise<void> {
  await undoButton(page).click();
  await expect(undoDialog(page).locator("p")).toHaveText([...lines]);
  await undoDialog(page).getByRole("button", { name: "Remove marks" }).click();
  await expect(undoDialog(page)).toHaveCount(0);
}

/** Runs Auto on auto-card.pdf and accepts its pattern stage, whose one card number becomes a mark. */
async function acceptPatterns(page: Page): Promise<void> {
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName(/^Model findings: \d+ to review$/);
  await accept(page, 1);
  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: accepted");
}

/** The first document's rejected values, as last saved. */
async function rejectedStored(page: Page): Promise<unknown> {
  await saved(page);
  const documents = field(await projectFile(page, firstProject), "documents");
  return Array.isArray(documents) ? field(documents[0], "rejected") : undefined;
}

test("one undo after both Accepts removes both stages' marks, after a dialog with each stage's counts; redo puts them back, and undo asks again", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await acceptPatterns(page);
  await expect(undoButton(page)).toBeDisabled();
  await stageDot(page, "Model findings").click();
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(3);
  await expect(inExplorer(page, "auto-card.pdf")).not.toContainText("Findings to review");

  const both = ["Pattern findings: 1 mark for 1 value.", "Model findings: 2 marks for 2 values."];
  await undoAfterDialog(page, both);

  await expect(marks(page)).toHaveCount(0);
  await expect(undoButton(page)).toBeDisabled();
  await expect.poll(() => marksStored(page)).toBe(0);
  await redoButton(page).click();
  await expect(marks(page)).toHaveCount(3);
  await undoAfterDialog(page, both);
  await expect(marks(page)).toHaveCount(0);
});

test("the model stage accepted first and the pattern stage after are one undo too; the dialog lists the pattern stage first, and a value unticked stays rejected", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await stageDot(page, "Model findings").click();
  await findingRows(page).filter({ hasText: "Reference" }).getByRole("checkbox").uncheck();
  await accept(page, 1);
  await stageDot(page, "Pattern findings").click();
  await accept(page, 1);
  await expect(marks(page)).toHaveCount(2);

  await undoAfterDialog(page, ["Pattern findings: 1 mark for 1 value.", "Model findings: 1 mark for 1 value."]);

  await expect(marks(page)).toHaveCount(0);
  expect(await rejectedStored(page)).toEqual([keyOf("Reference")]);
});

test("a second Accept that only rejects adds nothing to the run's step: the dialog names the first stage alone", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await acceptPatterns(page);
  await stageDot(page, "Model findings").click();
  await findingRows(page).getByRole("checkbox").uncheck();
  await findingsPanel(page).getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByRole("dialog", { name: "Accept with nothing ticked?" }).getByRole("button", { name: "Accept" }).click();
  await expect(marks(page)).toHaveCount(1);

  await undoAfterDialog(page, ["Pattern findings: 1 mark for 1 value."]);

  await expect(marks(page)).toHaveCount(0);
  expect(await rejectedStored(page)).toEqual([keyOf("Reference")]);
});

test("after a reload between the two Accepts, the model stage's Accept has its own step: one undo removes its marks alone, and the pattern stage's stay", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await acceptPatterns(page);
  await saved(page);

  await page.reload();
  await stageDot(page, "Model findings").click();
  await accept(page, 1);
  await expect(marks(page)).toHaveCount(2);

  await undoAfterDialog(page, ["Model findings: 1 mark for 1 value."]);

  await expect(marks(page)).toHaveText([/4111 1111 1111 1111/]);
  await expect(undoButton(page)).toBeDisabled();
});

test("after another document's approval spreads a mark into this one between the two Accepts, the model stage's Accept has its own step", async ({ page }) => {
  // auto-pages.pdf's "Statement page 1" is at x 72, y 700, in 12 pt Helvetica: "Statement" ends at x 126.7.
  const statementOnPages: PointBox = [72, 79.1, 126.7, 95.6];
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf, pagesPdf);
  await chooseProfile(page, []);
  await show(page, "auto-card.pdf");
  await acceptPatterns(page);

  await show(page, "auto-pages.pdf");
  await markText(page, 1, statementOnPages, "Redacted");
  await approve(page, /hides 1 place in auto-card\.pdf/);
  await show(page, "auto-card.pdf");
  await expect.poll(() => marksStored(page)).toBe(2);
  await stageDot(page, "Model findings").click();
  await accept(page, 1);
  await expect(marks(page)).toHaveCount(3);

  await undoAfterDialog(page, ["Model findings: 1 mark for 1 value."]);

  await expect(marks(page)).toHaveCount(2);
  await expect(undoButton(page)).toBeDisabled();
});
