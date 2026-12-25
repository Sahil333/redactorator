import { expect, type Locator, type Page } from "@playwright/test";
import { announced } from "./auto";
import { test } from "./coverage";
import {
  addDocuments,
  aJaneRoe,
  applyAndDownload,
  approvalLands,
  approve,
  approveButton,
  bStatement,
  dear,
  drawBox,
  eyeButton,
  firstProject,
  fixturePath,
  inExplorer,
  janeRoe,
  letterA,
  letterB,
  markText,
  marks,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  pickType,
  projectFile,
  saved,
  show,
  showOriginal,
  toScreen,
  twoPagePdf,
  workingCopyName,
  asks,
  proposalGate,
  tjStringsPdf,
  newVersion,
} from "./app";
import { delayApplied, holdApprovalSearch, holdPreparation, holdRead } from "./fakes";

const undoButton = (page: Page) => page.getByRole("button", { name: "Undo" });
const redoButton = (page: Page) => page.getByRole("button", { name: "Redo" });

/** Undo or Redo names the step it acts on: its hover text, and its description. */
async function saysStep(button: Locator, label: "Undo" | "Redo", step: string): Promise<void> {
  await expect(button).toHaveAttribute("title", `${label}: ${step}`);
  await expect(button).toHaveAccessibleDescription(step);
}

/** Presses Undo, which names `step`, and hears that it is undone. */
async function undoes(page: Page, step: string): Promise<void> {
  await saysStep(undoButton(page), "Undo", step);
  await undoButton(page).click();
  await expect(announced(page, `Undone: ${step}`)).toHaveCount(1);
}

/** Presses Redo, which names `step`, and hears that it is redone. */
async function redoes(page: Page, step: string): Promise<void> {
  await saysStep(redoButton(page), "Redo", step);
  await redoButton(page).click();
  await expect(announced(page, `Redone: ${step}`)).toHaveCount(1);
}

/** The type on the tag of a mark on page `pageNumber`, which shows while the mark is selected. */
const tag = (page: Page, pageNumber: number, type: string): Locator => page.locator(`#page-${pageNumber} [id^='mark-']`).getByText(type, { exact: true });

test("Undo and Redo name each step on marks, and say it to a screen reader once it is done", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");
  await page.getByRole("button", { name: "Change type of Jane Roe on page 1" }).click();
  await pickType(page, "Company");
  await page.getByRole("button", { name: "Remove mark Dear on page 1" }).click();
  await drawBox(page, 1, [300, 300, 360, 340], "Redacted");
  await page.getByRole("button", { name: "Change type of Box on page 1" }).click();
  await pickType(page, "Photo");
  await page.getByRole("button", { name: "Remove mark Box on page 1" }).click();

  const steps = ["mark Jane Roe", "mark Dear", "type of Jane Roe", "remove Dear", "mark a box", "type of a box", "remove a box"];
  for (const step of steps.toReversed()) await undoes(page, step);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAttribute("title", "Undo");
  await expect(marks(page)).toHaveCount(0);
  for (const step of steps) await redoes(page, step);
  await expect(redoButton(page)).toBeDisabled();
  await expect(marks(page)).toHaveText([/Jane Roe/]);
});

test("the undo of Mark all names how many places it marked, and an answer at the gate names its value", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+f");
  const bar = page.getByRole("search", { name: "Find in this document" });
  await bar.getByRole("searchbox", { name: "Find" }).fill("roe");
  await bar.getByRole("button", { name: /^Mark 2 / }).click();
  await undoes(page, "mark 2 places");
  await expect(marks(page)).toHaveCount(0);
  await redoes(page, "mark 2 places");

  await approve(page, asks());
  await show(page, "letter-b.pdf");
  await proposalGate(page).getByRole("button", { name: "Hide Roe" }).click();
  await undoes(page, "hide Roe");
  // In a document in review, Keep visible is a step too.
  await markText(page, 1, bStatement, "Redacted");
  await proposalGate(page).getByRole("button", { name: "Keep Roe visible" }).click();
  await undoes(page, "keep Roe visible");
  await expect(proposalGate(page)).toContainText("Roe");
});

test("a mark whose value is in other places too is named alone, and its removal undone selects its first place", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA);
  // The third line's "Roe", which spreads to the one in the first line's "Jane Roe".
  await markText(page, 1, [72, 119.1, 94, 135.6], "Person");
  await expect(marks(page)).toContainText("2 places");
  await saysStep(undoButton(page), "Undo", "mark Roe");

  await page.getByRole("button", { name: /^Remove mark Roe/ }).click();
  await undoes(page, "remove Roe");
  await expect(marks(page)).toContainText("Place 1 of 2");
});

