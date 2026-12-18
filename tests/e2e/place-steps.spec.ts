// A row of the findings panel or the marks panel with several places has up and down arrows that
// step through them, hidden until the row is hovered or holds focus; its line says "12 places", or
// "Place 2 of 12" while one is shown (owner's feedback of 2026-12-19, item 11; docs/designs/panels-and-page.md,
// section 11).
import { expect, type Locator, type Page } from "@playwright/test";
import { fixturePath, openApp, openPdf } from "./app";
import { accept, announced, checked, chooseProfile, findingRows, preparedHits, runButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";

// auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages.
async function statements(page: Page): Promise<void> {
  await fakeDetection(page, preparedHits, [["Statement", "company", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
}

const arrows = (row: Locator) => ({
  previous: row.getByRole("button", { name: "Previous place of Statement", exact: true }),
  next: row.getByRole("button", { name: "Next place of Statement", exact: true }),
});

test("a finding's arrows step through its places, round from either end, and its line says which place is shown", async ({ page }) => {
  await statements(page);
  const row = findingRows(page);
  const { previous, next } = arrows(row);
  await expect(row).toContainText("· 12 places");
  await expect(next).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(next).toHaveCSS("opacity", "1");

  await next.click();
  await expect(row).toContainText("· Place 1 of 12");
  await next.click();
  await expect(row).toContainText("Place 2 of 12");
  await expect(page.locator("#page-2 [data-finding]")).toBeInViewport();
  await expect(announced(page, "Place 2 of 12, page 2")).toHaveCount(1);

  await previous.click();
  await previous.click();
  await expect(row).toContainText("Place 12 of 12");
  await expect(page.locator("#page-12 [data-finding]")).toBeInViewport();
  // The arrow keeps focus, so it can be pressed again.
  await expect(previous).toBeFocused();
});

test("a finding's arrows are in the tab order and show with keyboard focus; Enter steps", async ({ page }) => {
  await statements(page);
  const row = findingRows(page);
  const { next } = arrows(row);
  await row.getByRole("link", { name: "Statement", exact: true }).focus();
  await page.mouse.move(0, 0);
  // From the value, Tab goes to Previous, then Next; the type's pencil comes after them.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Place 1 of 12");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Place 2 of 12");
  await expect(page.locator("#page-2 [data-finding]")).toBeInViewport();
});

test("a mark's arrows step through the places of its value, drawing the one shown stronger on its page", async ({ page }) => {
  await statements(page);
  await accept(page, 1);
  const row = page.getByRole("complementary", { name: "Marks" }).getByRole("listitem");
  const { previous, next } = arrows(row);
  await expect(row).toContainText("Company · 12 places");
  await row.hover();
  await next.click();
  await expect(row).toContainText("Company · Place 1 of 12");
  await next.click();
  await expect(row).toContainText("Place 2 of 12");
  // The mark shown carries its type on a tag, on page 2.
  await page.mouse.move(0, 0);
  await expect(page.locator("#page-2 [id^='mark-']").getByText("Company")).toBeInViewport();

  await previous.press("Enter");
  await expect(row).toContainText("Place 1 of 12");
  await expect(previous).toBeFocused();
});

test("a row with one place has no arrows", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Statement page 7", "company", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await expect(findingRows(page)).toContainText("· 1 place");
  await expect(findingRows(page).getByRole("button", { name: /place of/ })).toHaveCount(0);
});
