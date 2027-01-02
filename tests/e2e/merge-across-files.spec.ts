// A one value merge across the files of a project (docs/designs/merge-across-files.md): a client who
// is spelled one way in an approved Form 16 and another way in the notice gets one stand-in, borrowed
// from the file that has gone out; every merge counts for the stand-ins of every file, and joins no
// two people by itself. Every file made is judged by the outside checker.
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  addDocuments, approve, currentStep, frontTab, inExplorer, messageWith, downloadFromVersions, downloadVersionFile, explorer, fixturePath, newVersion, openPdf, openStandIns, proposalGate, restorePasted, restoreResult, saved, setMode, show, showCleaned, showOriginal,
  standInRows, valuesPanel,
} from "./app";
import { chooseProfile, openWithModel, runAuto } from "./auto";
import type { FakeModelHit } from "./fakes";
import { test } from "./coverage";
import { judge, regionOf } from "./oracle";
import { wordPlaces } from "./places";
import { chooseMerge, linkOf, merge, mergeCard, mergeWith, openWays, person, rowOf, split, undoButton } from "./shapes";
import { textFile } from "./textFiles";

const [rajesh, kumar, firm, sunita, kavita, deepa, arjun] = ["Rajesh Sharma", "SHARMA RAJESH KUMAR", "M/S RAJESH SHARMA", "Sunita Sharma", "Kavita Rao", "Deepa Nair", "Arjun Mehta"] as const;
const company = (text: string): FakeModelHit => ({ text, identifier: "company", label: "company", strong: true });
const found = [rajesh, kumar, sunita, kavita, deepa, arjun].map(person);

const files = {
  "form16.txt": `Form 16\n\nEmployee: ${rajesh}\nThe salary of ${rajesh} was paid by ${deepa}.\n`,
  "notice.txt": `Notice under section 143(2)\n\nTo ${kumar}\n\nThe return of ${kumar} was selected. ${kavita} may appear.\n`,
  "bank.txt": `Statement of account\n\nHolder: ${firm}\nPaid to ${sunita} and to ${arjun}.\n`,
  "second.txt": `Second notice\n\nTo ${kumar}, called ${rajesh} in the Form 16.\n`,
} as const;
type Name = keyof typeof files;

/** Opens the named files in Pseudonymise, Auto run on each; the paths they were added from, by name. */
async function reviewed(page: Page, names: readonly [Name, ...Name[]], hits: readonly FakeModelHit[] = [...found, company(firm)], texts: Readonly<Record<string, string>> = files): Promise<ReadonlyMap<string, string>> {
  await openWithModel(page, { hits: { 0: hits } });
  const paths = new Map(await Promise.all(names.map(async (name) => [name, await textFile(name, texts[name] ?? "")] as const)));
  const [first, ...rest] = [...paths.values()];
  await openPdf(page, first ?? "", ...rest);
  await chooseProfile(page, []);
  await setMode(page, "Pseudonymise");
  for (const name of names) {
    await show(page, name);
    await runAuto(page);
  }
  return paths;
}

/** Approves `name`, saves its pseudonymised file, and gives its text, once the outside checker found none of `hidden` in it. */
async function sent(page: Page, paths: ReadonlyMap<string, string>, name: Name, hidden: readonly string[]): Promise<string> {
  await show(page, name);
  await approve(page, undefined);
  return read(paths, name, await downloadVersionFile(page, "pseudonymised"), hidden);
}

async function read(paths: ReadonlyMap<string, string>, name: Name, output: string, hidden: readonly string[]): Promise<string> {
  await judge(paths.get(name) ?? "", output, [{ check: "text-absent", values: hidden }]);
  return readFile(output, "utf8");
}

const otherFiles = (page: Page): Locator => mergeCard(page).getByRole("button", { name: "Other files", exact: true });
const list = (page: Page): Locator => mergeCard(page).getByRole("group", { name: "Values of other files" });
const searchBox = (page: Page): Locator => list(page).getByRole("searchbox", { name: "Search other files" });
const line = (page: Page, name: string): Locator => list(page).getByRole("button").filter({ has: page.getByText(name, { exact: true }) });
const names = (page: Page): Promise<string[]> => list(page).getByRole("button").locator("[data-name]").allTextContents();
const card = (page: Page): Locator => mergeCard(page).locator("[data-option]");

