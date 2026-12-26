// Merging findings in a review (docs/designs/merge-findings.md): Cmd or Ctrl with a click on a
// found value or a row's value, or with Enter on a row's value, picks it; Merge joins the picked
// findings into one row over the whole stretch between them, at the place picked and wherever the
// same text runs from a place of the first to one of the last, taking in a finding between them.
// A merge is one step of the review's undo and survives a reload. Approving, or the next run, makes one
// mark value of it, and a later run does not offer a part inside the mark of its own type. The model worker is a
// fake (fakes.ts, fakeModel), which finds each value where it first appears on a page.
import { expect, type Locator, type Page } from "@playwright/test";
import { keyOf } from "../../engine/model/match";
import { applyAndDownload, fixturePath, marks, notifications, openPdf, saved, showOriginal, newVersion } from "./app";
import { announced, chooseProfile, everythingMarked, findingsPanel, openWithModel, runButton, sectionHeader, sectionRows, settle, throughSurface } from "./auto";
import { test } from "./coverage";
import type { FakeModelHit } from "./fakes";
import { judge } from "./oracle";

// merge-names.pdf (tests/oracle/README.md): "Shams Hasan Rizvi" on page 1, broken over two lines on
// page 2; "Later Shams called Priya Natarajan and Hasan Rizvi." on page 3; a card number on page 4.
const namesPdf = fixturePath("fixtures/merge-names.pdf");
const shams: FakeModelHit = { text: "Shams", identifier: "person", label: "first_name" };
const hasan: FakeModelHit = { text: "Hasan Rizvi", identifier: "person", label: "last_name" };
const priya: FakeModelHit = { text: "Priya Natarajan", identifier: "person", label: "full_name" };
const card = "4111 1111 1111 1111";

const rowOf = (page: Page, text: string): Locator => findingsPanel(page).getByRole("listitem").filter({ has: page.getByRole("link", { name: text, exact: true }) });
const linkOf = (page: Page, text: string): Locator => rowOf(page, text).getByRole("link", { name: text, exact: true });
/** The found value `text` on the page, at the `place`th of its places. */
const foundAt = (page: Page, text: string, place: number): Locator => page.locator(`[id="finding-${place}-${keyOf(text)}"]`);

/** Scrolls page 3 into view, so its text and found values are drawn. */
async function toPageThree(page: Page): Promise<void> {
  await page.locator("#page-3").scrollIntoViewIfNeeded();
  await expect(page.locator("#page-3 [data-finding]").first()).toBeVisible();
}
const mergeButton = (page: Page): Locator => findingsPanel(page).getByRole("button", { name: "Merge", exact: true });
const clearButton = (page: Page): Locator => findingsPanel(page).getByRole("button", { name: "Clear", exact: true });
const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const firstHandle = (page: Page, places: number): Locator => page.getByRole("slider", { name: `Start of the finding, place 1 of ${places}`, exact: true });

/** The model section's rows, each as its value and its number of places, in the panel's order. */
const modelRows = (page: Page): Promise<string[][]> =>
  sectionRows(page, "Model").evaluateAll((rows) => rows.map((row) => [row.getAttribute("data-text") ?? "", row.getAttribute("data-places") ?? ""]));

const asFound = [
  ["Shams", "3"],
  ["Hasan Rizvi", "3"],
  ["Priya Natarajan", "1"],
];
const merged = [
  ["Shams Hasan Rizvi", "2"],
  ["Shams", "1"],
  ["Priya Natarajan", "1"],
  ["Hasan Rizvi", "1"],
];

/** Opens merge-names.pdf with the fake model answering `hits`, and runs Auto mode to its end. */
async function reviewOf(page: Page, hits: Readonly<Record<number, readonly FakeModelHit[]>> = { 0: [shams, hasan], 1: [shams, hasan], 2: [shams, priya, hasan] }): Promise<void> {
  await openWithModel(page, { hits });
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText(/^Model · \d+$/);
}

/** Picks "Shams" and "Hasan Rizvi" where they first stand, on page 1, by Cmd or Ctrl with a click on each found value, and presses Merge. */
async function pickAndMerge(page: Page): Promise<void> {
  await foundAt(page, "Shams", 0).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await foundAt(page, "Hasan Rizvi", 0).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await mergeButton(page).click();
}

/** Merges "Shams" and "Hasan Rizvi" where they first stand, on page 1. */
async function mergeName(page: Page): Promise<void> {
  await pickAndMerge(page);
  await expect.poll(() => modelRows(page)).toEqual(merged);
}

