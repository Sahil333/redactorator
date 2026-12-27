// The cross on the page (docs/designs/phased-workbench.md, section 3, "A removed value"): one click
// takes a value off the list at every place of it, a message offers Undo and "Only here", and the
// list's "Removed" section brings it back. A removed value holds through a reload, a new version,
// Discard draft and an update of the app; the next run of Auto offers it again, unticked; and it
// answers another document's question about it. Every approved file is judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import {
  approve, asks, documentId, downloadVersionFile, drawBox, firstProject, fixturePath, inExplorer, markText, messageWith, newVersion, phaseBand, proposalGate, saved, setMode, show, storeUnderOlderReader, valueRows, valuesPanel,
} from "./app";
import { nothingNewText, runButton, throughSurface } from "./auto";
import { test } from "./coverage";
import { judge } from "./oracle";
import { wordPlaces } from "./places";
import { clickPlace, linkOf, lostOnly, merge, person, placeOn, redoButton, regions, rowOf, runOn, statement, statementHits, undoButton } from "./shapes";

const [form, letter] = [fixturePath("fixtures/spelled-form.pdf"), fixturePath("fixtures/spelled-letter.pdf")];
const [full, misread, other] = ["NORA OKAFOR", "NORA 0KAFOR", "Tomas Berg"] as const;

const formRun = (page: Page, files: readonly [string, ...string[]] = [form]): Promise<void> => runOn(page, files, { 0: [person(full), person(other)], 1: [person(misread)] });

/** The cross of the place of `text` numbered `nth`, shown by pointing at the place. */
async function crossAt(page: Page, file: string, text: string, nth = 0): Promise<Locator> {
  const { at } = await placeOn(page, file, text, nth);
  await at.hover(throughSurface);
  const cross = page.getByRole("button", { name: `Remove ${text}`, exact: true }).nth(nth);
  await expect(cross).toHaveCSS("opacity", "1");
  return cross;
}

async function cross(page: Page, file: string, text: string, nth = 0): Promise<void> {
  await (await crossAt(page, file, text, nth)).click(throughSurface);
}

const removedList = (page: Page): Locator => valuesPanel(page).getByRole("region", { name: "Removed", exact: true });
const openRemoved = (page: Page): Promise<void> => removedList(page).getByRole("button", { name: /^Removed · \d+$/ }).click();
const bringBack = (page: Page, name: string): Promise<void> => removedList(page).getByRole("button", { name: `Bring back ${name}`, exact: true }).click();
const said = (page: Page, text: string): Locator => messageWith(page, `Removed “${text}”`);

async function discardDraft(page: Page): Promise<void> {
  await phaseBand(page).getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard draft" }).click();
}

test("the cross removes a value at every place, found or marked by hand; the message's Undo takes it back, and Only here removes that place alone", async ({ page }) => {
  await formRun(page);
  const [agree] = wordPlaces(form, "agree");
  if (agree === undefined) throw new Error("No such word");
  await markText(page, 1, agree.box, "Other");
  await expect(valueRows(page)).toHaveCount(4);

  await cross(page, form, "agree");
  await expect(rowOf(page, "agree")).toHaveCount(0);
  await expect(said(page, "agree")).toBeVisible();
  // A place that stands alone has no "Only here".
  await expect(said(page, "agree").getByRole("button", { name: "Only here" })).toHaveCount(0);

  await cross(page, form, full, 1);
  await expect(rowOf(page, full)).toHaveCount(0);
  await expect(said(page, full)).toContainText(`Removed “${full}”, 3 places`);
  // The message is the last step's: the one before it is gone, and Undo takes back this one alone.
  await expect(said(page, "agree")).toHaveCount(0);
  await said(page, full).getByRole("button", { name: "Undo" }).click();
  await expect(rowOf(page, full)).toContainText("3 places");
  await expect(rowOf(page, "agree")).toHaveCount(0);

  await cross(page, form, full, 1);
  await said(page, full).getByRole("button", { name: "Only here" }).click();
  await expect(rowOf(page, full)).toContainText("2 places");
  await expect(said(page, full)).toContainText("1 place");
  // It took the place of the removal: one Undo gives all three.
  await undoButton(page).click();
  await expect(rowOf(page, full)).toContainText("3 places");
  await redoButton(page).click();
  await expect(rowOf(page, full)).toContainText("2 places");

  await approve(page, /3 values hidden/);
  await expect(removedList(page)).toHaveCount(0);
  await lostOnly(form, await downloadVersionFile(page, "redacted"), [...regions(form, full, 0, 2), ...regions(form, misread), ...regions(form, other)]);
});