/** Picks the row `own`, and `others` in the list of the other files' values; the card then shows. */
async function pickAcross(page: Page, own: string, ...others: readonly string[]): Promise<void> {
  await mergeWith(page, rowOf(page, own));
  await otherFiles(page).click();
  for (const other of others) await line(page, other).click();
  await chooseMerge(page).click();
}

async function mergeAcross(page: Page, own: string, ...others: readonly string[]): Promise<void> {
  await pickAcross(page, own, ...others);
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  await expect(mergeCard(page)).toHaveCount(0);
}

test("the stand-in that went out in the approved Form 16 is borrowed for the notice's spelling, and a reply to both is restored", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "notice.txt"]);
  const form = await sent(page, paths, "form16.txt", [rajesh, deepa]);
  expect(form).toContain("The salary of PERSON_1 was paid by PERSON_2.");

  await show(page, "notice.txt");
  await mergeWith(page, rowOf(page, kumar));
  await expect(mergeCard(page)).toContainText("1 picked. Pick more here or look in");
  await otherFiles(page).click();
  await expect(line(page, rajesh)).toContainText("form16.txt · 2 places");
  await line(page, rajesh).click();
  await expect(mergeCard(page)).toContainText("2 picked, in 2 files");
  await expect(rowOf(page, kumar)).toContainText("Picked · all 2 places");
  await chooseMerge(page).click();
  await expect(list(page)).toHaveCount(0);
  // The spelling that went out is offered, and any other can be picked; the merges of one page are not offered.
  await expect(card(page)).toHaveCount(1);
  await expect(card(page)).toContainText("PERSON_1");
  await expect(card(page)).toContainText("form16.txt");
  await expect(card(page).getByRole("radio", { name: new RegExp(`^${rajesh}`) })).toBeChecked();
  await expect(card(page).getByRole("radio", { name: new RegExp(`^${kumar}`) })).toBeVisible();
  await card(page).getByRole("button", { name: /^One value merge: / }).click();

  const row = rowOf(page, rajesh);
  await expect(row).toContainText(`also ${kumar}`);
  await expect(row).toContainText("2 places");
  await expect(row).toContainText("One value merge");
  await expect(row).not.toContainText("form16.txt");
  await saved(page);
  await page.reload();
  await show(page, "notice.txt");
  await setMode(page, "Pseudonymise");
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}`);

  const notice = await sent(page, paths, "notice.txt", [kumar, kavita]);
  expect(notice).toContain("To PERSON_1\n\nThe return of PERSON_1 was selected. PERSON_3 may appear.");
  // The approved Form 16 is as it was, and its list shows the merge.
  await show(page, "form16.txt");
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}`);
  expect(await readFile(await downloadVersionFile(page, "pseudonymised"), "utf8")).toBe(form);
  await openStandIns(page);
  expect((await standInRows(page))[0]).toEqual(["PERSON_1", `${rajesh} | ${kumar}`, "Person", "4 places in 2 documents"]);
  await expect(page.getByRole("tabpanel").getByRole("button", { name: /^Split off/ })).toHaveCount(0);
  await restorePasted(page, "PERSON_1 has replied through PERSON_3.");
  await expect(restoreResult(page)).toHaveText(`${rajesh} has replied through ${kavita}.`);
});

