// Undo and redo inside a findings review (docs/designs/review-undo.md): each change of a row is one
// step, from the panel or the page; Tick all is one step over both sections; an edge moved letter
// by letter from the keyboard is one step. The top bar's buttons and the keys act on the review's
// steps while it is open, say what they take back, and a screen reader hears each; the row a step
// changed is selected and brought into view. At the bottom of the review's steps undo does nothing,
// and the marks from before the run wait for its end. Accept and Close end the review's steps, and
// undoing an Accept asks as before. A reload keeps the review and loses its steps.
import { expect, type Locator, type Page } from "@playwright/test";
import { fixturePath, marks, markText, openApp, openPdf, saved, type PointBox } from "./app";
import { keyOf } from "../../engine/model/match";
import {
  accept,
  announced,
  checked,
  chooseProfile,
  findingRows,
  findingsPanel,
  labelled,
  marksStored,
  openWithModel,
  preparedHits,
  recordAnnouncements,
  runButton,
  sectionHeader,
  sectionRows,
  statement,
  type Prepared,
} from "./auto";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const edgesPdf = fixturePath("fixtures/auto-edges.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-card.pdf: its card number, whose first eight digits run from x 145.4 to 202.1 (auto-review.spec.ts).
const card = "4111 1111 1111 1111";
const cardStart: PointBox = [145.4, 109.1, 202.1, 125.6];
// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times, and "4471-2290-5531" and "4471 2290 5531", one value.
const account = "7788 2211";
const member = "4471-2290-5531";

// The lock's sentence while a review is open (model-lock.spec.ts).
const withReview = "This document has findings waiting. Accept or close them to mark by hand, undo, approve or run Auto again.";

const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByRole("link", { name: text, exact: true }) });
const tickOf = (page: Page, text: string): Locator => rowOf(page, text).getByRole("checkbox");
const linkOf = (page: Page, text: string): Locator => rowOf(page, text).getByRole("link", { name: text, exact: true });
const tickAll = (page: Page): Locator => findingsPanel(page).getByRole("checkbox", { name: "All findings", exact: true });

/** The edge handle `edge` at the `place`th of the selected finding's `of` places. */
const handle = (page: Page, edge: "Start" | "End", place: number, of: number): Locator =>
  page.getByRole("slider", { name: `${edge} of the finding, place ${place} of ${of}`, exact: true });

/** Undo and Redo say what they act on: their hover text, and their description. */
async function saysStep(button: Locator, label: "Undo" | "Redo", step: string): Promise<void> {
  await expect(button).toBeEnabled();
  await expect(button).toHaveAttribute("title", `${label}: ${step}`);
  await expect(button).toHaveAccessibleDescription(step);
}

/** Opens auto-edges.pdf with the detection worker answering with `prepared`, and runs Auto mode. */
async function edgesReview(page: Page, prepared: readonly Prepared[], rows: number): Promise<void> {
  await fakeDetection(page, preparedHits, prepared);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

const accountAndMember: readonly Prepared[] = [
  [account, "us-bank-account", labelled],
  [member, "payment-card", checked],
];

test("an untick is one step: the keys and the buttons undo and redo it, each says what it takes back, and a screen reader hears it", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  await expect(undoButton(page)).toBeDisabled();

  await tickOf(page, account).uncheck();
  await saysStep(undoButton(page), "Undo", `untick ${account}`);
  await expect(redoButton(page)).toBeDisabled();

  // Focus stays on the row's tick, which keeps the app's undo.
  await expect(tickOf(page, account)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(tickOf(page, account)).toBeChecked();
  await expect(announced(page, `Undone: untick ${account}`)).toHaveCount(1);
  await saysStep(redoButton(page), "Redo", `untick ${account}`);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(withReview);

  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(tickOf(page, account)).not.toBeChecked();
  await expect(announced(page, `Redone: untick ${account}`)).toHaveCount(1);
  await undoButton(page).click();
  await expect(tickOf(page, account)).toBeChecked();
  await page.keyboard.press("ControlOrMeta+y");
  await expect(tickOf(page, account)).not.toBeChecked();
  await expect(redoButton(page)).toBeDisabled();

  // A new change clears redo.
  await undoButton(page).click();
  await tickOf(page, member).uncheck();
  await expect(redoButton(page)).toBeDisabled();
  await saysStep(undoButton(page), "Undo", `untick ${member}`);
});

test("the cross on the page and its tick are steps too; the undone row is selected at its first place", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  await page.locator(`#finding-0-${keyOf(account)}`).hover();
  await page.getByRole("button", { name: `Untick ${account}`, exact: true }).first().click();
  await expect(tickOf(page, account)).not.toBeChecked();
  await page.getByRole("button", { name: `Tick ${account}`, exact: true }).first().click();
  await expect(tickOf(page, account)).toBeChecked();
  await linkOf(page, member).click();
  await expect(linkOf(page, member)).toHaveAttribute("aria-current", "true");

  await undoButton(page).click();
  await expect(tickOf(page, account)).not.toBeChecked();
  await expect(linkOf(page, account)).toHaveAttribute("aria-current", "true");
  await expect(rowOf(page, account)).toContainText("Place 1 of 3");
  await expect(undoButton(page)).toBeFocused();
  await undoButton(page).click();
  await expect(tickOf(page, account)).toBeChecked();
  await expect(undoButton(page)).toBeDisabled();
});