test("Cmd or Ctrl with a click picks findings on the page and in the panel; Merge makes one row wherever the same name stands, and the parts keep their other places", async ({ page }) => {
  await reviewOf(page);
  expect(await modelRows(page)).toEqual(asFound);

  await foundAt(page, "Shams", 0).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await expect(findingsPanel(page)).toContainText("1 picked");
  await expect(rowOf(page, "Shams")).toContainText("Picked");
  await expect(foundAt(page, "Shams", 0)).toHaveAttribute("data-picked", "");
  await linkOf(page, "Hasan Rizvi").click({ modifiers: ["ControlOrMeta"] });
  await expect(findingsPanel(page)).toContainText("2 picked");
  await expect(foundAt(page, "Hasan Rizvi", 0)).toHaveAttribute("data-picked", "");
  // A pick from the panel moves nothing: no row is selected and no handle shows.
  await expect(page.getByRole("slider")).toHaveCount(0);

  await mergeButton(page).click();
  // Page 1's "Shams Hasan Rizvi", and page 2's, broken over two lines; page 3's parts stay apart.
  await expect.poll(() => modelRows(page)).toEqual(merged);
  await expect(rowOf(page, "Shams Hasan Rizvi")).toHaveAttribute("data-identifier", "person");
  await expect(rowOf(page, "Shams Hasan Rizvi").getByRole("checkbox")).toBeChecked();
  await expect(firstHandle(page, 2)).toBeFocused();
  await expect(announced(page, "Merged into Shams Hasan Rizvi")).toBeAttached();
  await expect(mergeButton(page)).toHaveCount(0);
});

test("by keyboard alone, Cmd or Ctrl with Enter picks a row, Escape clears the pick, and a screen reader hears each change", async ({ page }) => {
  await reviewOf(page);
  await linkOf(page, "Shams").focus();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(announced(page, "Shams picked, 1 picked")).toBeAttached();
  await expect(linkOf(page, "Shams")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(findingsPanel(page)).not.toContainText("picked");

  await page.keyboard.press("ControlOrMeta+Enter");
  await linkOf(page, "Hasan Rizvi").focus();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(announced(page, "Hasan Rizvi picked, 2 picked")).toBeAttached();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(announced(page, "Hasan Rizvi taken out, 1 picked")).toBeAttached();
  await page.keyboard.press("ControlOrMeta+Enter");
  await mergeButton(page).focus();
  await page.keyboard.press("Enter");

  await expect.poll(() => modelRows(page)).toEqual(merged);
  await expect(firstHandle(page, 2)).toBeFocused();
  await expect(linkOf(page, "Shams Hasan Rizvi")).toHaveAccessibleDescription("Control+Enter, or Command+Enter on a Mac, picks it to merge with other findings.");
});

test("two findings with another between them merge with all the text between, and take that finding in", async ({ page }) => {
  await reviewOf(page);
  // Page 3: "Later Shams called Priya Natarajan and Hasan Rizvi."
  await toPageThree(page);
  await foundAt(page, "Shams", 2).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await foundAt(page, "Hasan Rizvi", 2).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await mergeButton(page).click();

  await expect.poll(() => modelRows(page)).toEqual([
    ["Shams", "2"],
    ["Hasan Rizvi", "2"],
    ["Shams called Priya Natarajan and Hasan Rizvi", "1"],
  ]);
});

test("Merge says why it can't merge: one finding, two sections or two pages; a plain click clears the pick", async ({ page }) => {
  await reviewOf(page);
  await expect(sectionRows(page, "Patterns")).toHaveCount(1);
  await linkOf(page, "Shams").click({ modifiers: ["ControlOrMeta"] });
  await expect(mergeButton(page)).toBeDisabled();
  await expect(mergeButton(page)).toHaveAccessibleDescription("Pick at least two findings to merge.");
  await expect(mergeButton(page)).toHaveAttribute("title", "Pick at least two findings to merge.");

  await linkOf(page, card).click({ modifiers: ["ControlOrMeta"] });
  await expect(mergeButton(page)).toHaveAccessibleDescription("Pick findings of one section.");
  await linkOf(page, card).click({ modifiers: ["ControlOrMeta"] });
  // "Shams" is picked at its first place, on page 1; this "Hasan Rizvi" is on page 3.
  await toPageThree(page);
  await foundAt(page, "Hasan Rizvi", 2).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await expect(mergeButton(page)).toHaveAccessibleDescription("Pick findings on one page.");

  await linkOf(page, "Priya Natarajan").click();
  await expect(findingsPanel(page)).not.toContainText("picked");
  await expect(foundAt(page, "Shams", 0)).not.toHaveAttribute("data-picked");

  await linkOf(page, "Shams").click({ modifiers: ["ControlOrMeta"] });
  await clearButton(page).click();
  await expect(findingsPanel(page)).not.toContainText("picked");
  await expect(findingsPanel(page).getByRole("heading", { name: "Findings", exact: true })).toBeFocused();
});

test("findings merge while the model still reads, and the pages it reads after take the merge too", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 1: "hold" }, hits: { 0: [shams, hasan], 1: [shams, hasan], 2: [shams, priya, hasan] } });
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionRows(page, "Model")).toHaveCount(2);
  await pickAndMerge(page);
  // The parts stay rows, for their places on pages not read yet.
  await expect.poll(() => modelRows(page)).toEqual([["Shams Hasan Rizvi", "1"], ["Shams", "0"], ["Hasan Rizvi", "0"]]);

  await model.release();
  await expect(sectionHeader(page, "Model")).toHaveText(/^Model · \d+$/);
  await expect.poll(() => modelRows(page)).toEqual(merged);
});

