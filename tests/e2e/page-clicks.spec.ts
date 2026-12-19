// A click on a mark or a found value on its page highlights its row in the panel and brings the row
// into view; the cross on its corner removes the mark's value, or unticks the found value, at every
// place, as its row does, and an unticked value leaves the page; by keyboard, Tab reaches each cross,
// which highlights its row too (owner's feedback of 2026-12-19, items 5 and 7, and the fixes after
// it; docs/designs/panels-and-page.md, sections 5 and 7).
import { expect, type Locator, type Page } from "@playwright/test";
import { aJaneRoe, approve, dear, drawBox, fixturePath, janeRoe, letterA, letterB, markText, oneWordPdf, openApp, openPdf, selectText, show, tabTo, toScreen, type PointBox } from "./app";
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

/** The middle of `cross` on screen, where the pointer presses it: the page under it takes the pointer for it. */
async function middleOf(cross: Locator): Promise<[number, number]> {
  const box = await cross.boundingBox();
  if (box === null) throw new Error("The cross is not on screen");
  return [box.x + box.width / 2, box.y + box.height / 2];
}

test("the cross over a mark shows while it is pointed at, and a click on it removes its value at every place, as its row's remove button does", async ({ page }) => {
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

  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(cross).toHaveCount(0);
});

/** The cross's circle, in its outline's colour, inside the wider area that takes its clicks. */
const circle = (cross: Locator) => cross.locator("[data-badge]");
const RED = "rgb(179, 38, 30)";
const BLUE = "rgb(44, 90, 133)";

/** Where the cross sits beside `outlined`: how far its circle's left side and its area's are from the box's right side, and how far the circle's middle is from the box's middle, up or down. */
async function besideEnd(cross: Locator, outlined: Locator): Promise<{ readonly circle: number; readonly area: number; readonly level: number }> {
  const [badge, area, box] = await Promise.all([circle(cross).boundingBox(), cross.boundingBox(), outlined.boundingBox()]);
  if (badge === null || area === null || box === null) throw new Error("The cross or its box is not on screen");
  const end = box.x + box.width;
  return { circle: badge.x - end, area: area.x - end, level: badge.y + badge.height / 2 - (box.y + box.height / 2) };
}

/** The cross is past where an end edge handle takes the pointer (5 px), level with the box's middle. */
async function expectBesideEnd(cross: Locator, outlined: Locator): Promise<void> {
  const at = await besideEnd(cross, outlined);
  expect(at.area).toBeGreaterThanOrEqual(5 - 0.5);
  expect(Math.abs(at.circle - 6)).toBeLessThanOrEqual(1);
  expect(Math.abs(at.level)).toBeLessThanOrEqual(1);
}

test("a mark's cross is a small circle in its outline's colour beside the box's end, with a 24-pixel area that takes its click", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const mark = page.locator("#page-1 [id^='mark-']").filter({ hasText: "Person" });
  await expectBesideEnd(cross, mark);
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
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
});

test("the cross of a new mark, which another document's approval brought, is blue as its outline is", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, /hides 2 places in letter-b\.pdf/);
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

  await marksPanel(page).getByRole("button", { name: "Remove mark Jane Roe on page 1" }).focus();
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
  await expect(marksPanel(page).getByRole("listitem")).toHaveCount(0);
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

  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("a double-click on a mark's cross removes the mark and marks no word under the cross", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  await page.mouse.move(...(await middleOf(cross)));
  await page.mouse.dblclick(...(await middleOf(cross)));

  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("zoomed out, with Draw box, a press on a cross that moves a pixel or two draws no box", async ({ page }) => {
  await twoMarks(page);
  const zoom = page.getByRole("group", { name: "Zoom" });
  const percent = async () => Number.parseInt((await zoom.getByText(/^\d+%$/).textContent()) ?? "", 10);
  while ((await percent()) > 50) await zoom.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("button", { name: "Draw box" }).click();
  // Away from "Dear" first, past the moment its cross lingers: zoomed out, the cross beside it covers "Jane".
  await page.mouse.move(...(await toScreen(page, 1, 400, 500)));
  await page.waitForTimeout(600);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const [x, y] = await middleOf(cross);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 2);
  await page.mouse.up();

  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
});

