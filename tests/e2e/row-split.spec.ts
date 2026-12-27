// A row says what it hides (docs/designs/phased-workbench.md, section 5): as an edge moves, its text
// follows; let go, the row splits where its places read differently, or joins the row that reads
// so already. By mouse and by key, for found values and marks alike. A move at one place leaves no
// other readable. Every file is judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { approveAndDownload, downloadIn, fixturePath, marks, markText, newVersion, saved, toScreen, valuesPanel } from "./app";
import { findingRows, runButton } from "./auto";
import { test } from "./coverage";
import { linkOf, lostOnly, person, redoButton, regions, rowOf, rows, runOn, statement, statementHits, undoButton } from "./shapes";
import { placesOf, wordPlaces } from "./places";

const names = fixturePath("fixtures/merge-names.pdf");
// The patterns every run looks for find the card number on the last page.
const card = "4111 1111 1111 1111: 1 place";
const [clerk, whole] = ["MEERA K", "MEERA K. S."] as const;

const edge = (page: Page, which: "Start" | "End", at = 1): Locator => page.getByRole("slider", { name: new RegExp(`^${which} of the (mark|finding), place ${at} of`) });

/** Drags the edge `which` of the row's place `at` to the letter that ends, or starts, `text` at its `nth` place; without letting go when `holds`. */
async function drag(page: Page, which: "Start" | "End", at: number, file: string, text: string, nth = 0, holds = false): Promise<void> {
  const to = wordPlaces(file, text)[nth];
  const from = await edge(page, which, at).boundingBox();
  if (to === undefined || from === null) throw new Error(`No ${text}`);
  const [x0, y0, x1, y1] = to.box;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...(await toScreen(page, to.page, which === "End" ? x1 - 2 : x0 + 2, (y0 + y1) / 2)), { steps: 6 });
  if (!holds) await page.mouse.up();
}

const person1 = (list: readonly string[]) => list.filter((row) => row.startsWith("MEERA"));

test("the owner's example, by mouse: only the row's text follows the drag; let go, the row splits in two, the new one right under it", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await linkOf(page, clerk).click();
  await expect(rowOf(page, clerk)).toContainText("3 places");
  await drag(page, "End", 1, statement, whole, 0, true);
  // Nothing but the text has changed yet, and the value's cross is away.
  await expect(rowOf(page, whole)).toContainText("3 places");
  await expect(page.getByRole("button", { name: `Remove ${clerk}`, exact: true }).first()).toHaveCSS("opacity", "0");
  await page.mouse.up();
  await expect.poll(async () => person1(await rows(page))).toEqual([`${whole}: 2 places`, `${clerk}: 1 place`]);
  const all = await rows(page);
  expect(all.indexOf(`${clerk}: 1 place`) - all.indexOf(`${whole}: 2 places`)).toBe(1);
  await expect(valuesPanel(page)).not.toContainText("Edges moved");
  await expect(edge(page, "End")).toBeFocused();
  // The selected row's places are two now, each with its handles.
  await expect(page.getByRole("slider", { name: /^End of the mark/ })).toHaveCount(2);

  await undoButton(page).click();
  await expect.poll(async () => person1(await rows(page))).toEqual([`${clerk}: 3 places`]);
  await expect(linkOf(page, clerk)).toHaveAttribute("aria-current", "true");
  await redoButton(page).click();
  await expect.poll(async () => person1(await rows(page))).toEqual([`${whole}: 2 places`, `${clerk}: 1 place`]);

  // Dragged back, the two rows are one again.
  await drag(page, "End", 1, statement, clerk);
  await expect.poll(async () => person1(await rows(page))).toEqual([`${clerk}: 3 places`]);
  await undoButton(page).click();
  const gone = Object.values(statementHits).flat().flatMap(({ text }) => regions(statement, text));
  await lostOnly(statement, await approveAndDownload(page), [...gone, ...regions(statement, whole)]);
});