test("another spelling picked as the main one names the value in every file and in a restored reply, and every file keeps the stand-in that went out", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "notice.txt"]);
  const form = await sent(page, paths, "form16.txt", [rajesh, deepa]);
  await restorePasted(page, "PERSON_1 agreed.");
  await expect(restoreResult(page)).toHaveText(`${rajesh} agreed.`);
  await show(page, "notice.txt");
  await pickAcross(page, kumar, rajesh);
  await card(page).getByRole("radio", { name: new RegExp(`^${kumar}`) }).check();
  await expect(card(page).locator("[data-becomes]")).toContainText(kumar);
  await expect(card(page).locator("[data-becomes]")).toContainText("PERSON_1");
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  await expect(rowOf(page, kumar)).toContainText(`also ${rajesh}`);
  expect(await sent(page, paths, "notice.txt", [kumar, kavita])).toContain("To PERSON_1\n");
  await show(page, "form16.txt");
  await expect(rowOf(page, kumar)).toContainText(`also ${rajesh}`);
  expect(await readFile(await downloadVersionFile(page, "pseudonymised"), "utf8")).toBe(form);
  await openStandIns(page);
  expect((await standInRows(page))[0]?.slice(0, 2)).toEqual(["PERSON_1", `${kumar} | ${rajesh}`]);
  await restorePasted(page, "PERSON_1 agreed.");
  await expect(restoreResult(page)).toHaveText(`${kumar} agreed.`);

  // The main spelling can be changed from any file in review, for all of them.
  await show(page, "form16.txt");
  await newVersion(page);
  await rowOf(page, kumar).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitemradio", { name: rajesh }).click();
  await show(page, "notice.txt");
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}`);
});

test("a PDF borrows the stand-in of another file, and the outside checker finds none of its spellings in it", async ({ page }) => {
  const letter = fixturePath("fixtures/spelled-letter.pdf");
  const [full, misread] = ["NORA OKAFOR", "NORA 0KAFOR"] as const;
  await openWithModel(page, { hits: { 0: [person(full), person(misread), person("Nora O.")] } });
  await openPdf(page, await textFile("form16.txt", "Employee: Nora O. has joined.\n"), letter);
  await chooseProfile(page, []);
  await setMode(page, "Pseudonymise");
  await show(page, "form16.txt");
  await runAuto(page);
  await approve(page, undefined);
  await downloadVersionFile(page, "pseudonymised");
  await show(page, "spelled-letter.pdf");
  await runAuto(page);
  await linkOf(page, full).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, misread).click();
  await otherFiles(page).click();
  await line(page, "Nora O").click();
  await expect(mergeCard(page)).toContainText("3 picked, in 2 files");
  await chooseMerge(page).click();
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  await approve(page, undefined);
  const output = await downloadVersionFile(page, "pseudonymised");
  const at = (text: string) => wordPlaces(letter, text).map(({ page: number, box: [x0, y0, x1, y1] }) => ({ check: "stand-in" as const, region: regionOf([x0, y0, Math.max(x1, x0 + 64), y1], number), standIn: "PERSON_1" }));
  await judge(letter, output, [{ check: "absent", values: [full, misread] }, ...at(full), ...at(misread), { check: "metadata" }, { check: "structure" }]);
});

test("of two stand-ins that have gone out the one given first is kept; the card, a message and the other file itself say what that one keeps, and start its new version", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "bank.txt", "notice.txt"]);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  const bank = await sent(page, paths, "bank.txt", [firm, sunita, arjun]);
  expect(bank).toContain("Holder: COMPANY_1\n");

  await show(page, "notice.txt");
  await pickAcross(page, kumar, rajesh, firm);
  await expect(mergeCard(page)).toContainText("3 picked, in 3 files");
  await expect(card(page).getByRole("radio")).toHaveCount(3);
  await expect(card(page).getByRole("radiogroup", { name: "Type" })).toHaveCount(0);
  await expect(card(page).locator("[data-becomes]")).toContainText("PERSON_1");
  await expect(card(page)).toContainText("bank.txt keeps COMPANY_1 until a new version.");
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  const kept = messageWith(page, "bank.txt still says COMPANY_1.");
  await expect(kept).toBeVisible();

  // The approved bank statement says what it said, and the tab keeps its stand-in's row.
  await openStandIns(page);
  const table = await standInRows(page);
  expect(table.find(([standIn]) => standIn === "COMPANY_1")).toEqual(["COMPANY_1", firm, "Company", "1 place in 1 document"]);
  expect(table.find(([standIn]) => standIn === "PERSON_1")?.[1]).toBe(`${rajesh} | ${kumar} | ${firm}`);
  await show(page, "bank.txt");
  expect(await readFile(await downloadVersionFile(page, "pseudonymised"), "utf8")).toBe(bank);
  // It says so itself, in either mode and after a reload, and so does the document list; the Form 16 does not.
  const due = (name: string) => inExplorer(page, name).getByText("Outdated", { exact: true });
  const outOfDate = valuesPanel(page).getByText("Version 1 is outdated", { exact: true });
  await expect(outOfDate).toBeVisible();
  await expect(due("bank.txt")).toBeVisible();
  await expect(due("form16.txt")).toHaveCount(0);
  await saved(page);
  await page.reload();
  await show(page, "bank.txt");
  await expect(outOfDate).toBeVisible();
  await valuesPanel(page).getByRole("button", { name: "New version", exact: true }).click();
  await expect(currentStep(page)).toContainText("In review");
  await expect(outOfDate).toHaveCount(0);
  await expect(due("bank.txt")).toHaveCount(0);
  await page.getByRole("button", { name: "Discard draft", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Discard/ }).click();
  await expect(outOfDate).toBeVisible();

  // Taken apart, the merge leaves nothing to change; made again, it says so again.
  await show(page, "notice.txt");
  await setMode(page, "Pseudonymise");
  await split(page, rowOf(page, rajesh));
  await expect(rowOf(page, kumar)).toBeVisible();
  await expect(kept).toHaveCount(0);
  await expect(due("bank.txt")).toHaveCount(0);
  await mergeAcross(page, kumar, rajesh, firm);
  await kept.getByRole("button", { name: "New version" }).click();
  await expect(frontTab(page)).toHaveText(/^bank\.txt/);
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  expect(await sent(page, paths, "bank.txt", [firm, sunita, arjun])).toContain("Holder: PERSON_1\n");
  await openStandIns(page);
  expect((await standInRows(page)).map(([standIn]) => standIn)).not.toContain("COMPANY_1");
  await restorePasted(page, "COMPANY_1 is PERSON_1.");
  await expect(restoreResult(page)).toHaveText(`${firm} is ${rajesh}.`);
});

test("a merge shows in every file, where both spellings are one row; any file in review takes it apart for all; a preview from before is made anew", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "second.txt", "bank.txt", "notice.txt"]);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  const sheet = (name: string) => page.locator("#page-1").getByRole("button", { name, exact: true });
  const previewHas = async (counts: Readonly<Record<string, number>>) => {
    await showCleaned(page);
    for (const [standIn, count] of Object.entries(counts)) await expect(sheet(standIn)).toHaveCount(count);
    await showOriginal(page);
  };
  await show(page, "second.txt");
  await previewHas({ PERSON_1: 1, PERSON_3: 1 });

  await show(page, "notice.txt");
  await mergeAcross(page, kumar, rajesh, firm);
  await show(page, "second.txt");
  await expect(rowOf(page, rajesh)).toContainText("2 places");
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  await expect(rowOf(page, rajesh)).toContainText("One value merge");
  await expect(rowOf(page, kumar)).toHaveCount(0);
  await previewHas({ PERSON_1: 2 });
  // One box ticks the whole row, whichever file merged it.
  await rowOf(page, rajesh).getByRole("checkbox").first().uncheck();
  await expect(rowOf(page, rajesh)).toContainText("2 places, left visible");
  await undoButton(page).click();

  await show(page, "bank.txt");
  await expect(rowOf(page, rajesh)).toContainText("1 place");
  await split(page, rowOf(page, rajesh));
  await expect(rowOf(page, firm)).toContainText("1 place");
  await show(page, "form16.txt");
  await expect(rowOf(page, rajesh)).not.toContainText("also");
  await show(page, "notice.txt");
  await expect(rowOf(page, kumar)).toContainText("2 places");
  await show(page, "second.txt");
  await previewHas({ PERSON_1: 1, PERSON_3: 1 });

  // Undo of the split brings the merge back in every file, and Undo of the merge takes it away.
  await show(page, "bank.txt");
  await undoButton(page).click();
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  await saved(page);
  await page.reload();
  await show(page, "second.txt");
  await setMode(page, "Pseudonymise");
  await expect(rowOf(page, rajesh)).toContainText("2 places");
  expect(await sent(page, paths, "bank.txt", [firm, sunita, arjun])).toContain("Holder: PERSON_1\n");
  await show(page, "notice.txt");
  await split(page, rowOf(page, rajesh));
  await mergeAcross(page, kumar, rajesh);
  await undoButton(page).click();
  await expect(rowOf(page, kumar)).toContainText("2 places");
  expect(await sent(page, paths, "second.txt", [rajesh, kumar])).toContain("To PERSON_3, called PERSON_1 in");
});

test("a father and a son who share R. Sharma stay two people, and the son's notice shows the father before anything is merged there", async ({ page }) => {
  const [short, son] = ["R. Sharma", "Rohit Sharma"] as const;
  const texts = {
    "notice.txt": `To ${rajesh}\n\nThe return of ${short} was selected.\n`,
    "second.txt": `To ${son}\n\nThe return of ${short} was selected.\n`,
    "bank.txt": `Paid to ${short} on Monday.\n`,
  };
  const paths = await reviewed(page, ["notice.txt", "second.txt", "bank.txt"], [rajesh, son, short].map(person), texts);
  await show(page, "notice.txt");
  await linkOf(page, rajesh).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, short).click();
  await merge(page, "One value merge");
  const father = await sent(page, paths, "notice.txt", [rajesh, short]);
  expect(father).toBe("To PERSON_1\n\nThe return of PERSON_1 was selected.\n");

  // The son's notice shows that R. Sharma is the father, so no merge joins the two unseen.
  await show(page, "second.txt");
  await expect(rowOf(page, rajesh)).toContainText(`also ${short}`);
  await expect(rowOf(page, son)).toContainText("1 place");
  await split(page, rowOf(page, rajesh));
  await linkOf(page, short).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, son).click();
  await openWays(page);
  const one = mergeCard(page).locator('[data-option="one"]');
  await one.getByRole("radio", { name: son }).check();
  await one.getByRole("button", { name: /^One value merge: / }).click();
  expect(await sent(page, paths, "second.txt", [son, short])).toBe("To PERSON_2\n\nThe return of PERSON_2 was selected.\n");
  // The last word on R. Sharma holds in the third file too; the father's notice, sent, stays.
  expect(await sent(page, paths, "bank.txt", [short])).toBe("Paid to PERSON_2 on Monday.\n");
  await show(page, "notice.txt");
  expect(await readFile(await downloadVersionFile(page, "pseudonymised"), "utf8")).toBe(father);
});

async function redacted(page: Page, name: string): Promise<void> {
  await rowOf(page, name).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: /^Change type of / }).click();
  await page.getByRole("combobox").fill("Redacted");
  await page.keyboard.press("Enter");
}

test("a Redacted value is no value to merge across files, and stays removed whatever is merged elsewhere", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "second.txt", "notice.txt"]);
  await show(page, "second.txt");
  await redacted(page, kumar);
  await expect(rowOf(page, kumar)).toContainText("Redacted");
  await mergeWith(page, rowOf(page, kumar));
  await expect(otherFiles(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await sent(page, paths, "form16.txt", [rajesh, deepa]);

  await show(page, "notice.txt");
  await mergeWith(page, rowOf(page, kavita));
  await otherFiles(page).click();
  expect(await names(page)).not.toContain(kumar);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await mergeAcross(page, kumar, rajesh);
  // Nor does a change of the main spelling in that file make it restorable.
  await show(page, "second.txt");
  await rowOf(page, rajesh).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitemradio", { name: kumar }).click();
  await expect(rowOf(page, kumar)).toContainText(`also ${rajesh}`);
  // Split there gives each row back as it was.
  await split(page, rowOf(page, kumar));
  await expect(rowOf(page, kumar)).toContainText("Redacted");
  await expect(rowOf(page, rajesh)).toContainText("Person");
  await undoButton(page).click();
  expect(await sent(page, paths, "second.txt", [rajesh, kumar])).toBe("Second notice\n\nTo [REDACTED], called PERSON_1 in the Form 16.\n");

  // A merge made Redacted stays so when it takes another value, unless the card's type says otherwise.
  await show(page, "notice.txt");
  await redacted(page, kumar);
  await linkOf(page, kumar).click({ modifiers: ["ControlOrMeta"] });
  await expect(otherFiles(page)).toHaveCount(0);
  await linkOf(page, kavita).click();
  await openWays(page);
  await mergeCard(page).getByRole("radiogroup", { name: "Type" }).getByText("Redacted", { exact: true }).click();
  await mergeCard(page).getByRole("button", { name: /^One value merge: / }).click();
  expect(await sent(page, paths, "notice.txt", [kumar, kavita])).toContain("To [REDACTED]\n\nThe return of [REDACTED] was selected. [REDACTED] may appear.");
});

test("the list has the values most alike first, then the rest of the type from A to Z; the search finds any type; the keyboard picks", async ({ page }) => {
  await reviewed(page, ["form16.txt", "bank.txt", "notice.txt"]);
  await show(page, "notice.txt");
  await mergeWith(page, rowOf(page, kumar));
  await otherFiles(page).click();
  await expect(searchBox(page)).toBeFocused();
  // A finding that waits in another file's review is hidden there too, so it is listed.
  expect(await names(page)).toEqual([rajesh, firm, sunita, arjun, deepa]);
  await expect(line(page, firm)).toContainText("Company · bank.txt · 1 place");
  await expect(line(page, sunita)).not.toContainText("Person");
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(otherFiles(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mergeCard(page)).toHaveCount(0);

  await mergeWith(page, rowOf(page, kavita));
  await otherFiles(page).click();
  // None is alike, and nothing says so.
  expect(await names(page)).toEqual([arjun, deepa, rajesh, sunita]);
  await searchBox(page).fill("m/s");
  expect(await names(page)).toEqual([firm]);
  await searchBox(page).fill("nobody");
  await expect(list(page)).toContainText("No value matches.");
  await searchBox(page).fill("deepa");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(mergeCard(page)).toContainText("2 picked, in 2 files");
  // The list stays open, to pick several or to take one out, until it is closed.
  await expect(line(page, deepa)).toBeFocused();
  await expect(line(page, deepa)).toHaveAttribute("aria-pressed", "true");
  await searchBox(page).fill("");
  await line(page, arjun).click();
  await line(page, rajesh).click();
  await expect(mergeCard(page)).toContainText("4 picked, in 3 files");
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(mergeCard(page)).toContainText("4 picked, in 3 files");
  await otherFiles(page).click();
  for (const name of [deepa, arjun, rajesh]) await line(page, name).click();
  await expect(mergeCard(page)).toContainText("1 picked. Pick more here or look in");
});

test("in Redact values of other files are merged too, with no stand-in named; the one that went out is borrowed all the same", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "bank.txt", "notice.txt"]);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  await sent(page, paths, "bank.txt", [firm, sunita, arjun]);
  await show(page, "notice.txt");
  await setMode(page, "Redact");
  await pickAcross(page, kumar, rajesh, firm);
  await expect(card(page).getByRole("radio", { name: new RegExp(`^${rajesh}`) })).toBeChecked();
  await expect(card(page)).not.toContainText("PERSON_1");
  await expect(card(page)).not.toContainText("until a new version");
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  await expect(messageWith(page, "still says")).toHaveCount(0);
  await show(page, "form16.txt");
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}, ${firm}`);
  // A merged row takes more values of other files.
  await show(page, "notice.txt");
  await mergeWith(page, rowOf(page, rajesh));
  await otherFiles(page).click();
  await expect(line(page, sunita)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await setMode(page, "Pseudonymise");
  expect(await sent(page, paths, "notice.txt", [kumar, kavita])).toContain("To PERSON_1\n");
});

