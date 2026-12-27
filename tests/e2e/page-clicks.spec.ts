// A click on a mark or a found value on its page highlights its row in the panel and brings the row
// into view; the cross above its end removes the value, marked or found, at every place, and a place left
// visible has a tick that takes it back beside its cross (docs/designs/phased-workbench.md, slice 8); by keyboard,
// Tab reaches each cross, which highlights its row too (owner's feedback of 2026-12-19, items 5 and
// 7, and the fixes after it; docs/designs/panels-and-page.md, sections 5 and 7).
import { writeFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import {
  addDocuments,
  aJaneRoe,
  approve,
  dear,
  drawBox,
  eyeButton,
  fixturePath,
  janeRoe,
  letterA,
  letterB,
  markText,
  messageWith,
  notAdded,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  pickType,
  selectText,
  show,
  tabTo,
  toScreen,
  twoPagePdf,
  type PointBox,
  asks,
  flagNew,
  hideAll,
  valuesPanel,
  expectMarks,
  review,
  marks,
  pastAuto,
} from "./app";
import { checked, chooseProfile, findingRows, preparedHits, runButton, settle, throughSurface } from "./auto";
import { test } from "./coverage";
import { delayApplied, fakeDetection, stopWorkerAfter } from "./fakes";

const marksPanel = (page: Page) => valuesPanel(page);
const row = (page: Page, text: string) => marksPanel(page).getByRole("listitem").filter({ hasText: text });
const NOTHING = "rgba(0, 0, 0, 0)";
const background = (element: Locator) => element.evaluate((each) => getComputedStyle(each).backgroundColor);
const centre = ([x0, y0, x1, y1]: PointBox): [number, number] => [(x0 + x1) / 2, (y0 + y1) / 2];
/** Jane Roe's row once its one place is unticked: listed, left visible. */
const janeLeftVisible = /^Jane Roe.*1 place, left visible/;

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
  await settle(page);
  // Low enough that the marks panel is longer than the screen.
  await page.setViewportSize({ width: 1280, height: 280 });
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

/** The middle of `cross` on screen, where the pointer presses it: the page under it takes the pointer for it. */
async function middleOf(cross: Locator): Promise<[number, number]> {
  const box = await cross.boundingBox();
  if (box === null) throw new Error("The cross is not on screen");
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/** That "Jane Roe" was removed: "Dear" is the one row left, and it waits at the end of the list. */
async function janeRemoved(page: Page): Promise<void> {
  await expect(marksPanel(page).locator("li[data-row]")).toHaveText([/^Dear/]);
  await expect(marksPanel(page).getByRole("button", { name: "Removed · 1" })).toBeVisible();
}

test("the cross over a mark shows while it is pointed at, and a click on it removes the value, which leaves the list and the page", async ({ page }) => {
  await twoMarks(page);
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "0");
  await expect(cross).toHaveAccessibleDescription("page 1");

  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  await expect(cross).toHaveCSS("opacity", "1");
  await page.mouse.move(...(await middleOf(cross)));
  // Past the moment it lingers for: the pointer on the cross keeps it shown.
  await page.waitForTimeout(600);
  await expect(cross).toHaveCSS("opacity", "1");
  await expect(page.getByRole("application", { name: /^Page 1, / })).toHaveCSS("cursor", "pointer");
  await page.mouse.down();
  await page.mouse.up();

  await janeRemoved(page);
  await expect(cross).toHaveCount(0);
  await expect(page.locator("#page-1 [data-visible]")).toHaveCount(0);
  await expect(messageWith(page, "Removed “Jane Roe”").getByRole("button")).toHaveText(["Undo", ""]);
});

test("a place left visible keeps its tick, with the cross beside it, each with an area of its own; the tick hides it again, and the cross removes it", async ({ page }) => {
  await twoMarks(page);
  await row(page, "Jane Roe").getByRole("checkbox", { name: /^Hide Jane Roe/ }).uncheck();
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/, janeLeftVisible]);
  const over = async () => page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  await over();
  const [tick, cross] = [page.getByRole("button", { name: "Tick Jane Roe", exact: true }), page.getByRole("button", { name: "Remove Jane Roe", exact: true })];
  await expect(tick).toHaveCSS("opacity", "1");
  await expect(cross).toHaveCSS("opacity", "1");
  const [first, second] = [await tick.boundingBox(), await cross.boundingBox()];
  if (first === null || second === null) throw new Error("The badges are not on screen");
  expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
  await page.mouse.click(...(await middleOf(tick)));
  await expect(row(page, "Jane Roe").getByRole("checkbox", { name: /^Hide Jane Roe/ })).toBeChecked();
  await expect(tick).toHaveCount(0);

  await row(page, "Jane Roe").getByRole("checkbox", { name: /^Hide Jane Roe/ }).uncheck();
  await over();
  await expect(cross).toHaveCSS("opacity", "1");
  await page.mouse.click(...(await middleOf(cross)));
  await janeRemoved(page);
});