test("undo and redo bring the step's place into view, and select the mark there if one is left", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await drawBox(page, 12, [100, 300, 200, 360], "Photo");
  const mark = page.locator("#mark-1");
  const toTop = async () => {
    await page.locator("#page-1").scrollIntoViewIfNeeded();
    await expect(page.locator("#page-12")).not.toBeInViewport();
  };

  await toTop();
  await undoButton(page).click();
  await expect(mark).toHaveCount(0);
  await expect(page.locator("#page-12")).toBeInViewport();

  await toTop();
  await redoButton(page).click();
  await expect(mark).toBeInViewport();
  // Selected, it keeps its tag with nothing pointing at it.
  await page.mouse.move(0, 0);
  await expect(tag(page, 12, "Photo")).toBeVisible();

  // Undone, it takes the selection with it: a mark made next, which gets its id, is not selected.
  await undoButton(page).click();
  await drawBox(page, 2, [100, 300, 200, 360], "Photo");
  await expect(tag(page, 2, "Photo")).toBeVisible();
  await page.mouse.move(...(await toScreen(page, 2, 400, 500)));
  await expect(tag(page, 2, "Photo")).toHaveCount(0);
});

test("a new change after an undo clears redo", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await undoButton(page).click();
  await expect(redoButton(page)).toBeEnabled();

  await markText(page, 1, dear, "Redacted");

  await expect(redoButton(page)).toBeDisabled();
  await expect(marks(page)).toHaveText([/Dear/]);
});

test("undo and redo after a download keep the document in review", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");
  await undoButton(page).click();
  await applyAndDownload(page);
  await showOriginal(page);

  await redoButton(page).click();
  await expect(inExplorer(page, "one-word.pdf")).toContainText("In review");

  await applyAndDownload(page);
  await showOriginal(page);
  await undoButton(page).click();
  await expect(inExplorer(page, "one-word.pdf")).toContainText("In review");
});

test("undoing Keep visible brings the proposal back, and marking the value again stops keeping it visible", async ({ page }) => {
  const keep = proposalGate(page).getByRole("button", { name: "Keep Jane Roe visible" });
  const storedProject = () => projectFile(page, firstProject);
  const shown = ["documents", "1", "shown"];
  await openApp(page);
  await openPdf(page, oneWordPdf, tjStringsPdf);
  await markText(page, 1, janeRoe, "Person");
  await approve(page, asks());
  await show(page, "tj-strings.pdf");
  // In review, so the answer is a step of undo.
  await markText(page, 1, dear, "Redacted");

  await keep.click();
  await expect(proposalGate(page)).toHaveCount(0);
  await undoButton(page).click();
  await expect(keep).toBeVisible();
  await saved(page);
  expect(await storedProject()).toHaveProperty(shown, []);

  await keep.click();
  await saved(page);
  expect(await storedProject()).toHaveProperty([...shown, "length"], 1);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  expect(await storedProject()).toHaveProperty(shown, []);
});

test("approval ends undo only in its own document, and changes no other", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB, twoPagePdf);
  await show(page, "letter-b.pdf");
  await markText(page, 1, bStatement, "Redacted");
  await show(page, "two-pages.pdf");
  await drawBox(page, 1, [72, 300, 200, 340], "Redacted");
  await show(page, "letter-a.pdf");
  await markText(page, 1, aJaneRoe, "Person");

  await approve(page, asks());

  // An approved document shows no undo; its draft of the next version has none to take.
  await expect(undoButton(page)).toHaveCount(0);
  await newVersion(page);
  await expect(undoButton(page)).toBeDisabled();
  await show(page, "letter-b.pdf");
  await expect(undoButton(page)).toBeEnabled();
  await show(page, "two-pages.pdf");
  await expect(undoButton(page)).toBeEnabled();
});

test("undo works on a document's marks before its pages have opened", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aJaneRoe, "Person");
  await show(page, "letter-b.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // What opening reads is the document's working copy.
  const release = await holdRead(page, await workingCopyName(page, firstProject, "letter-a.pdf"), 1);

  await show(page, "letter-a.pdf");
  await expect(undoButton(page)).toBeEnabled();
  await undoButton(page).click();
  await release();

  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(marks(page)).toHaveCount(0);
});

test("undo waits while an apply runs", async ({ page }) => {
  await delayApplied(page, 2000);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await expect(undoButton(page)).toBeEnabled();

  await eyeButton(page).click();

  await expect(notifications(page)).toContainText("Making and checking the cleaned file…");
  await expect(undoButton(page)).toBeDisabled();
  await expect(page.getByText("Checked:")).toBeVisible();
});

test("undo waits while an approval is worked out", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await expect(undoButton(page)).toBeEnabled();

  await approveButton(page).click();

  await expect(approveButton(page)).toBeDisabled();
  await expect(undoButton(page)).toBeDisabled();
  await release();
  await approvalLands(page, undefined);
});

test("undo waits while documents are being added", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  // Held from here on: the next file's preparation, which keeps the add under way.
  const release = await holdPreparation(page);
  await page.reload();
  await markText(page, 1, janeRoe, "Person");
  await expect(undoButton(page)).toBeEnabled();

  await addDocuments(page, letterB);

  await expect(undoButton(page)).toBeDisabled();
  await release();
  await expect(inExplorer(page, "letter-b.pdf")).toBeVisible();
  await show(page, "one-word.pdf");
  await expect(undoButton(page)).toBeEnabled();
});
