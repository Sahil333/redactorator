// Merging values (docs/designs/phased-workbench.md, section 5): any of them, by hand or found, on one
// page or two. "Merge with…" in a row's menu, or Cmd or Ctrl with a click, picks the first; plain
// clicks pick the others; a card shows a picture of each result, and a click on one merges: with the
// text between, or only the values. A merge holds through a reload, an approval, a later run and an
// update; another document is asked about it once; and it has a stand-in of its own. Every file is judged by the outside checker.
import { expect, type Page } from "@playwright/test";
import {
  approve, approveAndDownload, asks, documentId, downloadIn, drawBox, firstProject, fixturePath, inExplorer, linkStandIns, markText, messageWith, newVersion, openPdf, openStandIns, phaseBand,
  projectFolder, proposalGate, READER, restorePasted, restoreResult, review, saved, setMode, show, showOriginal, splitOff, standInRows, storedJson, storeUnderOlderReader, valuesPanel, writeStored,
} from "./app";
import { announced, chooseProfile, findingRows, nothingNewText, openWithModel, runAuto, runButton } from "./auto";
import { test } from "./coverage";
import { judge, regionOf } from "./oracle";
import { placesOf, wordPlaces } from "./places";
import {
  clickPlace, letter, linkOf, lostOnly, mergeCard, mergeWith, person, redoButton, regions, rowOf, runOn, split, statement, statementHits, undoButton, way,
} from "./shapes";

const names = fixturePath("fixtures/merge-names.pdf");
const [shams, hasan, priya] = ["Shams", "Hasan Rizvi", "Priya Natarajan"] as const;

/** Merges every place of "Shams" with every place of "Hasan Rizvi": their rows, picked in the list. */
async function mergeWhole(page: Page): Promise<void> {
  await mergeWith(page, rowOf(page, shams));
  await linkOf(page, hasan).click();
  await way(page, "Every place of each").click();
  await expect(mergeCard(page)).toHaveCount(0);
}

test("one last name, two people: in a table each first name merges with the last name under it, and each person has a stand-in of their own", async ({ page }) => {
  const form = fixturePath("fixtures/merge-form.pdf");
  await runOn(page, [form], { 0: [person("Mira"), person("Tomas"), person("Okafor")] });
  await expect(rowOf(page, "Okafor")).toContainText("3 places");
  await clickPlace(page, form, "Mira", 0, true);
  await clickPlace(page, form, "Okafor", 0);
  // Only what was clicked is picked, not the name's other places.
  await expect(page.locator("#page-1 [data-picked]")).toHaveCount(2);
  await way(page, "Only the values").click();
  await expect(rowOf(page, "Mira", "Okafor")).toContainText("2 places");
  await expect(rowOf(page, "Okafor")).toContainText("2 places");

  await clickPlace(page, form, "Tomas", 0, true);
  await clickPlace(page, form, "Okafor", 1);
  await way(page, "Only the values").click();
  await expect(rowOf(page, "Tomas", "Okafor")).toContainText("2 places");
  await expect(rowOf(page, "Mira", "Okafor")).toContainText("2 places");
  await expect(rowOf(page, "Okafor")).toContainText("1 place");

  // Unticked, one person is readable and the other stays hidden; Undo hides them again.
  await rowOf(page, "Tomas", "Okafor").getByRole("checkbox").first().uncheck();
  await lostOnly(form, await approveAndDownload(page), [...regions(form, "Mira"), ...regions(form, "Okafor", 0, 2)]);
  await newVersion(page);
  await rowOf(page, "Tomas", "Okafor").getByRole("checkbox").first().check();
  await saved(page);
  await page.reload();
  await expect(rowOf(page, "Tomas", "Okafor")).toContainText("2 places");
  await setMode(page, "Pseudonymise");
  const output = await approveAndDownload(page);
  // A stand-in is wider than the name: the table leaves it room, and the last line none.
  const standInAt = (text: string, nth: number, standIn: string) => {
    const [place] = wordPlaces(form, text).slice(nth);
    const [x0, y0, x1, y1] = place?.box ?? [0, 0, 1, 1];
    return { check: "stand-in" as const, region: regionOf([x0, y0, nth < 2 ? x1 + 50 : x1, y1], 1), standIn };
  };
  await judge(form, output, [
    { check: "absent", values: ["Mira", "Tomas", "Okafor"] },
    standInAt("Mira", 0, "PERSON_1"), standInAt("Tomas", 0, "PERSON_2"), standInAt("Okafor", 0, "PERSON_1"), standInAt("Okafor", 1, "PERSON_2"), standInAt("Okafor", 2, "PERSON_3"),
    { check: "metadata" },
  ]);
  await openStandIns(page);
  expect((await standInRows(page)).map((row) => row.slice(0, 2))).toEqual([["PERSON_1", "Mira Okafor"], ["PERSON_2", "Tomas Okafor"], ["PERSON_3", "Okafor"]]);
});