test("two quick crosses are a step each, and a message goes with the next step whatever it is", async ({ page }) => {
  await formRun(page);
  await cross(page, form, other);
  await cross(page, form, full);
  await expect(valueRows(page)).toHaveCount(1);
  await undoButton(page).click();
  await expect(rowOf(page, full)).toContainText("3 places");
  await expect(rowOf(page, other)).toHaveCount(0);
  await undoButton(page).click();
  await expect(rowOf(page, other)).toContainText("2 places");
  await expect(messageWith(page, "Removed “")).toHaveCount(0);

  await cross(page, form, other);
  await expect(said(page, other)).toBeVisible();
  await rowOf(page, full).getByRole("checkbox").first().uncheck();
  await expect(messageWith(page, "Removed “")).toHaveCount(0);
});

test("a removed value is listed at the end, holds through a reload, an update of the app, a new version and Discard draft, and comes back with its ticks", async ({ page }) => {
  await formRun(page);
  await cross(page, form, full);
  await cross(page, form, misread);
  await expect(removedList(page).getByRole("button", { name: "Removed · 2" })).toHaveAttribute("aria-expanded", "false");
  await openRemoved(page);
  await expect(removedList(page).getByRole("listitem")).toHaveText([/NORA OKAFOR3 places/, /NORA 0KAFOR1 place/]);

  await saved(page);
  await page.reload();
  await expect(rowOf(page, other)).toBeVisible();
  await expect(removedList(page)).toContainText("Removed · 2");
  await documentId(page, firstProject, "spelled-form.pdf");
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await expect(removedList(page)).toContainText("Removed · 2");
  await openRemoved(page);
  await bringBack(page, misread);
  await expect(removedList(page)).toContainText("Removed · 1");
  await expect(rowOf(page, misread).getByRole("checkbox").first()).toBeChecked();
  // One step, which Undo names.
  await expect(undoButton(page)).toHaveAttribute("title", `Undo: bring back ${misread}`);

  // Approved, it shows none; the next draft and a discarded one go by the version's list.
  await approve(page, undefined);
  await expect(removedList(page)).toHaveCount(0);
  await lostOnly(form, await downloadVersionFile(page, "redacted"), [...regions(form, misread), ...regions(form, other)]);
  await newVersion(page);
  await expect(removedList(page)).toContainText("Removed · 1");
  await openRemoved(page);
  await bringBack(page, full);
  await expect(rowOf(page, full)).toContainText("3 places");
  await expect(removedList(page)).toHaveCount(0);
  await discardDraft(page);
  await newVersion(page);
  await expect(removedList(page)).toContainText("Removed · 1");
});

test("the next run offers a removed value again, unticked, and still says that it found nothing new; a place removed alone comes back in its row", async ({ page }) => {
  await formRun(page);
  await cross(page, form, other);
  await cross(page, form, full);
  await said(page, full).getByRole("button", { name: "Only here" }).click();
  await expect(rowOf(page, full)).toContainText("2 places");
  await runButton(page).click();
  await expect(messageWith(page, nothingNewText)).toBeVisible();
  await expect(rowOf(page, other).getByRole("checkbox").first()).not.toBeChecked();
  await expect(rowOf(page, other)).toContainText("2 places, left visible");
  await expect(rowOf(page, full)).toContainText("2 of 3 places");
  await expect(removedList(page)).toHaveCount(0);
  await approve(page, undefined);
  await lostOnly(form, await downloadVersionFile(page, "redacted"), [...regions(form, full, 1, 2), ...regions(form, misread)]);
});