test("a type change is one step: undo puts the row back in its group, opening the group if it was folded, and selects it", async ({ page }) => {
  await edgesReview(page, [[account, "us-bank-account", labelled], [account, "phone", { kind: "format", level: "format" }], [member, "us-bank-account", checked]], 2);
  const bankGroup = (rows: number) => findingsPanel(page).getByRole("button", { name: `Bank account number (US) · ${rows}`, exact: true });
  // The type it has already is no step.
  await rowOf(page, account).getByRole("combobox").selectOption({ label: "Another type…" });
  await page.getByRole("combobox", { name: `Type for ${account}` }).fill("Bank account number (US)");
  await page.keyboard.press("Enter");
  await expect(rowOf(page, account)).toHaveAttribute("data-identifier", "us-bank-account");
  await expect(undoButton(page)).toBeDisabled();
  await rowOf(page, account).getByRole("combobox").selectOption({ label: "Phone" });
  await expect(rowOf(page, account)).toHaveAttribute("data-identifier", "phone");
  await saysStep(undoButton(page), "Undo", `type of ${account}`);

  // Fold the group the row goes back to: the undo opens it again.
  await bankGroup(1).click();
  await expect(bankGroup(1)).toHaveAttribute("aria-expanded", "false");
  await expect(rowOf(page, member)).toHaveCount(0);
  await undoButton(page).click();
  await expect(bankGroup(2)).toHaveAttribute("aria-expanded", "true");
  await expect(rowOf(page, account)).toHaveAttribute("data-identifier", "us-bank-account");
  await expect(linkOf(page, account)).toHaveAttribute("aria-current", "true");
  await expect(rowOf(page, account)).toBeInViewport();

  await redoButton(page).click();
  await expect(rowOf(page, account)).toHaveAttribute("data-identifier", "phone");
});

test("an edge moved letter by letter from the keyboard is one step; a drag, or another edge, is a step of its own; the same words said twice are heard twice", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  const said = await recordAnnouncements(page);
  await linkOf(page, member).click();
  const end = handle(page, "End", 1, 1);
  await end.focus();
  for (let press = 0; press < 4; press++) await page.keyboard.press("ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuetext", "4471-2290");
  const start = handle(page, "Start", 1, 1);
  await start.focus();
  await page.keyboard.press("ArrowRight");
  await expect(start).toHaveAttribute("aria-valuetext", "471-2290");
  await saysStep(undoButton(page), "Undo", `edges of ${member}`);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(handle(page, "Start", 1, 1)).toHaveAttribute("aria-valuetext", "4471-2290");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(handle(page, "Start", 1, 1)).toHaveAttribute("aria-valuetext", member);
  await expect(undoButton(page)).toBeDisabled();
  const undone = (await said()).filter((text) => text.startsWith("Undone"));
  expect(undone.map((text) => text.trim())).toEqual([`Undone: edges of ${member}`, `Undone: edges of ${member}`]);

  // After an undo, the next press is a step of its own.
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await handle(page, "End", 1, 1).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(handle(page, "Start", 1, 1)).toHaveAttribute("aria-valuetext", "4471-2290");

  // A drag of the end handle back over "5531" is a step.
  const endBox = await handle(page, "End", 1, 1).boundingBox();
  if (endBox === null) throw new Error("no end handle");
  await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(endBox.x + endBox.width / 2 + 60, endBox.y + endBox.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(handle(page, "Start", 1, 1)).not.toHaveAttribute("aria-valuetext", "4471-2290");
  await undoButton(page).click();
  await expect(handle(page, "Start", 1, 1)).toHaveAttribute("aria-valuetext", "4471-2290");
});

