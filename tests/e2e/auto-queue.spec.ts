// The Auto queue (docs/designs/auto-queue.md): Run Auto on a document while another run goes puts it
// in the queue, and the runs go one after another in the order asked for. Every run here has its model
// stage, whose fake worker holds the first page until the test releases it, so a run lasts as long as
// the test needs.
import { expect, type Page } from "@playwright/test";
import {
  addDocuments,
  approvalDialog,
  approve,
  approveButton,
  currentStep,
  deleteStoredText,
  explorer,
  firstProject,
  fixturePath,
  inExplorer,
  janeRoe,
  markText,
  marks,
  newVersion,
  notifications,
  oneWordPdf,
  openPdf,
  pastAuto,
  phaseBand,
  projectFolder,
  removeStored,
  saved,
  show,
  skipButton,
  twoPagePdf,
} from "./app";
import { chooseProfile, findingRows, openProfileChooser, openWithModel, recordAnnouncements, runButton, section, statement, stopButton } from "./auto";
import { test } from "./coverage";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const heldAtFirstPage = { pages: { 0: "hold" }, hits: { 0: [statement] } } as const;

const takeOutButton = (page: Page) => page.getByRole("button", { name: "Take out of queue", exact: true });
const takeOutOf = (page: Page, file: string) => explorer(page).getByRole("button", { name: `Take ${file} out of the queue`, exact: true });

const isRunning = (page: Page, file: string) => expect(inExplorer(page, file)).toHaveAccessibleName(/Auto is running$/);
const waits = (page: Page, file: string, place: string) => expect(inExplorer(page, file)).toHaveAccessibleName(new RegExp(`Waiting for Auto, ${place}$`));
/** That `file` neither runs nor waits, and stands at `phase` in the document list. */
const isAt = (page: Page, file: string, phase: string) => expect(inExplorer(page, file)).toHaveAccessibleName(new RegExp(`${phase}$`));

/** Presses Run Auto on each of `files` in turn, the last left in front. */
async function runOn(page: Page, ...files: readonly string[]): Promise<void> {
  for (const file of files) {
    await show(page, file);
    await runButton(page).click();
  }
}

/** The card, the word and the two pages in one project that looks for the patterns every run uses, with a model that holds each run. */
async function threeDocuments(page: Page) {
  const model = await openWithModel(page, heldAtFirstPage);
  await openPdf(page, cardPdf, oneWordPdf, twoPagePdf);
  await chooseProfile(page, []);
  await saved(page);
  return model;
}

test("Run Auto on other documents while one runs queues them, and they run one after another in the order asked for; the list, the band and a screen reader say where each is", async ({ page }) => {
  const model = await threeDocuments(page);
  const said = await recordAnnouncements(page);
  await runOn(page, "auto-card.pdf");
  await isRunning(page, "auto-card.pdf");

  // Not the list's order, but the order of the presses.
  await show(page, "two-pages.pdf");
  const why = "Auto is running on auto-card.pdf, so this document will wait its turn.";
  await expect(runButton(page)).toHaveAccessibleDescription(why);
  await expect(runButton(page)).toHaveAttribute("title", why);
  await runButton(page).click();
  await waits(page, "two-pages.pdf", "next");
  await expect(currentStep(page)).toContainText("Waiting, next");
  await expect(skipButton(page)).toHaveCount(0);
  await runOn(page, "one-word.pdf");
  await waits(page, "one-word.pdf", "2nd");
  await expect(currentStep(page)).toContainText("Waiting, 2nd");
  expect(model.started()).toBe(1);

  await model.release();
  await isRunning(page, "two-pages.pdf");
  await isAt(page, "auto-card.pdf", "In review");
  await waits(page, "one-word.pdf", "next");

  await model.release();
  await isRunning(page, "one-word.pdf");
  await expect(stopButton(page)).toBeVisible();
  await model.release();
  await isAt(page, "one-word.pdf", "In review");
  expect(model.started()).toBe(3);
  expect((await said()).map((text) => text.trim())).toEqual([
    "Auto is running on this document.",
    "two-pages.pdf waits for Auto.",
    "one-word.pdf waits for Auto.",
    expect.stringMatching(/^Auto has finished.*Auto goes on with two-pages\.pdf\.$/),
    expect.stringMatching(/^Auto has finished.*Auto goes on with one-word\.pdf\.$/),
    // The last run found nothing, which the message area says.
  ]);
});

