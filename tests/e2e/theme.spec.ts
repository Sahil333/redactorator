import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { accountButton } from "./account";
import { janeRoe, markText, oneWordPdf, openApp, openPdf, saved } from "./app";

// Light, Dark or System, chosen in the account menu. System follows the computer's setting.

const day = { paper: "rgb(247, 243, 234)", mark: "rgb(179, 38, 30)" };
const night = { paper: "rgb(28, 26, 22)" };

const background = (target: Locator) => target.evaluate((element) => getComputedStyle(element).backgroundColor);
const paperOf = (page: Page) => background(page.locator("body"));
type Choice = "Light" | "Dark" | "System";

const themeMenu = (page: Page) => page.getByRole("group", { name: "Theme" });
const choice = (page: Page, name: Choice) => themeMenu(page).getByRole("menuitemradio", { name });

async function choose(page: Page, name: Choice): Promise<void> {
  if (!(await themeMenu(page).isVisible())) await accountButton(page).click();
  await choice(page, name).click();
  await expect(choice(page, name)).toBeChecked();
}

test("with no choice made the app follows the computer's setting, live; Dark and Light hold whatever it says, and the choice is kept", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);
  expect(await paperOf(page)).toBe(day.paper);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => paperOf(page)).toBe(night.paper);
  await accountButton(page).click();
  await expect(choice(page, "System")).toBeChecked();

  await choose(page, "Light");
  await expect.poll(() => paperOf(page)).toBe(day.paper);
  // The menu stays open, so another choice is one click away.
  await expect(themeMenu(page)).toBeVisible();

  await page.reload();
  await expect.poll(() => paperOf(page)).toBe(day.paper);

  await page.emulateMedia({ colorScheme: "light" });
  await choose(page, "Dark");
  await expect.poll(() => paperOf(page)).toBe(night.paper);
  await page.reload();
  await expect.poll(() => paperOf(page)).toBe(night.paper);

  await choose(page, "System");
  await expect.poll(() => paperOf(page)).toBe(day.paper);
  await page.reload();
  await accountButton(page).click();
  await expect(choice(page, "System")).toBeChecked();
});

test("a theme chosen in one tab shows in the app's other tabs", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: "light" });
  await other.goto("/");
  await expect(other.getByLabel("Choose files")).toBeEnabled();

  await choose(page, "Dark");
  await expect.poll(() => paperOf(other)).toBe(night.paper);
  await accountButton(other).click();
  await expect(choice(other, "Dark")).toBeChecked();
});

test("at night a document's page stays white and its marks keep the day's colours", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);

  expect(await paperOf(page)).toBe(night.paper);
  const sheet = page.locator("#page-1");
  expect(await background(sheet)).toBe("rgb(255, 255, 255)");
  const mark = sheet.locator('[id^="mark-"]');
  expect(await mark.evaluate((element) => getComputedStyle(element).outlineColor)).toBe(day.mark);
});

test("the arrow keys reach the theme's choices in the account menu, and Enter picks one", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openApp(page);
  await accountButton(page).click();
  const dark = choice(page, "Dark");
  for (let step = 0; step < 8 && !(await dark.evaluate((element) => element === document.activeElement)); step++) await page.keyboard.press("ArrowDown");
  await expect(dark).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(dark).toBeChecked();
  await expect.poll(() => paperOf(page)).toBe(night.paper);
  await expect(themeMenu(page)).toBeVisible();
});