test("at the bottom of the review's steps undo does nothing: the hand mark from before the run waits for Close, and Close ends the review's steps", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await markText(page, 1, cardStart, "Redacted");
  await expect(marks(page)).toHaveCount(1);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);

  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(withReview);
  await tickOf(page, card).uncheck();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(tickOf(page, card)).toBeChecked();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(undoButton(page)).toBeDisabled();
  await saved(page);
  expect(await marksStored(page)).toBe(1);

  await findingsPanel(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(redoButton(page)).toBeDisabled();
  await undoButton(page).click();
  await expect(marks(page)).toHaveCount(0);
});

test("Accept ends the review's steps; the undo after it is the Accept's, which asks first", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  await tickOf(page, member).uncheck();
  await undoButton(page).click();
  await tickOf(page, member).uncheck();
  await accept(page, 1);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(redoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("title", /:/);

  await undoButton(page).click();
  const asking = page.getByRole("dialog", { name: "Undo Auto's marks?" });
  await expect(asking.locator("p")).toHaveText(["3 marks for 1 value."]);
  await asking.getByRole("button", { name: "Remove marks" }).click();
  await expect(marks(page)).toHaveCount(0);
});

test("while the Accept dialog asks, the undo keys change nothing behind it", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  await tickOf(page, member).uncheck();
  await findingsPanel(page).getByRole("button", { name: "Accept", exact: true }).click();
  const asking = page.getByRole("dialog", { name: "Accept 1 finding?" });
  await expect(asking).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await asking.getByRole("button", { name: "Cancel" }).click();
  await expect(tickOf(page, member)).not.toBeChecked();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(tickOf(page, member)).toBeChecked();
});

test("a reload keeps the review as the last undo left it, and loses its steps", async ({ page }) => {
  await edgesReview(page, accountAndMember, 2);
  await tickOf(page, account).uncheck();
  await tickOf(page, member).uncheck();
  await undoButton(page).click();
  await expect(tickOf(page, member)).toBeChecked();
  await saved(page);

  await page.reload();
  await expect(findingRows(page)).toHaveCount(2);
  await expect(tickOf(page, account)).not.toBeChecked();
  await expect(tickOf(page, member)).toBeChecked();
  await expect(undoButton(page)).toBeDisabled();
  await expect(redoButton(page)).toBeDisabled();
});

// auto-pages.pdf's "page 3", which the fake model finds on page 3, while the pattern stage finds a card on pages 1, 5 and 12.
const pageThree = { text: "page 3", identifier: "person", label: "last_name" } as const;

test("while the model reads, its rows and the pattern rows are undone; Untick all is one step over both sections", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement], 2: [pageThree] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");

  const modelTick = sectionRows(page, "Model").filter({ hasText: "page 3" }).getByRole("checkbox");
  await modelTick.uncheck();
  await saysStep(undoButton(page), "Undo", "untick page 3");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(modelTick).toBeChecked();

  await tickAll(page).uncheck();
  await expect(findingsPanel(page).getByRole("checkbox", { checked: true })).toHaveCount(0);
  await saysStep(undoButton(page), "Undo", "untick all");
  await model.release();
  await expect(sectionHeader(page, "Model")).toHaveText(/^Model · \d+$/);
  await expect(sectionRows(page, "Patterns").getByRole("checkbox", { checked: true })).toHaveCount(0);

  await undoButton(page).click();
  await expect(sectionRows(page, "Patterns").getByRole("checkbox", { checked: false })).toHaveCount(0);
  await expect(sectionRows(page, "Model").getByRole("checkbox", { checked: false })).toHaveCount(0);
  await expect(announced(page, "Undone: untick all")).toHaveCount(1);
  await redoButton(page).click();
  await expect(findingRows(page).getByRole("checkbox", { checked: true })).toHaveCount(0);
});