test("two parts side by side: the card says what to do, shows the one result, and merges them wherever they stand so", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await clickPlace(page, statement, shams, 0, true);
  await expect(mergeCard(page)).toContainText("Merge Shams with…");
  await expect(mergeCard(page)).toContainText("Click the other values, on the page or in the list.");
  await expect(rowOf(page, shams)).toContainText("Picked");
  // While values are picked a click picks, so no cross and no handle is in the way.
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect(page.locator('[data-place-cross]:not([class*="opacity-0"])')).toHaveCount(0);

  await clickPlace(page, statement, hasan);
  await expect(mergeCard(page)).toContainText("Merge 2 values");
  await expect(mergeCard(page).getByRole("button")).toHaveCount(2);
  await expect(way(page, "Merge into one").locator("[data-hides]")).toHaveText(["Shams Hasan Rizvi"]);
  await expect(way(page, "Merge into one").locator("[data-picture]")).toHaveText("I, Shams Hasan Rizvi, of 14 Park R…");
  await way(page, "Merge into one").click();

  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("2 places");
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("Merged");
  // The parts keep their places elsewhere.
  await expect(rowOf(page, shams)).toContainText("1 place");
  await expect(rowOf(page, hasan)).toContainText("2 places");
  await expect(page.getByRole("slider", { name: /^Start of the mark, place 1 of 2$/ })).toBeFocused();
  await expect(announced(page, "Merged Shams, Hasan Rizvi")).toBeAttached();

  await expect(undoButton(page)).toHaveAttribute("title", "Undo: merge of Shams Hasan Rizvi");
  await undoButton(page).click();
  await expect(rowOf(page, shams)).toContainText("3 places");
  await expect(linkOf(page, shams)).toHaveAttribute("aria-current", "true");
  await redoButton(page).click();
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("2 places");
});

test("with the text between, everything from the first to the last is hidden, whatever its type; Split makes only that text readable again", async ({ page }) => {
  await runOn(page, [statement], { ...statementHits, 0: [person(shams), person(hasan), { ...person(priya), identifier: "company", label: "company" }] });
  await clickPlace(page, statement, shams, 1, true);
  await clickPlace(page, statement, hasan, 1);
  // What is hidden already between the values is shown lighter.
  await expect(way(page, "Only the values").locator("[data-hides]")).toHaveText([shams, hasan]);
  await expect(way(page, "Only the values").locator("[data-picture]")).toHaveText(/^1\. Shams called Priya Natarajan and Hasan Rizvi on 3 March/);
  await expect(way(page, "With the text between").locator("[data-hides]")).toHaveText(["Shams called Priya Natarajan and Hasan Rizvi"]);
  await way(page, "With the text between").click();

  const between = "Shams called Priya Natarajan and Hasan Rizvi";
  await expect(rowOf(page, between)).toContainText("1 place");
  // The company between them stands nowhere else, so it is in no row now.
  await expect(rowOf(page, priya)).toHaveCount(0);
  await expect(rowOf(page, shams)).toContainText("2 places");
  const gone = [...regions(statement, between), ...regions(statement, shams), ...regions(statement, hasan), ...regions(statement, "Dev")];
  await lostOnly(statement, await approveAndDownload(page), gone);

  // Under the merged value everything is as it was, also after the approval and a reload.
  await newVersion(page);
  await saved(page);
  await page.reload();
  await split(page, rowOf(page, between));
  await expect(rowOf(page, priya)).toContainText("1 place");
  await expect(rowOf(page, shams)).toContainText("3 places");
  await lostOnly(statement, await approveAndDownload(page), [...regions(statement, shams), ...regions(statement, hasan), ...regions(statement, priya), ...regions(statement, "Dev")]);
});

