// Search and mark (owner's feedback of 2026-12-19; docs/designs/search-and-mark.md): a find bar over
// the pages, opened by Ctrl or Cmd+F or the Find button beside the zoom controls, finds text in the
// open document by the spread's rules, steps through the matches, and marks them all as one step of
// undo.
import { expect, type Locator, type Page } from "@playwright/test";
import { fixturePath, inExplorer, letterB, marks, oneWordPdf, openApp, openPdf, show, showCleaned } from "./app";
import { announced, checked, chooseProfile, findingRows, preparedHits, runButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, fakeOcrEngine, holdPageTexts } from "./fakes";
import { wordsOf } from "./leakVectors";

const bar = (page: Page): Locator => page.getByRole("search", { name: "Find in this document" });
const field = (page: Page): Locator => bar(page).getByRole("searchbox", { name: "Find" });
const findButton = (page: Page): Locator => page.getByRole("button", { name: "Find", exact: true });
const outlines = (page: Page): Locator => page.locator("[data-search-match]");
const current = (page: Page): Locator => page.locator('[data-search-match="current"]');
const markAll = (page: Page): Locator => bar(page).getByRole("button", { name: /^Mark / });

/** Opens the bar with Ctrl+F, or Cmd+F on a Mac, and types `text` into it. */
async function find(page: Page, text: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+f");
  await expect(field(page)).toBeFocused();
  await field(page).fill(text);
}

/** Picks `type` in the bar's type picker. */
async function chooseType(page: Page, type: string): Promise<void> {
  await bar(page).getByRole("button", { name: /^Type for the marks/ }).click();
  const picker = page.getByRole("combobox", { name: "Type for the marks" });
  await picker.fill(type);
  await picker.press("Enter");
  await expect(picker).toHaveCount(0);
}

// letter-b.pdf (tests/oracle/README.md): "Statement by JANE  ROE", "1234-5678" and "1234.5678",
// "Monroe Street", "Jane" ending one line and "Roe" starting the next, and "91234 5678".
test("Ctrl+F finds a value by the spread's rules, steps through the matches by Enter and Shift+Enter, and Escape closes", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  await find(page, "jane roe");
  // Both spellings, across the line end too; not "Monroe".
  await expect(bar(page)).toContainText("2 matches");
  await expect(outlines(page)).not.toHaveCount(0);
  await expect(announced(page, "2 matches")).toHaveCount(1);

  await field(page).press("Enter");
  await expect(bar(page)).toContainText("1 of 2");
  await expect(announced(page, "Match 1 of 2, page 1")).toHaveCount(1);
  await expect(current(page)).not.toHaveCount(0);
  await field(page).press("Enter");
  await expect(bar(page)).toContainText("2 of 2");
  await field(page).press("Shift+Enter");
  await field(page).press("Shift+Enter");
  await expect(bar(page)).toContainText("2 of 2");
  await expect(field(page)).toBeFocused();
  // Ctrl+F again, with focus elsewhere, puts focus back in the field with its text selected.
  await page.keyboard.press("Tab");
  await expect(field(page)).not.toBeFocused();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(field(page)).toBeFocused();
  expect(await field(page).evaluate((input) => input instanceof HTMLInputElement && input.selectionStart === 0 && input.selectionEnd === input.value.length)).toBe(true);

  // Numbers match with their dashes and dots ignored, inside longer numbers too: "91234 5678".
  await field(page).fill("1234 5678");
  await expect(bar(page)).toContainText("3 matches");
  // A search needs 3 characters other than white space, and a letter or a digit among them.
  await field(page).fill("r o");
  await expect(bar(page)).toContainText("Type at least 3 characters.");
  await expect(outlines(page)).toHaveCount(0);
  await field(page).fill("---");
  await expect(bar(page)).toContainText("Type a letter or a digit.");

  await field(page).press("Escape");
  await expect(bar(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(0);
  // Reopened, it holds the last search, selected.
  await findButton(page).click();
  await expect(findButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(field(page)).toHaveValue("---");
  await findButton(page).click();
  await expect(bar(page)).toHaveCount(0);
});

test("part of a word is found and marked by its own letters; a match inside a marked value counts as marked, and gets a mark of its own as the new mark spreads", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await find(page, "jane roe");
  await chooseType(page, "Person");
  await markAll(page).click();
  await expect(marks(page)).toContainText("Person · 2 places");

  // "ROE" and "Roe" sit inside the marked "JANE  ROE" and "Jane Roe"; "roe" in "Monroe" does not.
  await field(page).fill("roe");
  await expect(bar(page)).toContainText("3 matches · 2 marked");
  await expect(outlines(page)).toHaveCount(1);
  await expect(markAll(page)).toHaveText("Mark 1");
  await markAll(page).click();
  await expect(bar(page)).toContainText("3 matches · 3 marked");
  await expect(marks(page)).toHaveCount(2);
  // The two inside the longer marked name are that row's, so "roe" lists the one in "Monroe" alone.
  await expect(marks(page).filter({ hasText: "roe" }).filter({ hasNotText: "Jane" })).toContainText("Person · 1 place");
});

test("Mark all marks every match not yet marked as the type chosen, one row in the marks panel, and one Undo takes them all back", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await find(page, "jane roe");
  await expect(markAll(page)).toHaveText("Mark 2");
  await chooseType(page, "Person");
  await markAll(page).click();

  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page)).toContainText("Person · 2 places");
  await expect(bar(page)).toContainText("2 matches · 2 marked");
  await expect(markAll(page)).toBeDisabled();
  await expect(announced(page, "Marked 2 places as Person.")).toHaveCount(1);
  // A marked match keeps its red mark alone.
  await expect(outlines(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(bar(page)).toContainText("2 matches");
  await expect(bar(page)).not.toContainText("marked");
  await page.getByRole("button", { name: "Redo" }).click();
  // Back, and selected at its first place.
  await expect(marks(page)).toContainText("Place 1 of 2");
});