test("with every value of the other files in this file's list already, the button still shows, and the list says there is nothing else", async ({ page }) => {
  await reviewed(page, ["form16.txt", "second.txt"]);
  await show(page, "form16.txt");
  await mergeAcross(page, rajesh, kumar);
  for (const name of [rajesh, deepa]) {
    await mergeWith(page, rowOf(page, name));
    await expect(mergeCard(page)).toContainText("1 picked. Pick more here or look in");
    await otherFiles(page).click();
    await expect(list(page)).toHaveText("The other files hide nothing else.");
    await page.keyboard.press("Escape");
    await expect(list(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(mergeCard(page)).toHaveCount(0);
  }
});

test("with no other file there is no list", async ({ page }) => {
  await reviewed(page, ["notice.txt"]);
  await mergeWith(page, rowOf(page, kumar));
  await expect(mergeCard(page)).toContainText(`${kumar} picked. Click the others.`);
  await expect(otherFiles(page)).toHaveCount(0);
});

test("the merge stays when the file of the other spelling is removed, and when its row is removed, and goes with the file that holds it", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "second.txt", "notice.txt"]);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  await show(page, "notice.txt");
  await mergeAcross(page, kumar, rajesh);
  const sheet = (name: string) => page.locator("#page-1").getByRole("button", { name, exact: true });
  const previewOf = async (name: Name, standIns: readonly (readonly [string, number])[]) => {
    await show(page, name);
    await showCleaned(page);
    for (const [standIn, count] of standIns) await expect(sheet(standIn)).toHaveCount(count);
    await showOriginal(page);
  };

  const remove = async (name: string) => {
    await explorer(page).getByRole("button", { name: `Remove ${name}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Remove/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await remove("form16.txt");
  await saved(page);
  await page.reload();
  await show(page, "notice.txt");
  await setMode(page, "Pseudonymise");
  await previewOf("notice.txt", [["PERSON_1", 2]]);
  await previewOf("second.txt", [["PERSON_1", 2]]);
  await expect(proposalGate(page)).toHaveCount(0);

  // The value removed from the notice, the merge holds for the other files.
  await show(page, "notice.txt");
  await rowOf(page, rajesh).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: /^Remove / }).click();
  await expect(rowOf(page, rajesh)).toHaveCount(0);
  await previewOf("second.txt", [["PERSON_1", 2]]);

  await remove("notice.txt");
  await previewOf("second.txt", [["PERSON_1", 1]]);
  await expect(rowOf(page, kumar)).toContainText("1 place");
});

test("a file where one of the spellings is readable is asked about the one value, and Hide gives it the merged row", async ({ page }) => {
  const texts = { ...files, "bank.txt": `Paid to ${kumar} on Monday.\n` };
  const paths = await reviewed(page, ["form16.txt", "notice.txt"], found, texts);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  await show(page, "notice.txt");
  await mergeAcross(page, kumar, rajesh);
  await approve(page, undefined);
  await addDocuments(page, await textFile("bank.txt", texts["bank.txt"]));
  await show(page, "bank.txt");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  const question = proposalGate(page).getByRole("listitem");
  await expect(question).toHaveCount(1);
  await expect(question).toContainText(`also ${kumar}`);
  await question.getByRole("button", { name: `Hide ${rajesh}` }).click();
  await expect(rowOf(page, rajesh)).toContainText(`also ${kumar}`);
});

test("a value typed another way in one file has one stand-in there with its merge, and a stand-in given before restores as it did", async ({ page }) => {
  const paths = await reviewed(page, ["notice.txt", "bank.txt"]);
  await show(page, "bank.txt");
  await showCleaned(page);
  await expect(page.locator("#page-1").getByRole("button", { name: "COMPANY_1", exact: true })).toHaveCount(1);
  await showOriginal(page);
  await show(page, "notice.txt");
  await pickAcross(page, kumar, firm);
  await expect(card(page).getByRole("radiogroup", { name: "Type" })).toHaveCount(1);
  await card(page).getByRole("button", { name: /^One value merge: / }).click();
  const notice = await sent(page, paths, "notice.txt", [kumar, kavita]);
  const standIn = /To (PERSON_\d)/.exec(notice)?.[1] ?? "";
  expect(await sent(page, paths, "bank.txt", [firm, sunita, arjun])).toContain(`Holder: ${standIn}\n`);
  await restorePasted(page, `COMPANY_1 is ${standIn}.`);
  await expect(restoreResult(page)).toHaveText(`${firm} is ${kumar}.`);

  // Another main spelling in a new version keeps the stand-in that went out.
  await show(page, "notice.txt");
  await newVersion(page);
  await rowOf(page, kumar).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitemradio", { name: firm }).click();
  await expect(rowOf(page, firm)).toContainText(`also ${kumar}`);
  expect(await sent(page, paths, "notice.txt", [kumar, kavita])).toBe(notice);
});

test("a later version writes the merges as its own draft has them, and an earlier version's file stays", async ({ page }) => {
  const paths = await reviewed(page, ["form16.txt", "notice.txt"]);
  await sent(page, paths, "form16.txt", [rajesh, deepa]);
  await show(page, "notice.txt");
  await mergeAcross(page, kumar, rajesh);
  const first = await sent(page, paths, "notice.txt", [kumar, kavita]);
  await newVersion(page);
  await split(page, rowOf(page, rajesh));
  expect(await sent(page, paths, "notice.txt", [kumar, kavita])).not.toContain("PERSON_1");
  expect(await read(paths, "notice.txt", await downloadFromVersions(page, 1, "pseudonymised"), [kumar, kavita])).toBe(first);
  await expect(valuesPanel(page)).toContainText(kumar);
});