test("only the values: one row with each value under the other, every place of both, and nothing between them hidden; the approval says nothing changed", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await approve(page, /9 values hidden/);
  await newVersion(page);
  await mergeWhole(page);
  await expect(rowOf(page, shams, hasan)).toContainText("7 places");
  await expect(linkOf(page, shams, hasan).locator("span")).toHaveText([shams, hasan]);
  await expect(rowOf(page, shams, hasan)).toContainText("Merged");
  await expect(linkOf(page, shams, hasan)).not.toContainText("…");
  const hidden = [shams, hasan, priya, "Leela", "Fernandes", "Mehta Rao", "MEERA K", "Dev Malhotra"].flatMap((text) => regions(statement, text));
  await approve(page, /Nothing has changed\./);
  await newVersion(page);
  // Its one box and its one type are for every place.
  await rowOf(page, shams, hasan).getByRole("checkbox").first().uncheck();
  await expect(rowOf(page, shams, hasan)).toContainText("7 places, left visible");
  await undoButton(page).click();
  await split(page, rowOf(page, shams, hasan));
  await expect(rowOf(page, shams)).toContainText("3 places");
  await expect(rowOf(page, hasan)).toContainText("4 places");
  await approve(page, /Nothing has changed\./);
  await newVersion(page);
  await lostOnly(statement, await approveAndDownload(page), [...hidden, ...regions(statement, "Dev", 1)]);
});

test("a value of each section merges with one marked by hand, over the pages; the row takes the first one's type and section", async ({ page }) => {
  await openWithModel(page, { hits: { 2: [person(priya)] } });
  await openPdf(page, names);
  await chooseProfile(page, []);
  const [road] = wordPlaces(names, "14 Park Road");
  if (road === undefined) throw new Error("No road");
  await markText(page, road.page, road.box, "Address");
  await runAuto(page);
  // Manual, Pattern and Model.
  await mergeWith(page, rowOf(page, "14 Park Road"));
  await linkOf(page, "4111 1111 1111 1111").click();
  await rowOf(page, priya).click();
  await expect(mergeCard(page).locator("[data-picture]")).toContainText("p. 1 14 Park Road");
  await expect(mergeCard(page).locator("[data-hides]")).toHaveText(["14 Park Road", priya, "4111 1111 1111 1111"]);
  await way(page, "Merge into one").click();
  const merged = rowOf(page, "14 Park Road", priya, "4111 1111 1111 1111");
  await expect(merged).toContainText("3 places");
  const manual = valuesPanel(page).getByRole("group", { name: "Manual" });
  await expect(manual.locator("li[data-row]")).toHaveCount(1);
  await expect(manual).toContainText("Address · 1");
  await expect(findingRows(page)).toHaveCount(0);
  await lostOnly(names, await approveAndDownload(page), ["14 Park Road", priya, "4111 1111 1111 1111"].flatMap((text) => regions(names, text)));
});

test("three values, the third while two are picked; one picked again is taken out; Escape and the cross cancel; a drawn box can't be picked", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await drawBox(page, 1, [300, 400, 360, 440], "Redacted");
  await linkOf(page, shams).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, "Box").click();
  await expect(announced(page, "A drawn box can't be merged.")).toBeAttached();
  await expect(mergeCard(page)).toContainText("Merge Shams with…");
  await linkOf(page, priya).click();
  // Above the card, which stands under the value picked last.
  await clickPlace(page, statement, hasan);
  await expect(mergeCard(page)).toContainText("Merge 3 values");
  await linkOf(page, priya).click();
  await expect(mergeCard(page)).toContainText("Merge 2 values");
  await page.keyboard.press("Escape");
  await expect(mergeCard(page)).toHaveCount(0);
  await expect(page.locator("[data-picked]")).toHaveCount(0);

  await clickPlace(page, statement, hasan, 1, true);
  await clickPlace(page, statement, hasan, 3);
  await expect(mergeCard(page)).toContainText("These are one value already.");
  await mergeCard(page).getByRole("button", { name: "Cancel" }).click();
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeFocused();

  // A value picked in the list stands for the place gone to last in it.
  await rowOf(page, hasan).getByRole("button", { name: "Next place of Hasan Rizvi" }).click();
  await rowOf(page, hasan).getByRole("button", { name: "Next place of Hasan Rizvi" }).click();
  await linkOf(page, hasan).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, priya).click();
  await expect(way(page, "With the text between").locator("[data-hides]")).toHaveText(["Priya Natarajan and Hasan Rizvi"]);
});

