// A row of the findings panel or the marks panel with several places has arrows at its line's end,
// "‹ 2 / 12 ›", that go through them, hidden until the row is hovered or holds focus (docs/designs/
// phased-workbench.md, slices 3 and 4;owner's feedback of 2026-12-19, item 11; docs/designs/panels-and-page.md,
// section 11).
import { expect, type Locator, type Page } from "@playwright/test";
import { fixturePath, letterA, markText, openApp, openPdf, type PointBox } from "./app";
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
  await expect(next.locator("..")).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(next.locator("..")).toHaveCSS("opacity", "1");

  await next.click();
  await expect(row).toContainText("1 / 12");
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
  // From the value, Tab goes to its places, the type's pencil, Previous, then Next.
  for (let stop = 0; stop < 4; stop++) await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await expect(next.locator("..")).toHaveCSS("opacity", "1");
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
  const before = await next.boundingBox();
  expect(before).not.toBeNull();
  await next.click();
  await expect(row).toContainText("Place 1 of 12");
  // The count, "1 / 12", keeps its room, so the arrow stays under the pointer.
  expect((await next.boundingBox())?.x).toBe(before?.x);
  await next.click();
  await expect(row).toContainText("Place 2 of 12");
  // The mark shown carries its type on a tag, on page 2.
  await page.mouse.move(0, 0);
  await expect(page.locator("#page-2 [id^='mark-']").getByText("Company")).toBeInViewport();

  await previous.press("Enter");
  await expect(row).toContainText("Place 1 of 12");
  await expect(previous).toBeFocused();
});

test("an unticked finding's arrows bring each place, with its edge handles, into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await statements(page);
  const row = findingRows(page);
  await row.getByRole("checkbox").uncheck();
  await row.hover();
  // The first press, back to the last place, on page 12, whose text has not come yet.
  await arrows(row).previous.click();
  await expect(row).toContainText("Place 12 of 12");
  await expect(page.getByRole("slider", { name: "End of the finding, place 12 of 12", exact: true })).toBeInViewport();
  await arrows(row).next.click();
  await arrows(row).next.click();
  await expect(row).toContainText("Place 2 of 12");
  await expect(page.getByRole("slider", { name: "End of the finding, place 2 of 12", exact: true })).toBeInViewport();
  await expect(page.locator("#page-2 [data-finding]")).toHaveCount(0);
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

test("after stepping through one mark's places, a click on another row's value, or on another mark on the page, leaves only that row highlighted", async ({ page }) => {
  // Two values at a place on every page: "Statement" and "page".
  await fakeDetection(page, preparedHits, [["Statement", "company", checked], ["page", "company", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);
  await accept(page, 2);
  const rows = page.getByRole("complementary", { name: "Marks" }).getByRole("listitem");
  const statement = rows.filter({ has: page.getByRole("link", { name: "Statement", exact: true }) });
  const word = rows.filter({ has: page.getByRole("link", { name: "page", exact: true }) });
  const tinted = (row: Locator) => row.evaluate((each) => getComputedStyle(each).backgroundColor !== "rgba(0, 0, 0, 0)");

  await statement.hover();
  await arrows(statement).next.click();
  await arrows(statement).next.click();
  await expect(statement).toContainText("Place 2 of 12");

  await word.getByRole("link", { name: "page", exact: true }).click();
  await page.mouse.move(0, 0);
  await expect(word).toContainText("Place 1 of 12");
  await expect(statement).toContainText("· 12 places");
  await expect.poll(() => tinted(statement)).toBe(false);
  expect(await tinted(word)).toBe(true);

  // A click on the page, on the "Statement" mark of page 3.
  const mark = page.locator("#page-3 [id^='mark-']").first();
  await mark.scrollIntoViewIfNeeded();
  const box = await mark.boundingBox();
  if (box === null) throw new Error("The mark on page 3 is not on screen");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(0, 0);
  await expect(statement).toContainText("Place 3 of 12");
  await expect(word).toContainText("· 12 places");
  await expect.poll(() => tinted(word)).toBe(false);
  expect(await tinted(statement)).toBe(true);
});

// "Roe" in letter-a.pdf (tests/oracle/README.md): in "Jane Roe" on the first line, and on the third.
const aRoe: PointBox = [72, 119.1, 94.0, 135.6];

/** The type tags and the crosses that show on page 1: one of each per place drawn strong. */
async function strongPlaces(page: Page): Promise<{ readonly tags: number; readonly crosses: number }> {
  const tags = await page.locator("#page-1 [id^='mark-']").getByText("Person", { exact: true }).count();
  const crosses = await page.locator("#page-1 [data-place-cross]").evaluateAll((all) => all.filter((each) => getComputedStyle(each).opacity === "1").length);
  return { tags, crosses };
}

test("stepping through a mark's places draws only the place stepped to strong, with the pointer on its row and by keyboard", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA);
  await markText(page, 1, aRoe, "Person");
  const row = page.getByRole("complementary", { name: "Marks" }).getByRole("listitem");
  await expect(row).toContainText("Person · 2 places");
  const roe = { previous: row.getByRole("button", { name: "Previous place of Roe", exact: true }), next: row.getByRole("button", { name: "Next place of Roe", exact: true }) };
  const one = { tags: 1, crosses: 1 };

  // By mouse, the pointer left on the row: pointing at it draws its first place strong, and each step moves that.
  await row.hover();
  await expect.poll(() => strongPlaces(page)).toEqual(one);
  await roe.next.click();
  await roe.next.click();
  await expect(row).toContainText("Place 2 of 2");
  await expect.poll(() => strongPlaces(page)).toEqual(one);
  await roe.previous.click();
  await expect(row).toContainText("Place 1 of 2");
  await expect.poll(() => strongPlaces(page)).toEqual(one);

  // By keyboard, with the pointer away.
  await page.mouse.move(0, 0);
  await roe.next.focus();
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Place 2 of 2");
  await expect.poll(() => strongPlaces(page)).toEqual(one);
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Place 1 of 2");
  await expect.poll(() => strongPlaces(page)).toEqual(one);
});
