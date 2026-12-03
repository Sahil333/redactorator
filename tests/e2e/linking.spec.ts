// Linking by hand (docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 3 and 8, and
// slice S7): CUJ 12, judged by the outside checker and by restore of text; a value marked again keeps
// its link; no stand-in is given twice; undo leaves a link; the edge cases of linking and splitting
// off; what the tab offers; a download right after a link; the keyboard and the screen reader.
import { expect, type Page } from "@playwright/test";
import { errorText } from "../../app/errors";
import {
  downloadButton,
  eyeButton,
  firstProject,
  fixturePath,
  linkStandIns,
  markText,
  openApp,
  openPdf,
  openStandIns,
  projectFolder,
  restorePasted,
  restoreResult,
  saved,
  saveFile,
  setMode,
  show,
  showCleaned,
  splitOff,
  standInRow,
  standInRows,
  storedJson,
  tabTo,
  writeStored,
  type PointBox,
} from "./app";
import { test } from "./coverage";
import { judge } from "./oracle";

// pseudonym-spellings.pdf: "Jane Roe signed the lease on 3 May." / "J. Roe paid the deposit by card." /
// "Ms Roe asked Bob Lee for a receipt." / "Call 0161 496 0123 before noon."
const file = "pseudonym-spellings.pdf";
const fixture = fixturePath(`fixtures/${file}`);
const janeRoe: PointBox = [72, 79.1, 123.4, 95.6];
const jRoe: PointBox = [72, 99.1, 106.7, 115.6];
const msRoe: PointBox = [72, 119.1, 113.3, 135.6];
const bobLee: PointBox = [152, 119.1, 196.7, 135.6];
const phone: PointBox = [96, 139.1, 176.1, 155.6];

const HEIGHT = 792;
/** A box in the app's convention as the outside checker's region: points from the page's bottom-left corner. */
const region = ([x0, y0, x1, y1]: PointBox) => ({ page: 1, box: [x0, HEIGHT - y1, x1, HEIGHT - y0] as const });
const standInAt = (box: PointBox, standIn: string) => ({ check: "stand-in" as const, region: region(box), standIn });

const panel = (page: Page) => page.getByRole("tabpanel");
const said = (page: Page) => panel(page).getByRole("status");
const linkButton = (page: Page, standIn: string) => standInRow(page, standIn).getByRole("button", { name: "Link others into this" });
const tickBox = (page: Page, standIn: string, into: string) => panel(page).getByRole("checkbox", { name: `Link ${standIn} into ${into}` });
const choosingBar = (page: Page, into: string) => panel(page).getByRole("group", { name: `Linking into ${into}` });

/** Shows the document's pseudonymised pages, made now, and saves the file they show. */
async function downloadNow(page: Page): Promise<string> {
  await show(page, file);
  if ((await eyeButton(page).getAttribute("aria-pressed")) === "false") await showCleaned(page);
  return saveFile(page, () => downloadButton(page).click());
}

/** The document's pseudonymised file, made now, saved, and judged against the stand-ins it should hold. */
async function downloadJudged(page: Page, standIns: readonly (readonly [PointBox, string])[]): Promise<void> {
  const output = await downloadNow(page);
  await judge(fixture, output, [
    { check: "structure" },
    { check: "absent", values: ["Jane Roe", "J. Roe", "Ms Roe", "0161 496 0123"] },
    ...standIns.map(([box, standIn]) => standInAt(box, standIn)),
  ]);
}

/** Pastes `reply` into Restore and returns the restored text. */
async function restored(page: Page, reply: string): Promise<string> {
  await restorePasted(page, reply);
  return (await restoreResult(page).textContent()) ?? "";
}

