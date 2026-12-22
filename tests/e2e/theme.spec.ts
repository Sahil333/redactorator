import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { accountButton } from "./account";
import { janeRoe, markText, oneWordPdf, openApp, openPdf, saved, selectText, setMode, showCleaned, showPageList } from "./app";

// Light, Dark or System, chosen in the account menu. System follows the computer's setting.

const day = { paper: "rgb(247, 243, 234)", panel: "rgb(255, 253, 248)", mark: "rgb(179, 38, 30)" };
const night = { paper: "rgb(28, 26, 22)", panel: "rgb(37, 34, 29)", sunk: "rgb(50, 46, 39)" };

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

/** The WCAG contrast between two opaque colours, as computed styles give them. */
function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [one, other]
    .map((colour) => {
      const channels = [...colour.matchAll(/\d+/g)].map(([value]) => Number(value) / 255);
      if (channels.length !== 3) throw new Error(`not an opaque colour: ${colour}`);
      const [r = 0, g = 0, b = 0] = channels.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .toSorted((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** The contrast of `target`'s text with what is painted behind it. */
const textContrast = async (target: Locator): Promise<number> =>
  contrast(
    ...(await target.evaluate((element): [string, string] => {
      let behind = element;
      while (getComputedStyle(behind).backgroundColor === "rgba(0, 0, 0, 0)" && behind.parentElement !== null) behind = behind.parentElement;
      return [getComputedStyle(element).color, getComputedStyle(behind).backgroundColor];
    })),
  );

for (const { theme, computer, chosen, panel } of [
  { theme: "a dark computer with no choice made", computer: "dark", chosen: "System", panel: night.panel },
  { theme: "Dark on a light computer", computer: "light", chosen: "Dark", panel: night.panel },
  { theme: "Light on a dark computer", computer: "dark", chosen: "Light", panel: day.panel },
] as const) {
  test(`${theme}: the type list and a stand-in's details, which open on the white page, take the app's theme and can be read`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: computer });
    await openApp(page);
    await choose(page, chosen);
    await page.keyboard.press("Escape");
    await openPdf(page, oneWordPdf);

    await selectText(page, 1, janeRoe);
    const field = page.getByRole("combobox", { name: "Type for this mark" });
    expect(await background(field.locator(".."))).toBe(panel);
    await field.fill("e");
    expect(await textContrast(field)).toBeGreaterThanOrEqual(4.5);
    const options = await page.getByRole("option").all();
    expect(options.length).toBeGreaterThan(2);
    for (const option of options) expect(await textContrast(option)).toBeGreaterThanOrEqual(4.5);
    await page.getByRole("option", { name: "Person", exact: true }).click();

    await setMode(page, "Pseudonymise");
    await showCleaned(page);
    await page.getByRole("button", { name: "PERSON_1" }).hover();
    const details = page.getByRole("tooltip");
    expect(await background(details)).toBe(panel);
    for (const line of [details.getByRole("listitem"), details.getByRole("paragraph")]) expect(await textContrast(line)).toBeGreaterThanOrEqual(4.5);
  });
}

test("at night the outlines around a page, of the current thumbnail and of keyboard focus, stand out from the dark behind them", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showPageList(page);

  const pages = page.getByRole("navigation", { name: "Pages" });
  const ring = await pages.locator("canvas").locator("..").evaluate((element) => /rgb\([^)]+\)(?= 0px 0px 0px 2px)/.exec(getComputedStyle(element).boxShadow)?.[0] ?? "no ring");
  expect(contrast(ring, await background(pages))).toBeGreaterThanOrEqual(3);

  const surface = page.getByRole("application", { name: "Page 1, Select text" });
  await surface.focus();
  await page.keyboard.press("Shift");
  await expect(surface).toHaveCSS("outline-style", "solid");
  expect(contrast(await surface.evaluate((element) => getComputedStyle(element).outlineColor), night.sunk)).toBeGreaterThanOrEqual(3);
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
