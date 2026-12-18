// A click on a mark or a found value on its page highlights its row in the panel and brings the row
// into view; the cross over it removes the mark's value, or unticks the found value, at every place,
// as its row does; by keyboard, Tab reaches each cross, which highlights its row too (owner's feedback
// of 2026-12-19, items 5 and 7; docs/designs/panels-and-page.md, sections 5 and 7).
import { expect, type Locator, type Page } from "@playwright/test";
import { dear, fixturePath, janeRoe, markText, oneWordPdf, openApp, openPdf, selectText, tabTo, toScreen, type PointBox } from "./app";
import { accept, checked, chooseProfile, findingRows, findingsPanel, preparedHits, runButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";

const marksPanel = (page: Page) => page.getByRole("complementary", { name: "Marks" });
const row = (page: Page, text: string) => marksPanel(page).getByRole("listitem").filter({ hasText: text });
const NOTHING = "rgba(0, 0, 0, 0)";
const background = (element: Locator) => element.evaluate((each) => getComputedStyle(each).backgroundColor);
const centre = ([x0, y0, x1, y1]: PointBox): [number, number] => [(x0 + x1) / 2, (y0 + y1) / 2];

async function twoMarks(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");
  // Away from the page, so no mark is under the pointer.
  await page.mouse.move(0, 0);
}

test("a click on a mark on the page highlights its row until a click elsewhere; a drag from the mark still selects text", async ({ page }) => {
  await twoMarks(page);
  await expect.poll(() => background(row(page, "Jane Roe"))).toBe(NOTHING);

  await page.mouse.click(...(await toScreen(page, 1, ...centre(janeRoe))));
  await page.mouse.move(0, 0);
  await expect.poll(() => background(row(page, "Jane Roe"))).not.toBe(NOTHING);
  await expect.poll(() => background(row(page, "Dear"))).toBe(NOTHING);

  await page.mouse.click(...(await toScreen(page, 1, 400, 500)));
  await page.mouse.move(0, 0);
  await expect.poll(() => background(row(page, "Jane Roe"))).toBe(NOTHING);

  await selectText(page, 1, janeRoe);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toBeFocused();
});

test("a click on a mark brings its row into view in a long marks panel", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await statementsAndCards(page);
  await accept(page, 4);
  const cardRow = row(page, lastCard);
  // Pointing at the row draws its mark stronger, with its type on a tag: that is the card's mark on page 12.
  await cardRow.hover();
  const id = await page.locator("#page-12 [id^='mark-']", { has: page.getByText("Payment card") }).getAttribute("id");
  await page.mouse.move(0, 0);
  await marksPanel(page).getByRole("listitem").first().scrollIntoViewIfNeeded();
  await expect(cardRow).not.toBeInViewport();

  const mark = page.locator(`#${id}`);
  await mark.scrollIntoViewIfNeeded();
  const box = await mark.boundingBox();
  if (box === null) throw new Error("The card on page 12 is not on screen");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(cardRow).toBeInViewport();
});

test("the cross over a mark shows while it is pointed at, and removes its value at every place, as its row's remove button does", async ({ page }) => {
  await twoMarks(page);
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "0");

  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  await expect(cross).toHaveCSS("opacity", "1");
  await cross.hover();
  await expect(cross).toHaveCSS("opacity", "1");
  await cross.click();

  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(cross).toHaveCount(0);
});

test("the cross stays a moment after the pointer leaves its mark, so the pointer can reach it over the page", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const box = await cross.boundingBox();
  if (box === null) throw new Error("The cross is not on screen");
  // From the middle of the mark to the cross, which sits above the mark's end: the path leaves the mark first.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
});

test("Tab from a page reaches each mark's cross, which highlights its row; Enter removes the mark and leaves focus on the page", async ({ page }) => {
  await twoMarks(page);
  const surface = page.getByRole("application", { name: /^Page 1, / });
  await surface.focus();
  await page.keyboard.press("Tab");

  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toBeFocused();
  await expect(cross).toHaveCSS("opacity", "1");
  await expect.poll(() => background(row(page, "Jane Roe"))).not.toBe(NOTHING);

  await page.keyboard.press("Enter");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(surface).toBeFocused();
});

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times on page 1.
const account = "7788 2211";

async function accountReview(page: Page): Promise<void> {
  await fakeDetection(page, preparedHits, [[account, "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-edges.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
}

const foundAt = (page: Page, place: number) => page.locator("#page-1 [data-finding]").nth(place);

test("a click on a found value on the page selects its row at that place, without taking focus to its edge handles", async ({ page }) => {
  await accountReview(page);
  const link = findingRows(page).getByRole("link", { name: account, exact: true });
  await expect(link).not.toHaveAttribute("aria-current");

  await foundAt(page, 1).click();
  await expect(link).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toContainText("Place 2 of 3");
  await expect(page.getByRole("slider", { name: "Start of the finding, place 2 of 3", exact: true })).toBeVisible();
  await expect(page.locator("[role=slider]:focus")).toHaveCount(0);
});

test("the cross over a found value unticks its row, every place of it, and its tick ticks it again", async ({ page }) => {
  await accountReview(page);
  const tick = findingRows(page).getByRole("checkbox");
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true });
  await expect(untick).toHaveCount(3);
  await expect(untick.first()).toHaveCSS("opacity", "0");

  await foundAt(page, 0).hover();
  await expect(untick.first()).toHaveCSS("opacity", "1");
  await untick.first().click();
  await expect(tick).not.toBeChecked();
  await expect(page.locator("#page-1 [data-finding][data-unticked]")).toHaveCount(3);

  await page.getByRole("button", { name: `Tick ${account}`, exact: true }).first().click();
  await expect(tick).toBeChecked();
  await expect(page.locator("#page-1 [data-unticked]")).toHaveCount(0);
});

test("Tab reaches a found value's cross, which selects its row at that place; Enter unticks it", async ({ page }) => {
  await accountReview(page);
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true }).first();
  await findingsPanel(page).getByRole("heading", { name: "Findings" }).focus();
  await page.keyboard.press("Shift+Tab");
  await tabTo(page, untick);

  await expect(untick).toHaveCSS("opacity", "1");
  await expect(findingRows(page).getByRole("link", { name: account, exact: true })).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toContainText("Place 1 of 3");
  await page.keyboard.press("Enter");
  await expect(findingRows(page).getByRole("checkbox")).not.toBeChecked();
});

// auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages, and a card on pages 1, 5 and 12.
const pageCards = ["4666 6666 6666 6669", "4777 7777 7777 7778", "4888 8888 8888 8887"] as const;
const lastCard = pageCards[2];

async function statementsAndCards(page: Page): Promise<void> {
  await fakeDetection(page, preparedHits, [["Statement", "company", checked], ...pageCards.map((card) => [card, "payment-card", checked] as const)]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(4);
}
