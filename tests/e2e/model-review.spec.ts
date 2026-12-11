// Reviewing the two stages (docs/designs/model-stage.md, Technical Plan, section 13; CUJ 3, 4 and
// 9): each stage is accepted on its own, in either order; the panel stays while the model reads
// and never changes the stage in front by itself; a value both stages find is the pattern
// stage's alone; a model row says what found it and its type can be changed. The model worker is
// a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { documentId, firstProject, fixturePath, notifications, openPdf, saved, storedText, tabTo } from "./app";
import { accept, announced, chooseProfile, findingOf, findingRows, findingsFile, findingsPanel, marksStored, openWithModel, runButton, stageDot, statement, stopButton } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

// auto-card.pdf's card number, which the pattern stage finds (tests/oracle/make_fixtures.py).
const card = "4111 1111 1111 1111";
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };

const heading = (page: Page) => findingsPanel(page).getByRole("heading", { level: 2 });

test("the pattern stage is accepted while the model reads; the panel stays on it, says when the model's findings are ready, and the model stage is accepted after", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold" }, hits: { 0: [statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: reading page 1 of 1");

  await accept(page, 1);

  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: accepted");
  await expect(heading(page)).toHaveText("Pattern findings");
  await expect(findingsPanel(page)).toContainText("Pattern findings: accepted");
  await expect.poll(() => marksStored(page)).toBe(1);
  await expect(page.getByRole("banner").getByRole("button", { name: "Select text", exact: true })).toBeDisabled();
  await expect(stopButton(page)).toBeVisible();

  await model.release();

  await expect(announced(page, "Model findings are ready: 2 to review. Auto has finished.")).toHaveCount(1);
  await expect(notifications(page)).not.toContainText("Model findings are ready");
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 2 to review");
  await expect(heading(page)).toHaveText("Pattern findings");
  await expect(stageDot(page, "Pattern findings")).toHaveAttribute("aria-current", "true");
  await stageDot(page, "Model findings").click();
  await expect(heading(page)).toHaveText("Model findings");
  await expect(findingRows(page)).toHaveCount(2);
  await accept(page, 2);

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect.poll(() => marksStored(page)).toBe(3);
  await expect(page.getByRole("banner").getByRole("button", { name: "Select text", exact: true })).toBeEnabled();
});

test("the model stage can be accepted first, and the pattern stage after", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");

  await stageDot(page, "Model findings").click();
  await accept(page, 1);

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: accepted");
  await expect.poll(() => marksStored(page)).toBe(1);
  await stageDot(page, "Pattern findings").click();
  await expect(findingRows(page)).toHaveCount(1);
  await accept(page, 1);

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect.poll(() => marksStored(page)).toBe(2);
});

test("a value both stages find is the pattern stage's alone; the model's rows say what found them", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: card, identifier: "payment-card", label: "card_number", strong: true }, statement, reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 2 to review");
  expect(await findingRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-text")))).toEqual([card]);

  await stageDot(page, "Model findings").click();

  const rows = findingRows(page);
  expect(await Promise.all((await rows.all()).map(findingOf))).toEqual([
    { text: "Statement", identifier: "company", places: 1 },
    { text: "Reference", identifier: "person", places: 1 },
  ]);
  await expect(rows.nth(0)).toContainText("found by the model, strong match");
  await expect(rows.nth(1)).toContainText("found by the model");
  await expect(rows.nth(1)).not.toContainText("strong match");
});

test("a model row's type can be changed in place of unticking it, and its type control says so", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await stageDot(page, "Model findings").click();
  const row = findingRows(page).filter({ hasText: "Reference" });
  const pencil = row.getByRole("button", { name: "Change the type of Reference" });

  await expect(pencil).toHaveAccessibleDescription("If the type is wrong, change it here. Unticking the row means this value is not offered again in this document.");
  await row.hover();
  await pencil.click();
  await page.getByRole("combobox", { name: "Type for Reference" }).fill("Company");
  await page.keyboard.press("Enter");

  await expect(row).toHaveAttribute("data-identifier", "company");
  await expect(row).toContainText("Chosen by user");
});

test("the dots are buttons named by their stage's state, reached and pressed by keyboard; the current one is marked", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  const modelDot = stageDot(page, "Model findings");
  await expect(modelDot).toHaveAccessibleName("Model findings: 1 to review");
  await expect(modelDot).not.toHaveAttribute("aria-current");
  const size = await modelDot.boundingBox();
  expect(size?.width).toBeGreaterThanOrEqual(24);
  expect(size?.height).toBeGreaterThanOrEqual(24);

  await tabTo(page, modelDot);
  await page.keyboard.press("Enter");

  await expect(modelDot).toHaveAttribute("aria-current", "true");
  await expect(modelDot).toBeFocused();
  await expect(heading(page)).toHaveText("Model findings");
  await expect(stageDot(page, "Pattern findings")).not.toHaveAttribute("aria-current");
});

test("the model stage's review is closed on its own: its dot says so, its hits and state files go and its run file stays, and the pattern stage's review stays open", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await stageDot(page, "Model findings").click();
  await expect(findingRows(page)).toHaveText([/Statement/]);
  const document = await documentId(page, firstProject, "auto-card.pdf");

  await findingsPanel(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: closed");
  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: 1 to review");
  await saved(page);
  expect(await marksStored(page)).toBe(0);
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeUndefined();
  expect(await storedText(page, await findingsFile(page, document, "model.state"))).toBeUndefined();
  expect(await storedText(page, await findingsFile(page, document, "model.run"))).toBeDefined();
  expect(await storedText(page, await findingsFile(page, document, "hits"))).toBeDefined();
});