/** The cross's circle, in its outline's colour, inside the wider area that takes its clicks. */
const circle = (cross: Locator) => cross.locator("[data-badge]");
const RED = "rgb(179, 38, 30)";
const BLUE = "rgb(44, 90, 133)";

/** The boxes on screen of the cross's circle, of its area, and of `outlined`, the first box of its mark or found value. */
async function placesOf(cross: Locator, outlined: Locator) {
  const [badge, area, box] = await Promise.all([circle(cross).boundingBox(), cross.boundingBox(), outlined.boundingBox()]);
  if (badge === null || area === null || box === null) throw new Error("The cross or its box is not on screen");
  return { badge, area, box };
}

/** The cross is diagonally off the box's end: its area's corner is on the box's upper end, or on a page's first line on its lower end, and its circle is in that corner. */
async function expectAtEnd(cross: Locator, outlined: Locator, side: "above" | "below" = "above"): Promise<void> {
  const { badge, area, box } = await placesOf(cross, outlined);
  const near = (one: number, other: number) => expect(Math.abs(one - other)).toBeLessThanOrEqual(0.6);
  near(area.x, box.x + box.width);
  near(badge.x, box.x + box.width);
  for (const each of [area, badge]) {
    if (side === "above") near(each.y + each.height, box.y);
    else near(each.y, box.y + box.height);
  }
}

test("a mark's cross is a small circle in its outline's colour diagonally above the box's end, with a 24-pixel area that takes its click", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const mark = page.locator("#page-1 [id^='mark-']").filter({ hasText: "Person" });
  await expectAtEnd(cross, mark);
  expect(await circle(cross).boundingBox()).toMatchObject({ width: 14, height: 14 });
  expect(await cross.boundingBox()).toMatchObject({ width: 24, height: 24 });
  await expect(circle(cross)).toHaveCSS("background-color", RED);
  // Round: its corners' radius is at least half its side.
  expect(await circle(cross).evaluate((each) => Number.parseFloat(getComputedStyle(each).borderTopLeftRadius))).toBeGreaterThanOrEqual(7);

  // At the area's corner, off the circle, a click still presses it.
  const area = await cross.boundingBox();
  if (area === null) throw new Error("The cross is not on screen");
  await page.mouse.move(area.x + 22, area.y + 2);
  await page.mouse.down();
  await page.mouse.up();
  await janeRemoved(page);
});

test("the cross of a new mark, which an earlier build's approval of another document brought, is blue as its outline is", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await review(page, "letter-b.pdf");
  await hideAll(page);
  await flagNew(page, "letter-b.pdf");
  await show(page, "letter-b.pdf");
  // Pointing at its row shows its cross.
  const newRow = marksPanel(page).getByRole("listitem").first();
  await newRow.hover();
  const name = await newRow.getByRole("link").textContent();
  const cross = page.locator("#page-1").getByRole("button", { name: `Remove ${name}`, exact: true }).first();
  await expect(cross).toHaveCSS("opacity", "1");
  await expect(circle(cross)).toHaveCSS("background-color", BLUE);
});

test("the hand over a mark's cross goes once the mark goes another way, with the pointer still", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await page.mouse.move(...(await middleOf(cross)));
  const surface = page.getByRole("application", { name: /^Page 1, / });
  await expect(surface).toHaveCSS("cursor", "pointer");

  await marksPanel(page).getByRole("button", { name: "More for Jane Roe" }).focus();
  await page.keyboard.press("Enter");
  // The menu focuses its first item once it is open, which would take the focus back from Remove.
  await expect(page.getByRole("menuitemcheckbox", { name: "Spread" })).toBeFocused();
  await page.getByRole("menuitem", { name: "Remove Jane Roe on page 1" }).focus();
  await page.keyboard.press("Enter");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(surface).toHaveCSS("cursor", "text");
});

test("a drag that starts on a mark's cross draws a box, and leaves the mark", async ({ page }) => {
  await twoMarks(page);
  await page.getByRole("button", { name: "Draw box" }).click();
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const [x, y] = await middleOf(cross);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 60, { steps: 5 });
  await page.mouse.up();

  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toBeVisible();
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/, /^Jane Roe/]);
});

