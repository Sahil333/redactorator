// A marked value in review looks and moves as a found one (docs/designs/phased-workbench.md,
// section 3): it is outlined in dashes, and its edges move at each of its places. The files are
// judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { approve, approveAndDownload, dragText, fixturePath, marks, markText, newVersion, openApp, openPdf, pickType, valuesPanel } from "./app";
import { chooseProfile, openWithModel, runAuto } from "./auto";
import { test } from "./coverage";
import { judge, regionOf } from "./oracle";
import { wordPlaces } from "./places";

const mergeNames = fixturePath("fixtures/merge-names.pdf");
const lease = fixturePath("fixtures/will-lease.pdf");

const at = (input: string, text: string) => wordPlaces(input, text).map(({ page, box }) => regionOf(box, page));
const undo = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const edge = (page: Page, which: "Start" | "End", pageNumber: number): Locator => page.locator(`#page-${pageNumber}`).getByRole("slider", { name: new RegExp(`^${which} of the mark`) }).first();
/** What each place of the marked value selected hides, as its start handles tell a screen reader. */
const reads = (page: Page): Promise<(string | null)[]> => page.getByRole("slider", { name: /^Start of the mark/ }).evaluateAll((handles) => handles.map((each) => each.getAttribute("aria-valuetext")));

/** Opens `file` and marks the first `text` in it by hand, whose every place it then hides, `places` of them. */
async function marked(page: Page, file: string, text: string, places: number): Promise<void> {
  await openApp(page);
  await openPdf(page, file);
  const [first] = wordPlaces(file, text);
  if (first === undefined) throw new Error(`No ${text}`);
  await markText(page, first.page, first.box, "Person");
  await expect(marks(page)).toContainText(`${places} places`);
  await marks(page).getByRole("link", { name: text, exact: true }).click();
}

test("a value marked by hand is outlined in review as a found one is, and filled once approved", async ({ page }) => {
  await marked(page, mergeNames, "Shams", 3);
  // On page 2, so neither pointed at nor selected.
  const other = page.locator('#page-2 [id^="mark-"]').first();
  await expect(other).toHaveCSS("outline-style", "dashed");
  await expect(other).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await approve(page, /1 value hidden/);
  await expect(other).toHaveCSS("outline-style", "solid");
  await expect(other).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByRole("slider", { name: /of the mark/ })).toHaveCount(0);
});

test("an edge moved at one place of a marked value moves the others it fits; the rest stay hidden; it is one step of undo", async ({ page }) => {
  await marked(page, mergeNames, "Shams", 3);
  // Those of the pages read so far.
  await expect.poll(() => reads(page)).toEqual(expect.arrayContaining(["Shams", "Shams"]));
  await edge(page, "End", 1).focus();
  for (const _ of "HasanRizvi") await page.keyboard.press("ArrowRight");
  await expect(marks(page)).toHaveText([/^Shams Hasan Rizvi.*2 places/, /^Shams.*1 place/]);
  await expect.poll(() => reads(page)).toEqual(["Shams Hasan Rizvi", "Shams Hasan Rizvi"]);
  await expect(undo(page)).toHaveAccessibleDescription("edges of Shams");
  await undo(page).click();
  await expect(marks(page)).toHaveText([/^Shams.*3 places/]);
  await page.getByRole("banner").getByRole("button", { name: "Redo", exact: true }).click();
  await expect(marks(page)).toHaveText([/^Shams Hasan Rizvi.*2 places/, /^Shams.*1 place/]);

  const [, onTwo] = at(mergeNames, "Hasan Rizvi");
  if (onTwo === undefined) throw new Error("No second Hasan Rizvi");
  const gone = [...at(mergeNames, "Shams Hasan Rizvi"), ...at(mergeNames, "Shams"), onTwo];
  await judge(mergeNames, await approveAndDownload(page), [{ check: "glyphs-absent", regions: gone }, { check: "positions", words: [], exceptions: gone }, { check: "metadata" }]);
});

test("a value Auto found in an earlier version is outlined and its edges move in the next one", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: "Shams", identifier: "person", label: "person", strong: true }] } });
  await openPdf(page, mergeNames);
  await chooseProfile(page, []);
  await runAuto(page);
  await approve(page, /2 values hidden/);
  await newVersion(page);
  await marks(page).getByRole("link", { name: "Shams", exact: true }).click();
  await expect(page.locator('#page-2 [id^="mark-"]').first()).toHaveCSS("outline-style", "dashed");
  await edge(page, "End", 1).focus();
  for (const _ of "HasanRizvi") await page.keyboard.press("ArrowRight");
  await expect(marks(page).filter({ hasText: "Shams Hasan Rizvi" })).toContainText("2 places");
  // "Hasan Rizvi", at each of its two places: one text of the file that is hidden from now on.
  await approve(page, /1 newly hidden/);
});