test("removing a value answers another document's question about it, and it stays readable in the pseudonymised file", async ({ page }) => {
  await formRun(page, [form, letter]);
  await approve(page, asks());
  await show(page, "spelled-letter.pdf");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(proposalGate(page).getByRole("listitem")).toHaveCount(2);
  await proposalGate(page).getByRole("button", { name: `Hide ${full}` }).click();
  await proposalGate(page).getByRole("button", { name: `Hide ${misread}` }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await cross(page, letter, full);
  await expect(rowOf(page, full)).toHaveCount(0);
  await expect(proposalGate(page)).toHaveCount(0);
  await setMode(page, "Pseudonymise");
  await approve(page, undefined);
  await expect(inExplorer(page, "spelled-letter.pdf")).not.toContainText("to check");
  const output = await downloadVersionFile(page, "pseudonymised");
  await judge(letter, output, [{ check: "absent", values: [misread] }, { check: "present", text: full }, { check: "metadata" }]);
});

test("the cross of merged values takes the row whole with what the merge covered; the other places of its parts keep their rows", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  const count = async (name: string) => Number(/(\d+) place/.exec((await rowOf(page, name).textContent()) ?? "")?.[1]);
  const was = await count("Shams");
  await linkOf(page, "Shams").click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, "Hasan Rizvi").click();
  await merge(page, "Merge");
  const whole = "Shams Hasan Rizvi";
  const merged = await count(whole);
  await rowOf(page, whole).getByRole("link").click();
  await page.getByRole("button", { name: `Remove ${whole}`, exact: true }).first().click(throughSurface);
  await expect(rowOf(page, whole)).toHaveCount(0);
  await expect(said(page, whole).getByRole("button", { name: "Only here" })).toHaveCount(0);
  expect(was).toBeGreaterThan(merged);
  await expect(rowOf(page, "Shams")).toContainText(`${was - merged} place`);
  await openRemoved(page);
  await bringBack(page, whole);
  expect(await count(whole)).toBe(merged);
});

test("marking a removed text by hand brings it back; a drawn box is removed too, named as a box", async ({ page }) => {
  await formRun(page);
  await cross(page, form, other);
  const [place] = wordPlaces(form, other);
  if (place === undefined) throw new Error("No such word");
  await markText(page, 1, place.box, "Person");
  await expect(rowOf(page, other)).toContainText("2 places");
  await expect(removedList(page)).toHaveCount(0);

  await drawBox(page, 1, [380, 300, 480, 340], "Redacted");
  const boxCross = page.getByRole("button", { name: "Remove Box", exact: true });
  await boxCross.press("Enter");
  await expect(boxCross).toHaveCount(0);
  await messageWith(page, "Removed a box").getByRole("button", { name: "Undo" }).click();
  await expect(boxCross).toHaveCount(1);
});

test("by the keyboard: the cross, Only here and Bring back each work with Enter, and focus goes on from where it was", async ({ page }) => {
  await formRun(page);
  await page.getByRole("button", { name: `Remove ${full}`, exact: true }).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(rowOf(page, full)).toHaveCount(0);
  await expect(page.locator("[data-place-cross]:focus")).toHaveCount(1);
  await said(page, full).getByRole("button", { name: "Only here" }).focus();
  // The message waits while it has focus.
  await page.keyboard.press("Enter");
  await expect(rowOf(page, full)).toContainText("2 places");
  await expect(page.locator("body:focus")).toHaveCount(0);
  await removedList(page).getByRole("button", { name: "Removed · 1" }).press("Enter");
  await removedList(page).getByRole("button", { name: `Bring back ${full}` }).press("Enter");
  await expect(rowOf(page, full)).toContainText("3 places");
});

test("the first cross after a reload, whose removal waits for the page texts, leaves the focus on what is there", async ({ page }) => {
  await formRun(page);
  await approve(page, undefined);
  await newVersion(page);
  await saved(page);
  await page.reload();
  const crosses = page.getByRole("button", { name: `Remove ${full}`, exact: true });
  await crosses.first().focus();
  await page.keyboard.press("Enter");
  await expect(crosses).toHaveCount(0);
  await expect(page.locator("[data-place-cross]:focus")).toHaveCount(1);
});

test("a click on a place of the value unticked keeps its cross, which removes it", async ({ page }) => {
  await formRun(page);
  await rowOf(page, other).getByRole("checkbox").first().uncheck();
  await clickPlace(page, form, other);
  await cross(page, form, other);
  await expect(rowOf(page, other)).toHaveCount(0);
  await openRemoved(page);
  await bringBack(page, other);
  // It comes back as it was: unticked.
  await expect(rowOf(page, other).getByRole("checkbox").first()).not.toBeChecked();
});