test("the bar closes when another document comes to the front, and opens there with the last search", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB, oneWordPdf);
  await show(page, "letter-b.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await find(page, "jane roe");
  await expect(bar(page)).toContainText("2 matches");
  await show(page, "one-word.pdf");
  await expect(bar(page)).toHaveCount(0);
  await expect(outlines(page)).toHaveCount(0);
  // The toggle shows with the document's pages.
  await expect(findButton(page)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ControlOrMeta+f");
  await expect(field(page)).toHaveValue("jane roe");
  await expect(bar(page)).toContainText("1 match");
});

test("everything by keyboard: the bar's type and Mark all are reached by Tab", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await find(page, "Jane Roe,");
  await expect(bar(page)).toContainText("1 match");
  // From the field: Previous, Next, the type, Mark.
  for (let step = 0; step < 3; step++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const picker = page.getByRole("combobox", { name: "Type for the marks" });
  await picker.fill("Person");
  await picker.press("Enter");
  await expect(bar(page).getByRole("button", { name: "Type for the marks: Person" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(markAll(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(marks(page)).toContainText("Jane Roe");
  await expect(marks(page)).toContainText("Person · 1 place");
});

test("during a findings review, search finds and steps through every page, and Mark all marks what it found, which leaves the findings", async ({ page }) => {
  // auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages.
  await fakeDetection(page, preparedHits, [["Statement", "company", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);

  await find(page, "statement");
  await expect(bar(page)).toContainText("12 matches");
  await field(page).press("Shift+Enter");
  await expect(bar(page)).toContainText("12 of 12");
  await expect(page.locator('#page-12 [data-search-match="current"]')).toBeInViewport();
  await chooseType(page, "Person");
  await markAll(page).click();
  await expect(bar(page)).toContainText("12 marked");
  // With no finding left, the findings panel goes away, and the tabs with it.
  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Findings and marks" })).toHaveCount(0);
});

test("while pages' text is still being read, the count says so far and Mark all waits for every page", async ({ page }) => {
  // auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages.
  const release = await holdPageTexts(page, 2);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await find(page, "statement");
  await expect(bar(page)).toContainText(/\d+ matches? so far/);
  await expect(markAll(page)).toBeDisabled();
  await expect(markAll(page)).toHaveAttribute("title", "Wait until every page is read.");
  await release();
  await expect(bar(page)).toContainText("12 matches");
  await expect(bar(page)).not.toContainText("so far");
  await expect(markAll(page)).toBeEnabled();
  await expect(markAll(page)).toHaveText("Mark 12");
});

test("on the cleaned pages Mark all says marks are changed on the original pages", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterB);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await showCleaned(page);
  await find(page, "jane roe");
  await expect(bar(page)).toContainText("2 matches");
  await expect(markAll(page)).toBeDisabled();
  await expect(markAll(page)).toHaveAttribute("title", "Values can be changed on the original pages.");
});

const scanPdf = fixturePath("fixtures/ocr-scan.pdf");

test("a scan read by OCR is searched in its words, and its matches are marked", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: wordsOf("fixtures/ocr-scan.pdf") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText(/Not started|In review/, { timeout: 15000 });
  await show(page, "ocr-scan.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  await find(page, "marisol quintero-hale");
  await expect(bar(page)).toContainText("1 match");
  await expect(bar(page)).not.toContainText("no text");
  await field(page).press("Enter");
  await expect(page.locator('#page-1 [data-search-match="current"]')).not.toHaveCount(0);
  await chooseType(page, "Person");
  await markAll(page).click();
  await expect(marks(page)).toContainText("Marisol Quintero-Hale");
  await expect(marks(page)).toContainText("Person · 1 place");
});

test("a scan added with OCR off has no text: the bar says so", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: wordsOf("fixtures/ocr-scan.pdf"), asked: false });
  await openApp(page);
  await openPdf(page, scanPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible({ timeout: 15000 });
  await find(page, "marisol");
  await expect(bar(page)).toContainText("No matches");
  await expect(bar(page)).toContainText("3 pages have no text to search.");
});