test("Merge says why it can't merge a finding with one that lies inside it", async ({ page }) => {
  await reviewOf(page, { 0: [{ ...hasan, text: "Shams Hasan Rizvi" }, shams] });
  await linkOf(page, "Shams Hasan Rizvi").click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, "Shams").click({ modifiers: ["ControlOrMeta"] });
  await expect(mergeButton(page)).toHaveAccessibleDescription("These findings lie inside one another.");
});

test("undo takes a merge back as one step and selects its first part; redo puts it back; a reload keeps it", async ({ page }) => {
  await reviewOf(page);
  await mergeName(page);
  await expect(undoButton(page)).toHaveAttribute("title", "Undo: merge of Shams Hasan Rizvi");

  await undoButton(page).click();
  await expect.poll(() => modelRows(page)).toEqual(asFound);
  await expect(announced(page, "Undone: merge of Shams Hasan Rizvi")).toBeAttached();
  await expect(linkOf(page, "Shams")).toHaveAttribute("aria-current", "true");
  await expect(rowOf(page, "Shams")).toContainText("1 of 3");
  await redoButton(page).click();
  await expect.poll(() => modelRows(page)).toEqual(merged);
  await expect(linkOf(page, "Shams Hasan Rizvi")).toHaveAttribute("aria-current", "true");

  await saved(page);
  await page.reload();
  await expect.poll(() => modelRows(page)).toEqual(merged);
  await expect(rowOf(page, "Shams Hasan Rizvi").getByRole("checkbox")).toBeChecked();
});

test("approving makes one mark value of the merged name at both its places, removed from the file; a later run offers neither part", async ({ page }) => {
  await reviewOf(page);
  await mergeName(page);
  await rowOf(page, "Shams").getByRole("checkbox").uncheck();
  await rowOf(page, "Hasan Rizvi").getByRole("checkbox").uncheck();
  const output = await applyAndDownload(page);
  await expect(marks(page).filter({ hasText: "Shams Hasan Rizvi" })).toHaveText([/^Shams Hasan Rizvi.*2 places/]);
  await judge(namesPdf, output, [
    { check: "absent", values: ["Shams Hasan Rizvi", "by Shams", "Hasan Rizvi in", "Priya Natarajan", card] },
    { check: "kept", values: ["of 14 Park Road", "The lease was signed by", "in front of the agent.", "Later Shams called"] },
    { check: "metadata" },
  ]);

  await showOriginal(page);
  // A file is had by approving, so the later run is in a draft of version 2.
  await newVersion(page);
  await runButton(page).click();
  // The parts' places on page 3 were left visible.
  await expect(notifications(page)).toContainText(everythingMarked);
  await expect(findingsPanel(page)).toHaveCount(0);
});

test("a part inside a mark of another type is listed with its value's other places, and a later run does not offer it", async ({ page }) => {
  await reviewOf(page);
  await mergeName(page);
  const row = rowOf(page, "Shams Hasan Rizvi");
  await row.hover();
  await row.getByRole("button", { name: "Change the type of Shams Hasan Rizvi" }).click();
  await page.getByRole("combobox", { name: "Type for Shams Hasan Rizvi" }).fill("Redacted");
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("data-identifier", "other");
  await settle(page);

  // Each part stands inside the merged name on pages 1 and 2, and alone on page 3.
  await expect(marks(page).filter({ hasText: /^Shams(?! Hasan)/ })).toContainText("3 places");
  await expect(notifications(page)).toContainText(everythingMarked);
  await expect(findingsPanel(page)).toHaveCount(0);
});