test("the cross stays a moment after the pointer leaves its mark, so the pointer can reach it over the page", async ({ page }) => {
  await twoMarks(page);
  await page.mouse.move(...(await toScreen(page, 1, ...centre(janeRoe))));
  const cross = page.getByRole("button", { name: "Remove Jane Roe", exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  // From the middle of the mark to the cross, which sits above the mark's end: the path leaves the mark first.
  await page.mouse.move(...(await middleOf(cross)), { steps: 4 });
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

test("the cross beside a found value unticks its row, every place of it, and the value leaves the page until its row ticks it again", async ({ page }) => {
  await accountReview(page);
  const tick = findingRows(page).getByRole("checkbox");
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true });
  await expect(untick).toHaveCount(3);
  await expect(untick.first()).toHaveCSS("opacity", "0");

  await foundAt(page, 0).hover();
  await expect(untick.first()).toHaveCSS("opacity", "1");
  await expect(circle(untick.first())).toHaveCSS("background-color", RED);
  await expectBesideEnd(untick.first(), foundAt(page, 0));
  await untick.first().click();
  await expect(tick).not.toBeChecked();
  // No outline, no cross and nothing to click: an unticked value is not on the page.
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await expect(page.locator("#page-1 [data-place-cross]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Tick ${account}`, exact: true })).toHaveCount(0);

  await tick.check();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(3);
  await expect(untick).toHaveCount(3);
  // Back with nothing pointing at it, its crosses stay hidden.
  for (const each of await untick.all()) await expect(each).toHaveCSS("opacity", "0");
});

test("a selected found value shows its cross past its end edge handle: a drag anywhere on the handle moves the edge, a click on the cross unticks", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click();
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true }).first();
  const end = page.getByRole("slider", { name: "End of the finding, place 1 of 3", exact: true });
  await expect(end).toBeVisible();
  await expect(untick).toHaveCSS("opacity", "1");
  const [handle, area] = await Promise.all([end.boundingBox(), untick.boundingBox()]);
  if (handle === null || area === null) throw new Error("The end handle or the cross is not on screen");
  expect(area.x).toBeGreaterThanOrEqual(handle.x + handle.width - 0.5);

  // From the top of the end handle, by the cross, to the middle of the letter before the last.
  const letter = (await foundAt(page, 0).boundingBox())?.width ?? 0;
  await page.mouse.move(handle.x + handle.width - 1, handle.y + 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - (letter / 9) * 1.5, handle.y + 4, { steps: 4 });
  await page.mouse.up();
  await expect(end).toHaveAttribute("aria-valuetext", "7788 221");
  await expect(findingRows(page).getByRole("checkbox")).toBeChecked();

  await untick.click();
  await expect(findingRows(page).getByRole("checkbox")).not.toBeChecked();
});

test("a selected found value's cross hides while an edge is dragged, until the release", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click();
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true }).first();
  const end = page.getByRole("slider", { name: "End of the finding, place 1 of 3", exact: true });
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
  await foundAt(page, 0).click();
  await page.mouse.move(0, 0);
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true }).first();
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

test("an unticked finding's row, selected, shows its edge handles on the page, and nothing else of it", async ({ page }) => {
  await accountReview(page);
  await findingRows(page).getByRole("checkbox").uncheck();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await findingRows(page).getByRole("link", { name: account, exact: true }).click();
  await expect(page.getByRole("slider", { name: "Start of the finding, place 1 of 3", exact: true })).toBeVisible();
  await expect(page.locator("#page-1 [data-finding]")).toHaveCount(0);
  await expect(page.locator("#page-1 [data-place-cross]")).toHaveCount(0);
});

test("a found value unticked from its row under the pointer, which then moves away, comes back ticked with its crosses hidden", async ({ page }) => {
  await accountReview(page);
  const tick = findingRows(page).getByRole("checkbox");
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true });
  await foundAt(page, 0).hover();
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

test("a found value picked to merge has a blue cross, as its outline is", async ({ page }) => {
  await accountReview(page);
  await foundAt(page, 0).click({ modifiers: ["ControlOrMeta"] });
  await expect(foundAt(page, 0)).toHaveAttribute("data-picked");
  await foundAt(page, 0).hover();
  const untick = page.getByRole("button", { name: `Untick ${account}`, exact: true }).first();
  await expect(untick).toHaveCSS("opacity", "1");
  await expect(circle(untick)).toHaveCSS("background-color", BLUE);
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
  // The cross is gone with its value, so focus goes to the row's tick, which ticks it again.
  await expect(findingRows(page).getByRole("checkbox")).not.toBeChecked();
  await expect(findingRows(page).getByRole("checkbox")).toBeFocused();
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