test("by arrow key the text follows each press, and the rows change half a second after the last; a click or Undo settles them at once; it is one step", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await linkOf(page, clerk).click();
  await edge(page, "End").focus();
  // Over ". S." one sign at a time.
  await page.keyboard.press("ArrowRight");
  await expect(rowOf(page, "MEERA K.")).toContainText("3 places");
  await page.keyboard.press("ArrowRight");
  await expect(rowOf(page, "MEERA K. S")).toContainText("3 places");
  await page.keyboard.press("ArrowRight");
  await expect(rowOf(page, whole)).toContainText("3 places");
  await expect.poll(async () => person1(await rows(page))).toEqual([`${whole}: 2 places`, `${clerk}: 1 place`]);
  await expect(edge(page, "End")).toBeFocused();
  await expect(edge(page, "End")).toHaveAttribute("aria-valuetext", whole);

  // Back, and on: presses after a pause are still the same step.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => person1(await rows(page))).toEqual(["MEERA K. S: 2 places", `${clerk}: 1 place`]);
  await undoButton(page).click();
  await expect.poll(async () => person1(await rows(page))).toEqual([`${clerk}: 3 places`]);
  await expect(undoButton(page)).toBeDisabled();

  await edge(page, "End").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(rowOf(page, "MEERA")).toContainText("3 places");
  // Undo by key, within the half second: the move is made, and taken back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => person1(await rows(page))).toEqual([`${clerk}: 3 places`]);
  await expect(redoButton(page)).toHaveAttribute("title", `Redo: edges of ${clerk}`);
  await edge(page, "End").focus();
  await page.keyboard.press("ArrowLeft");
  await rowOf(page, "Leela").getByRole("checkbox").first().uncheck();
  await expect.poll(async () => person1(await rows(page))).toEqual(["MEERA: 3 places"]);

  // Tab goes on to the next handle though the rows change as it does.
  await linkOf(page, "MEERA").click();
  await edge(page, "Start").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await expect(rowOf(page, "EERA")).toContainText("3 places");
  await expect(edge(page, "End")).toBeFocused();
});

test("a value shortened to another row's text joins that row, whose type and ticks stay (a fault left in slice 6)", async ({ page }) => {
  await runOn(page, [statement], { 0: [person("Dev Malhotra")], 1: [{ ...person("Dev"), identifier: "company", label: "company" }] });
  await rowOf(page, "Dev").getByRole("checkbox").first().uncheck();
  await linkOf(page, "Dev Malhotra").click();
  await drag(page, "End", 1, statement, "Dev");
  await expect(rowOf(page, "Dev Malhotra")).toHaveCount(0);
  // Two places it had: alone on page 2, and inside the longer name, which is the one moved.
  await expect(rowOf(page, "Dev")).toContainText("1 of 2 places");
  await expect(valuesPanel(page)).toContainText("Company · 1");
  await expect(linkOf(page, "Dev")).toHaveAttribute("aria-current", "true");
  await lostOnly(statement, await approveAndDownload(page), regions(statement, "Dev", 0));
});

test("a mark made by hand takes in a word, and one from an earlier version is shortened, as any found value", async ({ page }) => {
  await runOn(page, [statement], { 0: [person("Dev Malhotra")] });
  const [bank] = wordPlaces(statement, "Harbour");
  if (bank === undefined) throw new Error("No Harbour");
  await markText(page, bank.page, bank.box, "Company");
  await linkOf(page, "Harbour").click();
  await drag(page, "End", 1, statement, "Harbour Bank");
  await expect(rowOf(page, "Harbour Bank")).toContainText("1 place");
  await approveAndDownload(page);
  await newVersion(page);
  await linkOf(page, "Dev Malhotra").click();
  await drag(page, "End", 1, statement, "Dev");
  // "Dev" had no row, so its other place joins, and the row is not new: no run found it.
  await expect(rowOf(page, "Dev")).toContainText("2 places");
  await expect(rowOf(page, "Dev")).not.toContainText("New");
  await expect(findingRows(page)).toHaveCount(0);
  await lostOnly(statement, await approveAndDownload(page), [...regions(statement, "Harbour Bank"), ...regions(statement, "Dev")]);
});