test("a waiting document is taken out from its row or from its band, and does not run; the others move up", async ({ page }) => {
  const model = await threeDocuments(page);
  await addDocuments(page, fixturePath("fixtures/letter-a.pdf"));
  await runOn(page, "auto-card.pdf", "one-word.pdf", "two-pages.pdf", "letter-a.pdf");
  await waits(page, "letter-a.pdf", "3rd");

  await takeOutOf(page, "one-word.pdf").click();
  await expect(inExplorer(page, "one-word.pdf")).toBeFocused();
  await isAt(page, "one-word.pdf", "Not started");
  await waits(page, "two-pages.pdf", "next");
  await waits(page, "letter-a.pdf", "2nd");
  await takeOutButton(page).click();
  await isAt(page, "letter-a.pdf", "Not started");
  await expect(runButton(page)).toBeEnabled();
  await expect(skipButton(page)).toBeVisible();

  await model.release();
  await isRunning(page, "two-pages.pdf");
  await model.release();
  await isAt(page, "two-pages.pdf", "In review");
  await isAt(page, "one-word.pdf", "Not started");
  expect(model.started()).toBe(2);
});

test("Stop ends the run on its document alone: the next one starts, without taking the focus", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf", "one-word.pdf");
  await waits(page, "one-word.pdf", "next");
  await show(page, "auto-card.pdf");
  await stopButton(page).click();
  await isRunning(page, "one-word.pdf");
  await isAt(page, "auto-card.pdf", "In review");
  await expect(findingRows(page)).toHaveCount(1);

  await runButton(page).click();
  await waits(page, "auto-card.pdf", "next");
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await model.release();
  await isRunning(page, "auto-card.pdf");
  await expect(stopButton(page)).not.toBeFocused();
});

test("a run whose model fails says so on its own document, and the next one starts", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold", 1: { failed: "inference-failed" } } });
  await openPdf(page, twoPagePdf, oneWordPdf);
  await chooseProfile(page, []);
  await runOn(page, "two-pages.pdf", "one-word.pdf");
  await waits(page, "one-word.pdf", "next");
  await model.release();
  await isRunning(page, "one-word.pdf");
  await model.release();
  await isAt(page, "one-word.pdf", "In review");
  await show(page, "two-pages.pdf");
  await expect(page.getByText("The model stopped at page 2 and did not read page 2.")).toBeVisible();
});

test("a waiting document that can't be read when its turn comes is named in the message area, and the next one starts", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf", "one-word.pdf", "two-pages.pdf");
  await waits(page, "two-pages.pdf", "2nd");
  await deleteStoredText(page, "one-word.pdf");
  await removeStored(page, `${await projectFolder(page, firstProject)}/one-word.pdf`);
  await model.release();
  await isRunning(page, "two-pages.pdf");
  await isAt(page, "one-word.pdf", "Not started");
  await expect(notifications(page)).toContainText("Auto did not run on one-word.pdf. The file is gone from the project's folder. Add it again with Add documents.");
});

test("another document is marked and approved while the queue works; the next run waits for the approval under way", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf", "two-pages.pdf");
  await waits(page, "two-pages.pdf", "next");
  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await expect(marks(page)).toHaveCount(1);
  await pastAuto(page);
  await approveButton(page).click();
  const dialog = approvalDialog(page);
  const agree = dialog.getByRole("button", { name: "Approve" });
  await expect(agree).not.toHaveAttribute("aria-disabled", "true");

  await model.release();
  await expect(inExplorer(page, "auto-card.pdf")).not.toHaveAccessibleName(/Auto is running$/);
  await waits(page, "two-pages.pdf", "next");
  await agree.click();
  await expect(currentStep(page)).toContainText("Approved");
  await isRunning(page, "two-pages.pdf");
});

