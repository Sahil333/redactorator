// One undo for a run (docs/designs/model-stage.md, appendix C, C-5; CUJ 5): the one Accept of a
// run is one change, so one undo takes back the marks of both stages and redo puts them back; the
// undo dialog gives one pair of counts. Rejected values are not undone. The model worker is a fake
// (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { keyOf } from "../../engine/model/match";
import { firstProject, fixturePath, inExplorer, marks, openPdf, projectFile, saved } from "./app";
import { accept, chooseProfile, field, marksStored, openWithModel, runButton, sectionHeader, sectionRows, statement } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

// auto-card.pdf's "Reference", before its near-miss card number (tests/oracle/make_fixtures.py).
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };

const undoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const undoDialog = (page: Page) => page.getByRole("dialog", { name: "Undo Auto's marks?" });

/** Presses Undo and agrees to the undo dialog, once it holds `line` and nothing else. */
async function undoAfterDialog(page: Page, line: string): Promise<void> {
  await undoButton(page).click();
  await expect(undoDialog(page).locator("p")).toHaveText([line]);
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

test("a value unticked in the model's section is rejected at the Accept, and stays rejected after the undo of its marks", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await sectionRows(page, "Model").filter({ hasText: "Reference" }).getByRole("checkbox").uncheck();
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(2);

  await undoAfterDialog(page, "2 marks for 2 values.");

  await expect(marks(page)).toHaveCount(0);
  expect(await rejectedStored(page)).toEqual([keyOf("Reference")]);
});

test("an Accept whose marks all come from one section is one step too: the dialog counts them alone", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runToEnd(page);
  await sectionRows(page, "Model").getByRole("checkbox").uncheck();
  await accept(page, 1);
  await expect(marks(page)).toHaveCount(1);

  await undoAfterDialog(page, "1 mark for 1 value.");

  await expect(marks(page)).toHaveCount(0);
  await expect(undoButton(page)).toBeDisabled();
  expect(await rejectedStored(page)).toEqual([keyOf("Reference")]);
});