test("an edge dragged too far at one place leaves the others hidden, and brings them along when it comes back; ticks go with their places", async ({ page }) => {
  await runOn(page, [names], { 0: [person("Shams")] });
  await linkOf(page, "Shams").click();
  await drag(page, "End", 1, names, "Shams Hasan Rizvi, of 14 Park Road");
  await expect.poll(() => rows(page)).toEqual([card, "Shams Hasan Rizvi, of 14 Park Road: 1 place", "Shams: 2 places"]);
  await drag(page, "End", 1, names, "Shams Hasan Rizvi");
  await expect.poll(() => rows(page)).toEqual([card, "Shams Hasan Rizvi: 2 places", "Shams: 1 place"]);

  // One of the row's two places unticked: the place keeps its tick through a join and a split.
  await rowOf(page, "Shams Hasan Rizvi").getByRole("button", { name: /places of Shams Hasan Rizvi/ }).click();
  await rowOf(page, "Shams Hasan Rizvi").getByRole("checkbox", { name: /Place 2/ }).uncheck();
  await linkOf(page, "Shams Hasan Rizvi").click();
  await drag(page, "End", 1, names, "Shams");
  await expect(rowOf(page, "Shams")).toContainText("2 of 3 places");
  await drag(page, "End", 1, names, "Shams Hasan Rizvi");
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("1 of 2 places");
  await saved(page);
  await page.reload();
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("1 of 2 places");
  // The third, on page 3, was never touched; page 2's stays readable.
  await lostOnly(names, await approveAndDownload(page), [...regions(names, "Shams Hasan Rizvi", 0), ...regions(names, "Shams", 2), ...regions(names, "4111 1111 1111 1111")]);
});

test("two quick moves that end on a repeated word count each place once (a fault left in slice 6)", async ({ page }) => {
  // "Will will pay" and more: the person's name, and the word.
  const lease = fixturePath("fixtures/will-lease.pdf");
  await runOn(page, [lease], {});
  const [first] = wordPlaces(lease, "Will");
  if (first === undefined) throw new Error("No Will");
  await markText(page, first.page, first.box, "Person");
  await linkOf(page, "Will").click();
  await expect(rowOf(page, "Will")).toContainText("11 places");
  await edge(page, "End").focus();
  for (const _ of "ill") await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  await edge(page, "End").focus();
  for (const _ of "ill") await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await expect(rowOf(page, "Will")).toContainText("11 places");
  await expect(marks(page)).toHaveCount(1);
});

test("the next run finds a shortened value whole again and lists it, ticked; a widened one it does not offer", async ({ page }) => {
  await runOn(page, [statement], { 0: [person("Dev Malhotra"), person(clerk)] });
  await linkOf(page, "Dev Malhotra").click();
  await drag(page, "End", 1, statement, "Dev");
  await linkOf(page, clerk).click();
  await drag(page, "End", 1, statement, whole);
  await expect(findingRows(page)).toHaveCount(0);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await expect(rowOf(page, "Dev Malhotra").getByRole("checkbox").first()).toBeChecked();
});

test("pseudonymised, a split row's texts are two values with a stand-in each", async ({ page }) => {
  await runOn(page, [statement], { 0: [person(clerk)] });
  await linkOf(page, clerk).click();
  await drag(page, "End", 1, statement, whole);
  await expect(rowOf(page, whole)).toContainText("2 places");
  const output = await downloadIn(page, "Pseudonymise");
  expect([placesOf(output, "PERSON_1").length, placesOf(output, "PERSON_2").length]).toEqual([1, 0]);
});