test("a box at the page's top edge keeps its cross on the page, where a click removes it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await drawBox(page, 1, [300, 1, 360, 40], "Redacted");
  await page.mouse.move(...(await toScreen(page, 1, 330, 20)));
  const cross = page.getByRole("button", { name: "Remove Box", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const [crossBox, pageBox] = await Promise.all([cross.boundingBox(), page.locator("#page-1").boundingBox()]);
  if (crossBox === null || pageBox === null) throw new Error("The cross or the page is not on screen");
  expect(crossBox.y).toBeGreaterThanOrEqual(pageBox.y);

  await page.mouse.move(...(await middleOf(cross)));
  await page.mouse.down();
  await page.mouse.up();
  await expect(marksPanel(page).locator("li[data-row]")).toHaveCount(0);
  await expect(marksPanel(page).getByRole("button", { name: "Removed · 1" })).toBeVisible();
});

test("with Select text, a press on a cross that moves a pixel or two is a press of the cross, and selects nothing", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const [x, y] = await middleOf(cross);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y);
  await page.mouse.up();

  await janeRemoved(page);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("a double-click on a mark's cross removes its value, and marks no word under the cross", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  await page.mouse.move(...(await middleOf(cross)));
  await page.mouse.dblclick(...(await middleOf(cross)));

  await janeRemoved(page);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("zoomed out, with Draw box, a press on a cross that moves a pixel or two draws no box", async ({ page }) => {
  await twoMarks(page);
  const zoom = page.getByRole("group", { name: "Zoom" });
  const percent = async () => Number.parseInt((await zoom.getByText(/^\d+%$/).textContent()) ?? "", 10);
  while ((await percent()) > 50) await zoom.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("button", { name: "Draw box" }).click();
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const [x, y] = await middleOf(cross);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 2);
  await page.mouse.up();

  await janeRemoved(page);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("the cross stays a moment after the pointer leaves its mark, so the pointer can reach it over the page", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  // From the middle of the mark to the cross above its end: the path leaves the mark first.
  await page.mouse.move(...(await middleOf(cross)), { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await janeRemoved(page);
});

test("Tab from a page reaches each mark's cross, which highlights its row; Enter removes the value and goes on to the next cross, and from the last to the list", async ({ page }) => {
  await twoMarks(page);
  const surface = page.getByRole("application", { name: /^Page 1, / });
  await surface.focus();
  await page.keyboard.press("Tab");

  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toBeFocused();
  await expect(cross).toHaveCSS("opacity", "1");
  await expect.poll(() => background(row(page, "Jane Roe"))).not.toBe(NOTHING);

  await page.keyboard.press("Enter");
  await janeRemoved(page);
  await expect(page.getByRole("button", { name: "Remove Dear", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeFocused();
  // Undo in the message is a button as any other, and once it goes with its message the focus is left somewhere.
  await messageWith(page, "Removed “Dear”").getByRole("button", { name: "Undo" }).focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "Dear")).toHaveCount(1);
  await expect(messageWith(page, "Removed “Jane Roe”").getByRole("button", { name: "Undo" })).toBeFocused();
});

test("by the keyboard, the tick of a place left visible hides it again and leaves the focus on its cross", async ({ page }) => {
  await twoMarks(page);
  await row(page, "Jane Roe").getByRole("checkbox", { name: /^Hide Jane Roe/ }).uncheck();
  const tick = page.getByRole("button", { name: "Tick Jane Roe", exact: true });
  await page.getByRole("application", { name: /^Page 1, / }).focus();
  await tabTo(page, tick);
  await page.keyboard.press("Enter");
  await expect(row(page, "Jane Roe").getByRole("checkbox", { name: /^Hide Jane Roe/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "Remove Jane Roe", exact: true })).toBeFocused();
});

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times on page 1.
const account = "7788 2211";

const accountReview = (page: Page): Promise<void> => foundReview(page, fixturePath("fixtures/auto-edges.pdf"));

/** Opens the PDF at `path` and runs Auto mode, which finds `account` in it. */
async function foundReview(page: Page, path: string): Promise<void> {
  await fakeDetection(page, preparedHits, [[account, "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, path);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
}

const foundAt = (page: Page, place: number) => page.locator("#page-1 [data-finding]").nth(place);

test("a click on a found value on the page selects its row at that place, without taking focus to its edge handles", async ({ page }) => {
  await accountReview(page);
  const link = findingRows(page).getByRole("link", { name: account, exact: true });
  await expect(link).not.toHaveAttribute("aria-current");

  await foundAt(page, 1).click(throughSurface);
  await expect(link).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toContainText("Place 2 of 3");
  await expect(page.getByRole("slider", { name: "Start of the finding, place 2 of 3", exact: true })).toBeVisible();
  await expect(page.locator("[role=slider]:focus")).toHaveCount(0);
});

test("the cross above a found value removes it at every place; unticked, its places stay outlined thinly, each with a tick and a cross", async ({ page }) => {
  await accountReview(page);
  const tick = findingRows(page).getByRole("checkbox");
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true });
  await expect(untick).toHaveCount(3);
  await expect(untick.first()).toHaveCSS("opacity", "0");

  await foundAt(page, 0).hover(throughSurface);
  await expect(untick.first()).toHaveCSS("opacity", "1");
  await expect(circle(untick.first())).toHaveCSS("background-color", RED);
  await expectAtEnd(untick.first(), foundAt(page, 0));

  await tick.uncheck();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await expect(page.locator("#page-1 [data-unticked]")).toHaveCount(3);
  await expect(untick).toHaveCount(3);
  await expect(page.getByRole("button", { name: `Tick ${account}`, exact: true })).toHaveCount(3);

  await page.mouse.move(0, 0);
  await tick.check();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(3);
  await expect(untick).toHaveCount(3);
  // Back with nothing pointing at it, its crosses stay hidden.
  for (const each of await untick.all()) await expect(each).toHaveCSS("opacity", "0");

  await foundAt(page, 0).hover(throughSurface);
  await untick.first().click(throughSurface);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.locator("#page-1 :is([data-finding], [data-unticked], [data-visible])")).toHaveCount(0);
  await messageWith(page, `Removed “${account}”, 3 places`).getByRole("button", { name: "Undo" }).click();
  await expect(untick).toHaveCount(3);
});

test("a selected found value shows its cross above its end edge handle: a drag anywhere on the handle moves the edge, a click on the cross removes the value", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click(throughSurface);
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true }).first();
  const end = page.getByRole("slider", { name: /^End of the (?:finding|mark), place 1 of/ });
  await expect(end).toBeVisible();
  await expect(untick).toHaveCSS("opacity", "1");
  const [handle, area] = await Promise.all([end.boundingBox(), untick.boundingBox()]);
  if (handle === null || area === null) throw new Error("The end handle or the cross is not on screen");
  expect(area.y + area.height).toBeLessThanOrEqual(handle.y + 0.5);

  // From the top of the end handle, under the cross, to the middle of the letter before the last.
  const letter = (await foundAt(page, 0).boundingBox())?.width ?? 0;
  await page.mouse.move(handle.x + handle.width - 1, handle.y + 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - (letter / 9) * 1.5, handle.y + 4, { steps: 4 });
  await page.mouse.up();
  await expect(end).toHaveAttribute("aria-valuetext", "7788 221");
  const moved = valuesPanel(page).locator("li[data-row]");
  await expect(moved.getByRole("checkbox")).toBeChecked();

  await page.getByRole("button", { name: "Remove 7788 221", exact: true }).first().click(throughSurface);
  await expect(moved).toHaveCount(0);
});

test("an edge handle takes the pointer where the cross of a place on the line below reaches it", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click(throughSurface);
  const end = page.getByRole("slider", { name: /^End of the (?:finding|mark), place 1 of/ });
  const [handle, below] = await Promise.all([end.boundingBox(), page.getByRole("button", { name: `Remove ${account}`, exact: true }).nth(1).boundingBox()]);
  if (handle === null || below === null) throw new Error("The end handle or the cross is not on screen");
  // A point in both.
  const [x, y] = [handle.x + handle.width - 2, handle.y + handle.height - 3];
  expect(x).toBeGreaterThan(below.x);
  expect(y).toBeGreaterThan(below.y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y, { steps: 4 });
  await page.mouse.up();
  await expect(end).not.toHaveAttribute("aria-valuetext", account);
  await expect(valuesPanel(page).getByRole("checkbox", { name: "Hide every value" })).toBeChecked();
});

test("a selected found value's cross hides while an edge is dragged, until the release", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click(throughSurface);
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Remove ${account}` }).first();
  const end = page.getByRole("slider", { name: /^End of the (?:finding|mark), place 1 of/ });
  await expect(untick).toHaveCSS("opacity", "1");
  const handle = await end.boundingBox();
  if (handle === null) throw new Error("The end handle is not on screen");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await expect(untick).toHaveCSS("opacity", "0");
  await page.mouse.move(handle.x + handle.width / 2 + 30, handle.y + handle.height / 2, { steps: 3 });
  await expect(untick).toHaveCSS("opacity", "0");
  await page.mouse.up();
  await expect(untick).toHaveCSS("opacity", "1");
});

test("a selected found value's cross hides while an edge moves by the keyboard, and shows again half a second after the last press", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click(throughSurface);
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true }).first();
  const end = page.getByRole("slider", { name: "End of the finding, place 1 of 3", exact: true });
  await end.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(untick).toHaveCSS("opacity", "0");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowRight");
  // 300 ms after the first press it would be back; the second press keeps it hidden.
  await page.waitForTimeout(300);
  await expect(untick).toHaveCSS("opacity", "0", { timeout: 0 });
  await expect(untick).toHaveCSS("opacity", "1", { timeout: 1000 });
});

test("an unticked finding's row, selected, shows its edge handles on the page, and a tick at each place", async ({ page }) => {
  await accountReview(page);
  await findingRows(page).getByRole("checkbox").uncheck();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await findingRows(page).getByRole("link", { name: account, exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 3", exact: true })).toBeVisible();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await expect(page.locator('#page-1 [data-place-cross="tick"]')).toHaveCount(3);
  await expect(page.locator('#page-1 [data-place-cross="cross"]')).toHaveCount(3);
  await expect(page.getByRole("button", { name: `Tick ${account}`, exact: true }).first()).toHaveCSS("opacity", "1");
});

test("a found value unticked from its row under the pointer, which then moves away, comes back ticked with its crosses hidden", async ({ page }) => {
  await accountReview(page);
  const tick = findingRows(page).getByRole("checkbox");
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true });
  await foundAt(page, 0).hover(throughSurface);
  await expect(untick.first()).toHaveCSS("opacity", "1");
  await tick.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  // Gone from under the pointer, the value hears no leave as the pointer moves away.
  await page.mouse.move(0, 0);
  await page.keyboard.press("Space");
  await expect(untick).toHaveCount(3);
  for (const each of await untick.all()) await expect(each).toHaveCSS("opacity", "0");
});

test("a found value picked to merge is outlined in blue, and shows no cross, as a click picks", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await expect(foundAt(page, 0)).toHaveAttribute("data-picked");
  await expect(foundAt(page, 0)).toHaveCSS("outline-color", BLUE);
  await foundAt(page, 0).hover(throughSurface);
  await expect(page.getByRole("button", { name: `Remove ${account}`, exact: true }).first()).toHaveCSS("opacity", "0");
});

test("Tab reaches a found value's cross, which selects its row at that place; Enter removes it, and with no cross left the focus goes to the list", async ({ page }) => {
  await accountReview(page);
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true }).first();
  await valuesPanel(page).getByRole("heading", { name: "Values" }).focus();
  await page.keyboard.press("Shift+Tab");
  await tabTo(page, untick);

  await expect(untick).toHaveCSS("opacity", "1");
  await expect(findingRows(page).getByRole("link", { name: account, exact: true })).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toContainText("Place 1 of 3");
  await page.keyboard.press("Enter");
  await expect(findingRows(page)).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeFocused();
});

/** Writes a PDF of one 612 by 792 page to `path`: "7788 2211 open" on its first line, touching the page's top, and at its right edge, where the value ends 1 point from it. */
function edgesPdf(path: string): string {
  const document = new mupdf.PDFDocument();
  const font = document.addSimpleFont(new mupdf.Font("Helvetica"));
  const line = (x: number, y: number, text: string) => `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`;
  // "7788 2211" is 56.7 points wide.
  const contents = [line(72, 780, "7788 2211 open"), line(612 - 56.7 - 1, 500, "7788 2211")].join("\n");
  document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, { Font: { F1: font } }, contents));
  writeFileSync(path, document.saveToBuffer("").asUint8Array());
  return path;
}

/** That the area of `cross` lies on page 1. */
async function expectOnPage(page: Page, cross: Locator): Promise<void> {
  const [area, sheet] = await Promise.all([cross.boundingBox(), page.locator("#page-1").boundingBox()]);
  if (area === null || sheet === null) throw new Error("The cross or the page is not on screen");
  expect(area.x).toBeGreaterThanOrEqual(sheet.x - 0.5);
  expect(area.y).toBeGreaterThanOrEqual(sheet.y - 0.5);
  expect(area.x + area.width).toBeLessThanOrEqual(sheet.x + sheet.width + 0.5);
  expect(area.y + area.height).toBeLessThanOrEqual(sheet.y + sheet.height + 0.5);
}

test("on a page's first line the cross of a mark goes below its box, and at a page's side it is moved in; a click presses it in either place", async ({ page }, testInfo) => {
  await openApp(page);
  await openPdf(page, edgesPdf(testInfo.outputPath("edges.pdf")));
  await markText(page, 1, [72, 1, 128.7, 14], "Bank account");
  const cross = page.getByRole("button", { name: "Remove 7788 2211", exact: true });
  // One value at two places: each has its cross.
  await expect(cross).toHaveCount(2);

  await page.mouse.move(...(await toScreen(page, 1, 100, 8)));
  await expect(cross.first()).toHaveCSS("opacity", "1");
  await expectAtEnd(cross.first(), page.locator("#mark-1"), "below");

  await page.mouse.move(...(await toScreen(page, 1, 580, 288)));
  await expect(cross.last()).toHaveCSS("opacity", "1");
  await expectOnPage(page, cross.last());
  await page.mouse.click(...(await middleOf(cross.last())));
  // Pressed at one place, it removes both.
  await expect(marksPanel(page).locator("li[data-row]")).toHaveCount(0);

  // At the page's left side, a box too narrow for the cross.
  await drawBox(page, 1, [1, 300, 8, 340], "Redacted");
  await page.mouse.move(...(await toScreen(page, 1, 4, 320)));
  const boxCross = page.getByRole("button", { name: "Remove Box", exact: true });
  await expect(boxCross).toHaveCSS("opacity", "1");
  await expectOnPage(page, boxCross);
  await page.mouse.click(...(await middleOf(boxCross)));
  await expect(marksPanel(page).getByRole("button", { name: "Removed · 2" })).toBeVisible();
});

test("on a page's first line the cross of a found value goes below its box, and at a page's side it is moved in", async ({ page }, testInfo) => {
  await foundReview(page, edgesPdf(testInfo.outputPath("edges.pdf")));
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true });
  await foundAt(page, 0).hover(throughSurface);
  await expect(untick.first()).toHaveCSS("opacity", "1");
  await expectAtEnd(untick.first(), foundAt(page, 0), "below");
  await expectOnPage(page, untick.last());

  // Left visible at the page's side, both badges are on the page.
  await findingRows(page).getByRole("checkbox").uncheck();
  await expectOnPage(page, page.getByRole("button", { name: `Tick ${account}`, exact: true }).last());
  await expectOnPage(page, untick.last());
  await untick.last().click(throughSurface);
  await expect(findingRows(page)).toHaveCount(0);
});

test("a double-click on the word right after a mark chooses that word, and removes nothing", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, dear, "Redacted");
  // Over the mark first, so its cross shows, then on to "Jane", the word right after it.
  await page.mouse.move(...(await toScreen(page, 1, ...centre(dear))));
  await expect(page.getByRole("button", { name: "Remove Dear", exact: true })).toHaveCSS("opacity", "1");
  await page.mouse.dblclick(...(await toScreen(page, 1, janeRoe[0] + 6, centre(janeRoe)[1])));

  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toBeFocused();
  await pickType(page, "Person");
  await expect(marksPanel(page).getByRole("listitem")).toHaveCount(2);
  await expect(row(page, "Dear")).toHaveCount(1);
  await expect(row(page, "Jane")).toHaveCount(1);
});

test("a double-click on the word right after a found value unticks nothing", async ({ page }) => {
  await accountReview(page);
  // The last place: the cross of a place on the line below would reach this line (mark-during-review.md, section 4, "What this costs").
  const box = await foundAt(page, 2).boundingBox();
  if (box === null) throw new Error("The found value is not on screen");
  await foundAt(page, 2).hover(throughSurface);
  await expect(page.getByRole("button", { name: `Remove ${account}`, exact: true }).last()).toHaveCSS("opacity", "1");
  // "held" starts 3.3 points after the value.
  await page.mouse.dblclick(box.x + box.width + 14, box.y + box.height / 2);

  await expect(findingRows(page).getByRole("checkbox")).toBeChecked();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(3);
});

test("a box is outlined in dashes in review, as every hidden place is, and solid once approved", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await drawBox(page, 1, [300, 300, 360, 340], "Redacted");
  await expect(page.locator("#mark-1")).toHaveCSS("border-top-style", "dashed");
  await approve(page, /1 value hidden/);
  await expect(page.locator("#mark-1")).toHaveCSS("border-top-style", "solid");
});

test("a click on a selected found value's cross leaves no edge handles or outline on the page", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click(throughSurface);
  await expect(page.getByRole("slider")).toHaveCount(6);
  await page.getByRole("button", { name: `Remove ${account}`, exact: true }).first().click(throughSurface);
  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect(page.locator("#page-1 [data-edges]")).toHaveCount(0);
});

test("a click away from the found values unselects the selected one, on the page and beside it; a press on its edge handle does not", async ({ page }) => {
  await accountReview(page);
  const handles = page.getByRole("slider");
  const link = findingRows(page).getByRole("link", { name: account, exact: true });
  await foundAt(page, 0).click(throughSurface);
  await page.getByRole("slider", { name: "End of the finding, place 1 of 3", exact: true }).click();
  await expect(handles).toHaveCount(6);
  await expect(link).toHaveAttribute("aria-current", "true");

  await page.mouse.click(...(await toScreen(page, 1, 400, 500)));
  await expect(handles).toHaveCount(0);
  await expect(link).not.toHaveAttribute("aria-current");
  await expect(findingRows(page).getByRole("checkbox")).toBeChecked();

  await foundAt(page, 0).click(throughSurface);
  await expect(handles).toHaveCount(6);
  const pane = await page.locator("main").boundingBox();
  if (pane === null) throw new Error("The pages pane is not on screen");
  await page.mouse.click(pane.x + 4, pane.y + pane.height / 2);
  await expect(handles).toHaveCount(0);
});

/** How far the top of `row` is from the foot of the line at the top of the list it scrolls in, which says where in the list it is, in CSS pixels. */
const fromListTop = (row: Locator) =>
  row.evaluate((element) => {
    let list = element.parentElement;
    while (list !== null && getComputedStyle(list).overflowY !== "auto") list = list.parentElement;
    return Math.abs(element.getBoundingClientRect().top - (list?.querySelector("[data-where-line]")?.getBoundingClientRect().bottom ?? Number.NaN));
  });

test("a click on a found value, and on a mark, scrolls its row to the top of its panel, also when the row was in view or its group folded", async ({ page }) => {
  await openApp(page);
  // 300 card numbers on page 2, six to a line.
  await openPdf(page, fixturePath("fixtures/auto-shapes.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).not.toHaveCount(0);
  const found = page.locator("#page-2 [data-finding]");
  await page.locator("#page-2").scrollIntoViewIfNeeded();
  await found.nth(40).click(throughSurface);
  const chosen = findingRows(page).filter({ has: page.locator("[aria-current]") });
  await expect(chosen).toHaveCount(1);
  await expect.poll(() => fromListTop(chosen)).toBeLessThanOrEqual(1.5);
  // The next one's row is in view already, below the first.
  await found.nth(41).click(throughSurface);
  await expect.poll(() => fromListTop(chosen)).toBeLessThanOrEqual(1.5);
  // The same one again, its group folded since.
  await valuesPanel(page).getByRole("button", { name: /^Payment card · / }).click();
  await expect(chosen).toHaveCount(0);
  await found.nth(41).click(throughSurface);
  await expect.poll(() => fromListTop(chosen)).toBeLessThanOrEqual(1.5);

  await settle(page);
  const card = page.locator("#page-2 [id^='mark-']").nth(60);
  await marksPanel(page).getByRole("button", { name: /^Payment card · / }).click();
  await expect(marksPanel(page).getByRole("listitem")).toHaveCount(0);
  const at = await card.boundingBox();
  if (at === null) throw new Error("The card is not on screen");
  const tinted = marksPanel(page).locator("li.bg-mark-wash");
  for (const folded of [true, false]) {
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.move(0, 0);
    await expect(tinted).toHaveCount(1);
    await expect.poll(() => fromListTop(tinted)).toBeLessThanOrEqual(1.5);
    // Then the same one again, its group folded since.
    if (folded) await marksPanel(page).getByRole("button", { name: /^Payment card · / }).click();
  }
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

/** The middle of the found value's `place`th place on page 1. */
async function middleOfFound(page: Page, place: number): Promise<[number, number]> {
  await foundAt(page, place).scrollIntoViewIfNeeded();
  return middleOf(foundAt(page, place));
}

const picker = (page: Page) => page.getByRole("combobox", { name: "Type for this mark" });

test("with Select text, a drag that starts on a found value, and a double-click on one, select it and mark nothing", async ({ page }) => {
  await accountReview(page);
  const link = findingRows(page).getByRole("link", { name: account, exact: true });
  const [x, y] = await middleOfFound(page, 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 30, { steps: 5 });
  await page.mouse.up();
  await expect(link).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toContainText("Place 2 of 3");
  await expect(page.getByRole("slider")).toHaveCount(6);
  await expect(picker(page)).toHaveCount(0);

  await page.mouse.click(...(await toScreen(page, 1, 400, 500)));
  await expect(link).not.toHaveAttribute("aria-current");
  await page.mouse.dblclick(...(await middleOfFound(page, 2)));
  await expect(findingRows(page)).toContainText("Place 3 of 3");
  await expect(picker(page)).toHaveCount(0);
  await expect(findingRows(page).getByRole("checkbox")).toBeChecked();
});

test("with Select text, a drag from outside a found value over it marks it", async ({ page }) => {
  await accountReview(page);
  // From "Ref", before the third place, to its end.
  await selectText(page, 1, [72, 139.1, 151, 155.6]);
  await pickType(page, "Person");
  await expectMarks(page, 1);
});

test("with Draw box, a box can start on a found value and on its cross, and a click on the value selects it", async ({ page }) => {
  await accountReview(page);
  await page.getByRole("button", { name: "Draw box" }).click();
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true }).first();
  await foundAt(page, 0).hover(throughSurface);
  await expect(untick).toHaveCSS("opacity", "1");
  for (const from of [await middleOf(untick), await middleOfFound(page, 0)]) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + 60, from[1] + 60, { steps: 5 });
    await page.mouse.up();
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker(page)).toHaveCount(0);
    await expect(findingRows(page).getByRole("checkbox")).toBeChecked();
    await expect(findingRows(page).getByRole("link", { name: account, exact: true })).not.toHaveAttribute("aria-current");
  }
  await foundAt(page, 0).click(throughSurface);
  await expect(findingRows(page).getByRole("link", { name: account, exact: true })).toHaveAttribute("aria-current", "true");
});

test("with Select text, a drag that starts on a found value's cross selects text; a click that moves a pixel or two presses it, and a double-click chooses no word", async ({ page }) => {
  await accountReview(page);
  const untick = page.getByRole("button", { name: `Remove ${account}`, exact: true });
  const tick = findingRows(page).getByRole("checkbox");
  // The third place's cross, over the end of the line above it.
  const overCross = async (): Promise<[number, number]> => {
    await foundAt(page, 2).hover(throughSurface);
    await expect(untick.last()).toHaveCSS("opacity", "1");
    const at = await middleOf(untick.last());
    await page.mouse.move(...at);
    return at;
  };
  let [x, y] = await overCross();
  await page.mouse.down();
  await page.mouse.move(x + 70, y, { steps: 5 });
  await page.mouse.up();
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tick).toBeChecked();

  [x, y] = await overCross();
  await expect(page.getByRole("application", { name: /^Page 1, / })).toHaveCSS("cursor", "pointer");
  await page.mouse.down();
  await page.mouse.move(x + 2, y);
  await page.mouse.up();
  await expect(findingRows(page)).toHaveCount(0);
  await expect(picker(page)).toHaveCount(0);

  await messageWith(page, "Removed").getByRole("button", { name: "Undo" }).click();
  await page.mouse.dblclick(...(await overCross()));
  await expect(findingRows(page)).toHaveCount(0);
  await expect(picker(page)).toHaveCount(0);
});

test("of a mark and a found value over each other the smaller counts, and one thing is selected at a time", async ({ page }) => {
  await accountReview(page);
  // A box over the whole first line, with the found value inside it.
  await drawBox(page, 1, [60, 70, 400, 100], "Redacted");
  const found = findingRows(page).getByRole("link", { name: account, exact: true });
  // An item's row, tinted while its mark is selected and nothing points at it.
  const boxTint = () => background(marks(page).filter({ hasText: "Box" }));
  await page.mouse.click(...(await middleOfFound(page, 0)));
  await expect(found).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("slider")).toHaveCount(6);
  await expect.poll(boxTint).toBe(NOTHING);

  await page.mouse.click(...(await toScreen(page, 1, 350, 85)));
  await page.mouse.move(0, 0);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect.poll(boxTint).not.toBe(NOTHING);
  await expect(found).not.toHaveAttribute("aria-current");

  await found.click();
  await expect(page.getByRole("slider")).toHaveCount(6);
  await expect.poll(boxTint).toBe(NOTHING);
  await valuesPanel(page).getByRole("link", { name: "Box" }).click();
  await page.mouse.move(0, 0);
  await expect(page.getByRole("slider")).toHaveCount(0);

  // A click on neither lets go of both.
  await page.mouse.click(...(await toScreen(page, 1, 400, 500)));
  await page.mouse.move(0, 0);
  await expect.poll(boxTint).toBe(NOTHING);
  await expect(found).not.toHaveAttribute("aria-current");
});

test("while a cleaned file is made a found value can be selected and removed on the page, and text can be marked", async ({ page }) => {
  await delayApplied(page, 3000);
  await accountReview(page);
  await eyeButton(page).click();
  await expect(notifications(page)).toContainText("Making and checking");
  await foundAt(page, 0).click(throughSurface);
  await expect(findingRows(page).getByRole("link", { name: account, exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: `Remove ${account}`, exact: true }).first().click(throughSurface);
  await expect(findingRows(page)).toHaveCount(0);
  await markText(page, 1, [72, 139.1, 90.7, 155.6], "Redacted");
  await expectMarks(page, 1);
  // The file made meanwhile is without the mark, so it is made again and then shown.
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  await expect(notifications(page)).toContainText("Checked: no text is left under the mark");
});

test("a type being typed for a new mark as the cleaned file lands is kept, and the cleaned pages show once it is picked", async ({ page }) => {
  await delayApplied(page, 2000);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await pastAuto(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await eyeButton(page).click();
  await selectText(page, 1, janeRoe);
  await picker(page).fill("Pers");
  await expect(notifications(page)).toContainText("Checked: nothing is marked");
  await expect(picker(page)).toHaveValue("Pers");
  await expect(picker(page)).toBeFocused();
  await picker(page).press("Enter");
  await expect(marksPanel(page).getByRole("listitem")).toContainText("Person");
  // That file is without the mark: the original pages stay until the next one is made.
  await expect(notifications(page)).toContainText("Making and checking");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false", { timeout: 0 });
  await expect(page.getByRole("application", { name: /^Page 1, / })).toHaveCount(1, { timeout: 0 });
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
  await expect(notifications(page)).toContainText("Checked: no text is left under the mark");
});

test("once the PDF worker has stopped, a found value can still be selected and removed on the page", async ({ page }) => {
  await stopWorkerAfter(page);
  await accountReview(page);
  await addDocuments(page, twoPagePdf);
  await expect(notAdded(page, "1 file not added")).toBeVisible();
  await foundAt(page, 0).click(throughSurface);
  await expect(findingRows(page).getByRole("link", { name: account, exact: true })).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: `Remove ${account}`, exact: true }).first().click(throughSurface);
  await expect(findingRows(page)).toHaveCount(0);
});