test("letters passed on the way to a new edge leave nothing hidden: back at the value, its places alone are marked", async ({ page }) => {
  await marked(page, lease, "Will", 11);
  const end = edge(page, "End", 1);
  await end.focus();
  // "W" begins "Whitlock" and "were" too.
  for (const _ of "ill") await page.keyboard.press("ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuetext", "W");
  await expect(marks(page)).toHaveText([/^W.*15 places/]);
  for (const _ of "ill") await page.keyboard.press("ArrowRight");
  await expect(marks(page)).toHaveText([/^Will.*11 places/]);
  await undo(page).click();
  await expect(marks(page)).toHaveText([/^Will.*11 places/]);
  await expect(undo(page)).toHaveAccessibleDescription("mark Will");
});

test("an edge dragged with the pointer sets where it is let go, and the value's cross hides meanwhile", async ({ page }) => {
  await marked(page, mergeNames, "Shams", 3);
  const cross = page.getByRole("button", { name: "Remove Shams", exact: true }).first();
  await expect(cross).toHaveCSS("opacity", "1");
  const from = await edge(page, "End", 1).boundingBox();
  const [to] = wordPlaces(mergeNames, "Hasan Rizvi");
  const sheet = await page.locator("#page-1").boundingBox();
  if (from === null || to === undefined || sheet === null) throw new Error("Not on screen");
  const scale = sheet.width / Number(await page.locator("#page-1").getAttribute("data-points-wide"));
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(sheet.x + (to.box[2] - 2) * scale, from.y + from.height / 2, { steps: 6 });
  await expect(cross).toHaveCSS("opacity", "0");
  await page.mouse.up();
  await expect(marks(page)).toHaveText([/^Shams Hasan Rizvi.*2 places/, /^Shams.*1 place/]);
  await expect(valuesPanel(page).getByRole("heading", { name: "Values" })).toBeVisible();
});

for (const found of ["Shams Hasan Rizvi", "Shams Hasan"]) test(`an Only this mark moved onto what Auto found as ${found} leaves that value's other places hidden`, async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: found, identifier: "address", label: "address", strong: true }] } });
  await openPdf(page, mergeNames);
  await chooseProfile(page, []);
  const [first] = wordPlaces(mergeNames, "Shams");
  if (first === undefined) throw new Error("No Shams");
  await dragText(page, first.page, first.box);
  await page.getByRole("button", { name: "Only this" }).click();
  await pickType(page, "Person");
  await runAuto(page);
  if (found === "Shams Hasan") {
    await valuesPanel(page).locator('[data-row="shams hasan"]').getByRole("link").first().click();
    await page.getByRole("slider", { name: /^End of the finding, place 1/ }).focus();
    for (const _ of "Rizvi") await page.keyboard.press("ArrowRight");
  }
  await valuesPanel(page).locator('[data-row="shams"]').getByRole("link").first().click();
  await edge(page, "End", 1).focus();
  for (const _ of "HasanRizvi") await page.keyboard.press("ArrowRight");
  // One row, with the type and the places Auto gave it.
  if (found === "Shams Hasan Rizvi") await expect(valuesPanel(page).locator('[data-row="shams hasan rizvi"]')).toContainText("Address · 2 places");
  const [, onTwo] = at(mergeNames, "Hasan Rizvi");
  if (onTwo === undefined) throw new Error("No second Hasan Rizvi");
  await judge(mergeNames, await approveAndDownload(page), [{ check: "glyphs-absent", regions: [...at(mergeNames, "Shams Hasan Rizvi"), onTwo] }]);
});

test("a handle keeps the keyboard at any place of the value, over a comma too; a value left visible can be moved as well", async ({ page }) => {
  await marked(page, mergeNames, "Shams", 3);
  const second = page.locator("#page-2").getByRole("slider", { name: /^End of the mark/ });
  await second.focus();
  for (const _ of "HasanRizvi") await page.keyboard.press("ArrowRight");
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("aria-valuetext", /Rizvi$/);
  await expect(marks(page)).toHaveText([/^Shams Hasan Rizvi.*2 places/, /^Shams.*1 place/]);
  await edge(page, "End", 1).focus();
  for (const _ of ",o") await page.keyboard.press("ArrowRight");
  await expect(edge(page, "End", 1)).toHaveAttribute("aria-valuetext", "Shams Hasan Rizvi, o");
  await valuesPanel(page).getByRole("checkbox", { name: "Hide every value" }).uncheck();
  await expect(edge(page, "End", 1)).toBeVisible();
});