test("by the keyboard alone: from the menu, plain Enter picks, Tab reaches the card, and a screen reader hears each step", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await rowOf(page, shams).getByRole("button", { name: "More for Shams" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemcheckbox", { name: "Spread" })).toBeFocused();
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(announced(page, "Shams picked, 1 picked")).toBeAttached();
  await expect(linkOf(page, shams)).toBeFocused();
  await expect(linkOf(page, hasan)).toHaveAccessibleDescription("Enter picks it to merge, or takes it out. Escape cancels.");
  await linkOf(page, hasan).focus();
  await page.keyboard.press("Enter");
  await expect(announced(page, "Hasan Rizvi picked, 2 picked")).toBeAttached();
  await way(page, "Merge into one").focus();
  await page.keyboard.press("Enter");
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("2 places");
  await expect(page.getByRole("slider", { name: /^Start of the mark, place 1/ })).toBeFocused();

  await linkOf(page, priya).focus();
  await expect(linkOf(page, priya)).toHaveAccessibleDescription("Control+Enter, or Command+Enter on a Mac, picks it to merge with other values.");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(mergeCard(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(announced(page, "Priya Natarajan taken out, 0 picked")).toBeAttached();
  await expect(mergeCard(page)).toHaveCount(0);

  // The focus is left somewhere once the card, or the row split, goes.
  await linkOf(page, priya).press("ControlOrMeta+Enter");
  await mergeCard(page).getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Escape");
  await expect(mergeCard(page)).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeFocused();
  await rowOf(page, "Shams Hasan Rizvi").getByRole("button", { name: /^More for / }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: /^Split / }).press("Enter");
  await expect(rowOf(page, shams)).toContainText("3 places");
  await expect(valuesPanel(page).locator("li[data-row] a:focus")).toHaveCount(1);
});

test("a merge holds through a reload, a later run, Discard draft and an update of the app, and Split works after each", async ({ page }) => {
  await runOn(page, [statement], statementHits);
  await mergeWhole(page);
  const merged = rowOf(page, shams, hasan);
  await expect(merged).toContainText("7 places");
  await saved(page);
  await page.reload();
  await expect(merged).toContainText("7 places");
  // A run that finds the parts again offers neither.
  await runButton(page).click();
  await expect(messageWith(page, nothingNewText)).toBeVisible();
  await expect(merged).toContainText("7 places");

  await approve(page, /8 values hidden/);
  await newVersion(page);
  await split(page, merged);
  await expect(rowOf(page, shams)).toContainText("3 places");
  await phaseBand(page).getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard draft" }).click();
  await newVersion(page);
  await expect(merged).toContainText("7 places");

  // The stretch over "Leela" and "Fernandes", broken over two lines, is placed again by the update too.
  await clickPlace(page, statement, "Leela", 0, true);
  await clickPlace(page, statement, "Fernandes");
  await way(page, "Merge into one").click();
  await expect(rowOf(page, "Leela Fernandes")).toContainText("1 place");
  await saved(page);
  await documentId(page, firstProject, "merge-statement.pdf");
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await expect(merged).toContainText("7 places");
  await split(page, rowOf(page, "Leela Fernandes"));
  await expect(rowOf(page, "Leela")).toContainText("1 place");
  await split(page, merged);
  await expect(rowOf(page, hasan)).toContainText("4 places");
  await approve(page, /Nothing has changed\./);
});

test("a merge an earlier build stored with its findings opens as a merged row, which comes apart", async ({ page }) => {
  await runOn(page, [names], { 0: [person(shams), person(hasan)] });
  await saved(page);
  const state = `${await projectFolder(page, firstProject)}/.localguard/${READER}/findings-4/${await documentId(page, firstProject, "merge-names.pdf")}.model.state.json`;
  const stored = Object(await storedJson(page, state));
  await writeStored(page, state, JSON.stringify({ ...stored, changes: { "shams hasan rizvi": { joins: [["shams", "hasan rizvi"]], ticked: true, type: "person" } } }));
  await page.reload();
  await expect(rowOf(page, "Shams Hasan Rizvi")).toContainText("Merged");
  await split(page, rowOf(page, "Shams Hasan Rizvi"));
  await expect(rowOf(page, shams)).toContainText("3 places");
});

test("another document is asked about a merged value once: Hide makes the row there, Undo asks again, and Keep visible answers for each", async ({ page }) => {
  await openWithModel(page, { hits: statementHits });
  await openPdf(page, statement, letter);
  await chooseProfile(page, []);
  await review(page, "merge-letter.pdf");
  await show(page, "merge-statement.pdf");
  await runAuto(page);
  await mergeWhole(page);
  await approve(page, asks());
  await expect(inExplorer(page, "merge-letter.pdf")).toContainText("2 to check");
  await show(page, "merge-letter.pdf");
  const question = proposalGate(page).getByRole("listitem").filter({ hasText: shams });
  await expect(question).toHaveCount(1);
  await expect(question.locator("button").first().locator("span")).toHaveText([shams, hasan]);
  await expect(question).toContainText("3 places");
  await question.getByRole("button", { name: "Hide Shams and Hasan Rizvi" }).click();
  await expect(rowOf(page, shams, hasan)).toContainText("3 places");
  await expect(rowOf(page, shams, hasan)).toContainText("From another document");
  await undoButton(page).click();
  await expect(question).toHaveCount(1);
  await question.getByRole("button", { name: "Keep Shams and Hasan Rizvi visible" }).click();
  await expect(question).toHaveCount(0);
  await expect(valuesPanel(page).locator("li[data-row]")).toHaveCount(0);
  await undoButton(page).click();
  await question.getByRole("button", { name: "Hide Shams and Hasan Rizvi" }).click();
  await proposalGate(page).getByRole("button", { name: `Keep ${priya} visible` }).click();
  await lostOnly(letter, await approveAndDownload(page), [...regions(letter, shams), ...regions(letter, hasan)]);
});

test("a value found and ticked there joins the row Hide makes: a click on its place selects the row, and both are written with one stand-in", async ({ page }) => {
  await openWithModel(page, { hits: statementHits });
  await openPdf(page, statement, letter);
  await chooseProfile(page, []);
  await show(page, "merge-letter.pdf");
  await runAuto(page);
  await rowOf(page, hasan).getByRole("checkbox").first().uncheck();
  await show(page, "merge-statement.pdf");
  await runAuto(page);
  await mergeWhole(page);
  await approve(page, asks());
  await show(page, "merge-letter.pdf");
  // Keep visible is an answer about "Hasan Rizvi", the one readable here: "Shams" stays hidden.
  await proposalGate(page).getByRole("button", { name: "Keep Shams and Hasan Rizvi visible" }).click();
  await expect(rowOf(page, shams).getByRole("checkbox").first()).toBeChecked();
  await undoButton(page).click();
  await proposalGate(page).getByRole("button", { name: "Hide Shams and Hasan Rizvi" }).click();
  const merged = rowOf(page, shams, hasan);
  await expect(merged).toContainText("3 places");
  await clickPlace(page, letter, shams, 1);
  await expect(linkOf(page, shams, hasan)).toHaveAttribute("aria-current", "true");
  await setMode(page, "Pseudonymise");
  await approveAndDownload(page);
  await openStandIns(page);
  expect((await standInRows(page)).filter(([, text]) => text?.includes(shams))).toHaveLength(1);
});

test("a document that holds only one of the values is asked too, by both names; hidden there, a stand-in says the whole", async ({ page }) => {
  const ageLease = fixturePath("fixtures/age-lease.pdf");
  await openWithModel(page, { hits: { 0: [person("Dana Whitlock"), person("Invoice")] } });
  await openPdf(page, fixturePath("fixtures/age-invoice.pdf"), ageLease);
  await chooseProfile(page, []);
  await review(page, "age-lease.pdf");
  await show(page, "age-invoice.pdf");
  await runAuto(page);
  await linkOf(page, "Dana Whitlock").click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, "Invoice").click();
  await way(page, "Only the values").click();
  await approve(page, asks());
  await show(page, "age-lease.pdf");
  // "Dana Whitlock" stands once in the lease, "Invoice" nowhere.
  const question = proposalGate(page).getByRole("listitem");
  await expect(question).toHaveCount(1);
  await expect(question.locator("button").first().locator("span")).toHaveText(["Invoice", "Dana Whitlock"]);
  await expect(question).toContainText("1 place");
  await question.getByRole("button", { name: /^Hide / }).click();
  await expect(rowOf(page, "Dana Whitlock")).toContainText("1 place");
  await setMode(page, "Pseudonymise");
  const output = await approveAndDownload(page);
  await judge(ageLease, output, [{ check: "absent", values: ["Dana Whitlock"] }, { check: "stand-in", region: regions(ageLease, "Dana Whitlock")[0] ?? regionOf([0, 0, 1, 1], 1), standIn: "PERSON_1" }, { check: "metadata" }]);
  await openStandIns(page);
  expect((await standInRows(page))[0]?.slice(0, 2)).toEqual(["PERSON_1", "Invoice Dana Whitlock"]);
});

test("pseudonymised, each value of a merge has one stand-in, one for two side by side, which Restore gives the whole name; the parts' own stand-ins stay", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [person(shams), person(hasan)] } });
  await openPdf(page, statement);
  await chooseProfile(page, []);
  await runAuto(page);
  // A file made before the merge gave each part a stand-in of its own.
  await setMode(page, "Pseudonymise");
  await approve(page, /2 values hidden/);
  await downloadIn(page, "Pseudonymise");
  await showOriginal(page);
  await newVersion(page);
  await mergeWhole(page);
  const output = await approveAndDownload(page);
  const third = "PERSON_3";
  expect(placesOf(output, third)).toHaveLength(3);
  expect(placesOf(output, "PERSON_1")).toHaveLength(0);
  await judge(statement, output, [
    { check: "absent", values: [shams, hasan] },
    // "I, Shams Hasan Rizvi," is one stand-in; "Shams called … and Hasan Rizvi" is two.
    { check: "stand-in", region: regions(statement, "Shams Hasan Rizvi", 0)[0] ?? regionOf([0, 0, 1, 1], 1), standIn: third },
    { check: "stand-in", region: regions(statement, shams, 1)[0] ?? regionOf([0, 0, 1, 1], 1), standIn: third },
    { check: "stand-in", region: regions(statement, hasan, 1)[0] ?? regionOf([0, 0, 1, 1], 1), standIn: third },
    { check: "kept", values: ["called Priya Natarajan and"] },
    { check: "metadata" },
  ]);
  await openStandIns(page);
  expect((await standInRows(page)).map((cells) => cells.slice(0, 2))).toEqual([[third, "Shams Hasan Rizvi"]]);
  // A reply to either file restores: the first stand-ins say what they said.
  await restorePasted(page, "PERSON_3 called. PERSON_1 and PERSON_2 did not.");
  await expect(restoreResult(page)).toContainText("Shams Hasan Rizvi called. Shams and Hasan Rizvi did not.");
});

test("a merge is one document's: Shams keeps its own stand-in in another, and Link others into this and Split off work on the merged one", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [person(shams), person(hasan)] } });
  await openPdf(page, statement, letter);
  await chooseProfile(page, []);
  await show(page, "merge-letter.pdf");
  const [first] = wordPlaces(letter, shams);
  if (first === undefined) throw new Error("No Shams");
  await markText(page, first.page, first.box, "Person");
  await setMode(page, "Pseudonymise");
  await downloadIn(page, "Pseudonymise");
  await show(page, "merge-statement.pdf");
  await runAuto(page);
  await mergeWhole(page);
  await approveAndDownload(page);
  await openStandIns(page);
  const table = async () => (await standInRows(page)).map((cells) => cells.slice(0, 2));
  expect(await table()).toEqual([["PERSON_1", shams], ["PERSON_2", "Shams Hasan Rizvi"]]);
  await linkStandIns(page, "PERSON_2", ["PERSON_1"]);
  expect(await table()).toEqual([["PERSON_2", `Shams Hasan Rizvi | ${shams}`]]);
  await splitOff(page, shams);
  expect(await table()).toEqual([["PERSON_1", shams], ["PERSON_2", "Shams Hasan Rizvi"]]);
});