/** The project's stored table of stand-ins. */
async function storedTable(page: Page): Promise<unknown> {
  await saved(page);
  return storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/stand-ins.json`);
}

/**
 * The three spellings of Jane Roe and the phone number marked, in Pseudonymise with the eye on, which
 * gives PERSON_1 to "Jane Roe", PERSON_2 to "J. Roe", PERSON_3 to "Ms Roe" and PHONE_1; the
 * Stand-ins tab in front. "Bob Lee" is not marked yet.
 */
async function threeSpellings(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, fixture);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, msRoe, "Person");
  await markText(page, 1, phone, "Phone");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe", "Person", "1 place in 1 document"],
    ["PERSON_2", "J. Roe", "Person", "1 place in 1 document"],
    ["PERSON_3", "Ms Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
}

test("CUJ 12: after a link new files write the survivor, which restores to its own text, and an older reply still restores; Split off undoes it for new files", async ({ page }) => {
  await threeSpellings(page);
  // A reply to this older file holds PERSON_2.
  await downloadJudged(page, [
    [janeRoe, "PERSON_1"],
    [jRoe, "PERSON_2"],
  ]);

  await openStandIns(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | J. Roe", "Person", "2 places in 1 document"],
    ["PERSON_3", "Ms Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  await downloadJudged(page, [
    [janeRoe, "PERSON_1"],
    [jRoe, "PERSON_1"],
    [msRoe, "PERSON_3"],
  ]);
  expect(await restored(page, "PERSON_1 wrote to PERSON_2 and PERSON_3.")).toBe("Jane Roe wrote to J. Roe and Ms Roe.");

  await openStandIns(page);
  await splitOff(page, "J. Roe");
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe", "Person", "1 place in 1 document"],
    ["PERSON_2", "J. Roe", "Person", "1 place in 1 document"],
    ["PERSON_3", "Ms Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  await downloadJudged(page, [
    [janeRoe, "PERSON_1"],
    [jRoe, "PERSON_2"],
  ]);
  expect(await restored(page, "PERSON_1 and PERSON_2")).toBe("Jane Roe and J. Roe");
  expect(await storedTable(page)).toMatchObject({ links: [] });
});

test("a value marked again keeps its link, and a new value gets the next free number after a link and a split (G7)", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);

  await show(page, file);
  await page.getByRole("button", { name: "Show original pages" }).click();
  await page.getByRole("button", { name: "Remove mark J. Roe on page 1" }).click();
  await openStandIns(page);
  // Spellings are every value linked, whether in use or not.
  expect(await standInRows(page)).toContainEqual(["PERSON_1", "Jane Roe | J. Roe", "Person", "1 place in 1 document"]);

  await show(page, file);
  await markText(page, 1, jRoe, "Person");
  await markText(page, 1, bobLee, "Person");
  await downloadJudged(page, [
    [janeRoe, "PERSON_1"],
    [jRoe, "PERSON_1"],
    [msRoe, "PERSON_3"],
    [bobLee, "PERSON_4"],
  ]);

  await openStandIns(page);
  await splitOff(page, "J. Roe");
  await linkStandIns(page, "PERSON_4", ["PERSON_3"]);
  const table = await storedTable(page);
  expect(table).toMatchObject({
    given: [
      { standIn: "PERSON_1", text: "Jane Roe" },
      { standIn: "PERSON_2", text: "J. Roe" },
      { standIn: "PERSON_3", text: "Ms Roe" },
      { standIn: "PHONE_1", text: "0161 496 0123" },
      { standIn: "PERSON_4", text: "Bob Lee" },
    ],
    links: [{ type: "person", standIn: "PERSON_4" }],
  });
  expect(await restored(page, "PERSON_1, PERSON_2, PERSON_3, PERSON_4")).toBe("Jane Roe, J. Roe, Ms Roe, Bob Lee");
});

test("undo after a link changes the marks only; the link stays", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await show(page, file);
  await page.getByRole("button", { name: "Show original pages" }).click();
  // The last edit marked the phone number.
  await page.getByRole("banner").getByRole("button", { name: "Undo" }).click();
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | J. Roe", "Person", "2 places in 1 document"],
    ["PERSON_3", "Ms Roe", "Person", "1 place in 1 document"],
  ]);
  expect(await storedTable(page)).toMatchObject({ links: [{ type: "person", standIn: "PERSON_1" }] });
});

test("linking a stand-in that has others linked into it moves them all to the survivor, and one of three spellings splits off alone", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_2", ["PERSON_3"]);
  expect(await standInRows(page)).toContainEqual(["PERSON_2", "J. Roe | Ms Roe", "Person", "2 places in 1 document"]);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | J. Roe | Ms Roe", "Person", "3 places in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
  await downloadJudged(page, [
    [janeRoe, "PERSON_1"],
    [jRoe, "PERSON_1"],
    [msRoe, "PERSON_1"],
  ]);

  await openStandIns(page);
  await splitOff(page, "J. Roe");
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | Ms Roe", "Person", "2 places in 1 document"],
    ["PERSON_2", "J. Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
});

test("linking into a stand-in that already has spellings adds to them", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await linkStandIns(page, "PERSON_1", ["PERSON_3"]);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Jane Roe | J. Roe | Ms Roe", "Person", "3 places in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
});

test("a link into a stand-in whose own value is no longer marked in any document", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await show(page, file);
  await page.getByRole("button", { name: "Show original pages" }).click();
  await page.getByRole("button", { name: "Remove mark Jane Roe on page 1" }).click();
  await openStandIns(page);
  expect(await standInRows(page)).toContainEqual(["PERSON_1", "Jane Roe | J. Roe", "Person", "1 place in 1 document"]);

  await linkStandIns(page, "PERSON_1", ["PERSON_3"]);
  expect(await standInRows(page)).toContainEqual(["PERSON_1", "Jane Roe | J. Roe | Ms Roe", "Person", "2 places in 1 document"]);
  const output = await downloadNow(page);
  await judge(fixture, output, [{ check: "absent", values: ["J. Roe", "Ms Roe"] }, standInAt(jRoe, "PERSON_1"), standInAt(msRoe, "PERSON_1")]);
  expect(await restored(page, "PERSON_1")).toBe("Jane Roe");
});

test("the tab offers a tick box on the other rows of the survivor's type only, and a linked-away stand-in has no row", async ({ page }) => {
  await threeSpellings(page);
  // PHONE_1 is the only stand-in of its type: nothing to link it with.
  await expect(linkButton(page, "PHONE_1")).toHaveCount(0);
  await linkButton(page, "PERSON_1").click();
  await expect(standInRow(page, "PERSON_1")).toContainText("Linking into this");
  await expect(standInRow(page, "PERSON_1").getByRole("checkbox")).toHaveCount(0);
  await expect(standInRow(page, "PHONE_1").getByRole("checkbox")).toHaveCount(0);
  await expect(panel(page).getByRole("checkbox")).toHaveCount(2);
  const confirm = choosingBar(page, "PERSON_1").getByRole("button", { name: /^Link \d stand-ins? into PERSON_1$/ });
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveText("Link 0 stand-ins into PERSON_1");
  await tickBox(page, "PERSON_2", "PERSON_1").check();
  await expect(confirm).toHaveText("Link 1 stand-in into PERSON_1");
  await tickBox(page, "PERSON_3", "PERSON_1").check();
  await expect(confirm).toHaveText("Link 2 stand-ins into PERSON_1");

  // Cancel leaves the choosing without linking.
  await choosingBar(page, "PERSON_1").getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page).getByRole("checkbox")).toHaveCount(0);
  await expect(standInRows(page)).resolves.toHaveLength(4);

  await linkStandIns(page, "PERSON_1", ["PERSON_2", "PERSON_3"]);
  await expect(standInRow(page, "PERSON_2")).toHaveCount(0);
  await expect(standInRow(page, "PERSON_3")).toHaveCount(0);
  await expect(linkButton(page, "PERSON_1")).toHaveCount(0);
});

test("a download made at once after a link writes the survivor, and the table it was made from is saved with the link", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await show(page, file);
  const output = await saveFile(page, () => downloadButton(page).click());
  await judge(fixture, output, [{ check: "absent", values: ["J. Roe"] }, standInAt(janeRoe, "PERSON_1"), standInAt(jRoe, "PERSON_1")]);
  const folder = await projectFolder(page, firstProject);
  expect(await storedJson(page, `${folder}/.redactorator/stand-ins.json`)).toMatchObject({ links: [{ type: "person", standIn: "PERSON_1" }] });
});

test("with the table unreadable the tab offers no link and no split", async ({ page }) => {
  await threeSpellings(page);
  await linkStandIns(page, "PERSON_1", ["PERSON_2"]);
  await saved(page);
  await writeStored(page, `${await projectFolder(page, firstProject)}/.redactorator/stand-ins.json`, '{"format":"redactorator-stand-ins","version":9}');
  await page.reload();
  await setMode(page, "Pseudonymise");
  await openStandIns(page);
  const unreadable = errorText({ code: "stand-ins-unreadable" }) ?? "";
  await expect(panel(page).getByText(unreadable, { exact: true }).first()).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /Link others into this|Split off/ })).toHaveCount(0);
});

test("the keyboard links and splits off, with each control named and each step told to a screen reader, and no key hint shown", async ({ page }) => {
  await threeSpellings(page);
  await tabTo(page, linkButton(page, "PERSON_1"));
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText("Tick the stand-ins to link into PERSON_1.");
  await expect(tickBox(page, "PERSON_2", "PERSON_1")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tickBox(page, "PERSON_2", "PERSON_1")).toBeChecked();

  // Escape leaves without linking, and focus goes back to where the choosing began.
  await page.keyboard.press("Escape");
  await expect(said(page)).toHaveText("Nothing was linked.");
  await expect(linkButton(page, "PERSON_1")).toBeFocused();
  await expect(panel(page).getByRole("checkbox")).toHaveCount(0);

  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await tabTo(page, choosingBar(page, "PERSON_1").getByRole("button", { name: "Link 1 stand-in into PERSON_1" }));
  await expect(choosingBar(page, "PERSON_1")).not.toContainText(/Esc|Enter|Space/);
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText("Linked 1 stand-in into PERSON_1.");
  await expect(linkButton(page, "PERSON_1")).toBeFocused();
  expect(await standInRows(page)).toContainEqual(["PERSON_1", "Jane Roe | J. Roe", "Person", "2 places in 1 document"]);

  await tabTo(page, panel(page).getByRole("button", { name: "Split off J. Roe", exact: true }));
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText("J. Roe is split off PERSON_1.");
  await expect(linkButton(page, "PERSON_1")).toBeFocused();
  expect(await standInRows(page)).toContainEqual(["PERSON_2", "J. Roe", "Person", "1 place in 1 document"]);
});