test("a document in review that waits for a second run is still worked on, but not approved; what it holds settles as the run starts", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf");
  await model.release();
  await isAt(page, "auto-card.pdf", "In review");
  await expect(findingRows(page)).toHaveCount(2);
  await runOn(page, "one-word.pdf", "auto-card.pdf");
  await waits(page, "auto-card.pdf", "next");

  await expect(currentStep(page)).toContainText("Waiting for Auto, next");
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAttribute("title", "Waiting for Auto");
  const box = findingRows(page).filter({ hasText: "Statement" }).getByRole("checkbox").first();
  await box.uncheck();
  await expect(findingRows(page)).toHaveCount(2);

  await model.release();
  await isRunning(page, "auto-card.pdf");
  await model.release();
  await isAt(page, "auto-card.pdf", "In review");
  await expect(page.locator("li[data-row]").filter({ hasText: "Statement" }).getByRole("checkbox").first()).not.toBeChecked();
  await expect(approveButton(page)).toBeEnabled();
});

test("a waiting run looks for what was chosen when it was asked for", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf", "one-word.pdf");
  await waits(page, "one-word.pdf", "next");
  const chooser = await openProfileChooser(page);
  await expect(chooser.getByRole("button", { name: "Run once with these" })).toBeDisabled();
  await chooser.getByRole("switch", { name: "Model" }).uncheck();
  await chooser.getByRole("button", { name: "Save for this project" }).click();
  await saved(page);
  await runOn(page, "two-pages.pdf");

  await model.release();
  await isRunning(page, "one-word.pdf");
  await model.release();
  await isAt(page, "two-pages.pdf", "In review");
  expect(model.started()).toBe(2);
  await expect(section(page, "Model")).toHaveCount(0);
});

test("a run asked for with Run once with these keeps those choices while it waits, and a double-click queues the document", async ({ page }) => {
  const model = await threeDocuments(page);
  await runOn(page, "auto-card.pdf");
  await isRunning(page, "auto-card.pdf");
  await show(page, "one-word.pdf");
  const chooser = await openProfileChooser(page);
  await chooser.getByRole("switch", { name: "Model" }).uncheck();
  await chooser.getByRole("button", { name: "Run once with these" }).click();
  await waits(page, "one-word.pdf", "next");
  await show(page, "two-pages.pdf");
  await runButton(page).dblclick();
  await waits(page, "two-pages.pdf", "2nd");

  await model.release();
  // The patterns alone hold nothing, so its run ends at once.
  await isRunning(page, "two-pages.pdf");
  await isAt(page, "one-word.pdf", "In review");
  await model.release();
  await isAt(page, "two-pages.pdf", "In review");
  expect(model.started()).toBe(2);
});

test("a waiting document that is removed, or whose draft is discarded, leaves the queue; a reload empties it and starts nothing", async ({ page }) => {
  const model = await threeDocuments(page);
  await show(page, "one-word.pdf");
  await approve(page, undefined);
  await newVersion(page);
  await runOn(page, "auto-card.pdf", "one-word.pdf", "two-pages.pdf");
  await waits(page, "one-word.pdf", "next");
  await show(page, "one-word.pdf");
  await phaseBand(page).getByRole("button", { name: "Discard draft", exact: true }).click();
  await page.getByRole("dialog", { name: "Discard this draft?" }).getByRole("button", { name: "Discard draft" }).click();
  await isAt(page, "one-word.pdf", "Approved");
  await waits(page, "two-pages.pdf", "next");
  await explorer(page).getByRole("button", { name: "Remove two-pages.pdf" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(inExplorer(page, "two-pages.pdf")).toHaveCount(0);

  await addDocuments(page, twoPagePdf);
  await runOn(page, "two-pages.pdf");
  await waits(page, "two-pages.pdf", "next");
  await saved(page);
  await page.reload();
  await isAt(page, "two-pages.pdf", "Not started");
  await isAt(page, "auto-card.pdf", "In review");
  expect(model.started()).toBe(1);
});
