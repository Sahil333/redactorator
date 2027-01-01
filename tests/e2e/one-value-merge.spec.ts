// The one value merge (docs/designs/phased-workbench.md, section 5, "One value, spelled in several
// ways"): one name that a form spells out in boxes, prints in full and misreads once is one row, named
// by its main spelling, whose spellings each go on spreading by their own text; it has one stand-in,
// here and where another document hides it, and Restore writes the main spelling at each place. Every
// approved file is judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import {
  approve, approveAndDownload, asks, downloadFromVersions, downloadVersionFile, fixturePath, inExplorer, newVersion, openStandIns, proposalGate, restorePasted, restoreResult, saved, setMode, show, standInRows, valuesPanel,
} from "./app";
import { announced } from "./auto";
import { test } from "./coverage";
import { judge, regionOf } from "./oracle";
import { wordPlaces } from "./places";
import { chooseMerge, clickPlace, linkOf, lostOnly, merge, mergeCard, openWays, person, quickMerge, redoButton, regions, rowOf, runOn, split, undoButton, way } from "./shapes";

const [form, letter] = [fixturePath("fixtures/spelled-form.pdf"), fixturePath("fixtures/spelled-letter.pdf")];
const [first, last, boxed, full, misread, other] = ["N O R A", "O K A F O R", "N O R A O K A F O R", "NORA OKAFOR", "NORA 0KAFOR", "Tomas Berg"] as const;
const places = (...texts: readonly string[]) => texts.flatMap((text) => regions(form, text));

/** Runs Auto on the form, which lists the name in full as an address, as a model may, and merges the two rows of boxes into one name. */
async function formRun(page: Page, more: readonly string[] = []): Promise<void> {
  await runOn(page, [form, ...more], {
    0: [person(first), person(last), { ...person(full), identifier: "address", label: "address" }, person(other)],
    1: [person(misread)],
  });
  await linkOf(page, first).click({ modifiers: ["ControlOrMeta"] });
  await linkOf(page, last).click();
  await merge(page, "Concatenate merge");
  await expect(rowOf(page, boxed)).toContainText("2 places");
}

/** Picks the rows `names` in the list. */
async function pick(page: Page, ...names: readonly [string, ...string[]]): Promise<void> {
  await linkOf(page, names[0]).click({ modifiers: ["ControlOrMeta"] });
  for (const name of names.slice(1)) await linkOf(page, name).click();
}

/** Where the stand-in for the place of `text` numbered `nth` of `file` is judged: it may run on into the blank paper after it. */
function standInAt(file: string, text: string, nth: number, standIn: string) {
  const [place] = wordPlaces(file, text).slice(nth);
  const [x0, y0, x1, y1] = place?.box ?? [0, 0, 1, 1];
  return { check: "stand-in" as const, region: regionOf([x0, y0, Math.max(x1, x0 + 64), y1], place?.page ?? 1), standIn };
}

test("a name in boxes and the same name in full read alike: one press makes them one value, with one type and one stand-in, asked about once elsewhere, and restored by the main spelling", async ({ page }) => {
  await formRun(page, [letter]);
  await pick(page, boxed, full);
  // It takes every place of both, says so, and shows them all picked.
  await expect(mergeCard(page)).toContainText("All 5 places, pages 1–2");
  await expect(rowOf(page, full)).toContainText("Picked · all 3 places");
  await expect(page.locator("#page-1 [data-picked]")).toHaveCount(4);
  await quickMerge(page, "One value merge").click();

  const row = rowOf(page, full);
  await expect(row).toContainText(`also ${boxed}`);
  await expect(row).toContainText("Person · 5 places");
  await expect(row).toContainText("One value merge");
  await expect(rowOf(page, boxed)).toHaveCount(0);
  await expect(undoButton(page)).toHaveAttribute("title", `Undo: one value merge of ${full}`);
  await expect(announced(page, `One value merge: ${full}, 2 spellings`)).toBeAttached();

  // One box ticks them all; the row, its merge and its spellings hold through a reload.
  await row.getByRole("checkbox").first().uncheck();
  await expect(row).toContainText("5 places, left visible");
  await undoButton(page).click();
  await saved(page);
  await page.reload();
  await expect(rowOf(page, full)).toContainText(`also ${boxed}`);

  await setMode(page, "Pseudonymise");
  // Of one value, one row: the name in full or in boxes, the misread name and the other person.
  await approve(page, /3 values hidden/);
  await lostOnly(form, await downloadVersionFile(page, "redacted"), places(first, last, full, misread, other));
  const output = await downloadVersionFile(page, "pseudonymised");
  await judge(form, output, [
    { check: "absent", values: [full, misread, other] },
    standInAt(form, first, 0, "PERSON_1"),
    standInAt(form, last, 0, "PERSON_1"),
    standInAt(form, full, 0, "PERSON_1"),
    standInAt(form, full, 1, "PERSON_1"),
    standInAt(form, full, 2, "PERSON_1"),
    { check: "metadata" },
  ]);
  await openStandIns(page);
  // The merge's spellings are taken apart in the list, not in the table.
  await expect(valuesPanel(page).getByRole("button", { name: /^Split off/ })).toHaveCount(0);
  expect((await standInRows(page)).find(([standIn]) => standIn === "PERSON_1")?.[1]).toContain(boxed);
  await restorePasted(page, "PERSON_1 agreed to the rules.");
  await expect(restoreResult(page)).toContainText(`${full} agreed to the rules.`);
});

test("another document that holds two of the spellings asks once about the one value; Hide hides each as a row of its own, and both have the same stand-in", async ({ page }) => {
  await formRun(page, [letter]);
  await pick(page, full, misread);
  await merge(page, "One value merge");
  await approve(page, asks());
  await expect(inExplorer(page, "spelled-letter.pdf")).not.toContainText("to check");
  await show(page, "spelled-letter.pdf");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  const question = proposalGate(page).getByRole("listitem");
  await expect(question).toHaveCount(1);
  await expect(question).toContainText(full);
  await expect(question).toContainText(`also ${misread}`);
  await expect(question).toContainText("2 places");
  await question.getByRole("button", { name: `Hide ${full}` }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(rowOf(page, full)).toContainText("Person · 1 place");
  await expect(rowOf(page, misread)).toContainText("Person · 1 place");
  await approve(page, undefined);
  await setMode(page, "Pseudonymise");
  const output = await downloadVersionFile(page, "pseudonymised");
  await judge(letter, output, [{ check: "absent", values: [full, misread] }, standInAt(letter, full, 0, "PERSON_1"), standInAt(letter, misread, 0, "PERSON_1"), { check: "metadata" }]);
});

test("Keep visible answers for every spelling of the value at once, and all stay readable", async ({ page }) => {
  await formRun(page, [letter]);
  await pick(page, full, misread);
  await merge(page, "One value merge");
  await approve(page, asks());
  await show(page, "spelled-letter.pdf");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await proposalGate(page).getByRole("button", { name: /^Keep .*visible$/ }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await saved(page);
  await page.reload();
  await show(page, "spelled-letter.pdf");
  await expect(proposalGate(page)).toHaveCount(0);
  await approve(page, undefined);
  await lostOnly(letter, await downloadVersionFile(page, "redacted"), []);
});

test("the pill's button makes the merge chosen in the open card, with its main spelling and its type", async ({ page }) => {
  await formRun(page);
  await pick(page, boxed, full);
  await openWays(page);
  await way(page, "One value merge").getByText(boxed, { exact: true }).click();
  await way(page, "One value merge").getByText("Address", { exact: true }).click();
  await quickMerge(page, "One value merge").click();
  await expect(rowOf(page, boxed)).toContainText(`also ${full}`);
  await expect(rowOf(page, boxed)).toContainText("Address · 5 places");
});

test("in the card the main spelling and the type are chosen; a third spelling joins later and leaves the main one; the menu changes it; Split gives each row back with its type", async ({ page }) => {
  await formRun(page);
  await pick(page, boxed, full);
  await openWays(page);
  const card = way(page, "One value merge");
  // First, as they read alike, with the spelling that is not spaced out offered, and the type of a person.
  await expect(mergeCard(page).locator("[data-option]").first()).toHaveAttribute("data-option", "one");
  await expect(card.getByRole("radio", { name: full, exact: true })).toBeChecked();
  await expect(card.getByRole("radio", { name: "Person", exact: true })).toBeChecked();
  await expect(card).toContainText("all 5 places");
  await card.getByText(boxed, { exact: true }).click();
  await card.getByText("Address", { exact: true }).click();
  await card.getByRole("button", { name: `One value merge: ${boxed}, all 5 places` }).click();
  const row = (name: string) => rowOf(page, name);
  await expect(row(boxed)).toContainText(`also ${full}`);
  await expect(row(boxed)).toContainText("Address · 5 places");

  // A third, misread: the merge keeps its main spelling.
  await pick(page, misread, boxed);
  await openWays(page);
  await expect(way(page, "One value merge").getByRole("radio", { name: boxed, exact: true })).toBeChecked();
  await way(page, "One value merge").getByRole("button", { name: /^One value merge: / }).click();
  await expect(row(boxed)).toContainText("6 places");
  await expect(row(boxed)).toContainText("Person · 6 places");

  await row(boxed).getByRole("button", { name: /^More for / }).click();
  await expect(page.getByRole("menuitemradio", { name: boxed, exact: true })).toBeChecked();
  await page.getByRole("menuitemradio", { name: full, exact: true }).click();
  await expect(row(full)).toContainText("6 places");
  await undoButton(page).click();
  await expect(row(boxed)).toContainText("6 places");
  await redoButton(page).click();

  await split(page, row(full));
  await expect(row(full)).toContainText("Address · 3 places");
  await expect(row(misread)).toContainText("Person · 1 place");
  // The name in boxes is still the merge it was, which comes apart in turn.
  await expect(row(boxed)).toContainText("Concatenate merge");
  await split(page, row(boxed));
  await expect(row(first)).toContainText("Person · 1 place");
  // Taken apart before any file, it leaves no trace among the stand-ins.
  await setMode(page, "Pseudonymise");
  await approveAndDownload(page);
  await openStandIns(page);
  expect((await standInRows(page)).map(([, spellings]) => spellings).toSorted()).toEqual([first, misread, full, last, other].toSorted());
});

test("an edge moved in one spelling keeps it in the value, by its new text, until Undo", async ({ page }) => {
  await formRun(page);
  await pick(page, full, misread);
  await merge(page, "One value merge");
  await clickPlace(page, form, misread);
  const end = page.getByRole("slider", { name: /^End of the mark, place 3 of/ });
  await end.focus();
  for (const _ of " in") await page.keyboard.press("ArrowRight");
  await end.blur();
  await expect(rowOf(page, full)).toContainText(`also ${misread} in`);
  await expect(rowOf(page, full)).toContainText("4 places");
  await undoButton(page).click();
  await expect(rowOf(page, full)).toContainText(new RegExp(`also ${misread}(?! in)`));
});

test("pointing at another merge shows what it takes, and it stays chosen as the arrows move the pick and the card folds away", async ({ page }) => {
  await formRun(page);
  await pick(page, boxed, full);
  await openWays(page);
  await way(page, "Concatenate merge").hover();
  await expect(rowOf(page, full)).toContainText("Picked · 1 of 3");
  await expect(mergeCard(page)).toContainText("2 picked");
  await expect(quickMerge(page, "Concatenate merge")).toBeVisible();
  await rowOf(page, full).getByRole("button", { name: `Next place of ${full}` }).click();
  await expect(way(page, "Concatenate merge")).toHaveCount(0);
  await expect(rowOf(page, full)).toContainText("Picked · 2 of 3");
  await expect(quickMerge(page, "Concatenate merge")).toBeVisible();
  // Closed by its arrow, the card lets go of it.
  await openWays(page);
  await openWays(page);
  await expect(quickMerge(page, "One value merge")).toBeVisible();
  await expect(rowOf(page, full)).toContainText("Picked · all 3 places");
  // A press on a place of one takes the whole value out.
  await clickPlace(page, form, full, 1);
  await expect(mergeCard(page)).toContainText("picked. Click the others.");
  // Names that differ have no likely merge.
  await linkOf(page, other).click();
  await expect(chooseMerge(page)).toBeVisible();
  await openWays(page);
  await expect(mergeCard(page).locator("[data-option]").last()).toHaveAttribute("data-option", "one");
});

/** Where each of `drawn` starts and ends, by page, in CSS pixels from its page's corner. */
const spots = (drawn: Locator): Promise<{ readonly page: string; readonly from: number; readonly to: number; readonly top: number }[]> =>
  drawn.evaluateAll((all) =>
    all.map((each) => {
      const sheet = each.closest(".page-sheet");
      const [box, over] = [each.getBoundingClientRect(), sheet?.getBoundingClientRect()];
      if (over === undefined) throw new Error("Drawn on no page");
      return { page: each.closest('[id^="page-"]')?.id ?? "", from: Math.round(box.left - over.left), to: Math.round(box.right - over.left), top: Math.round(box.top - over.top) };
    }),
  );

/** The places the pages show as picked. */
async function shownPicked(page: Page) {
  const all = await spots(page.locator(".page-sheet [data-picked]"));
  return { spots: all, count: all.length };
}

/** Where each place of the row selected, the one just merged, starts: at its first edge handle. */
const mergedStarts = (page: Page) => spots(page.getByRole("slider", { name: /^Start of the mark, place \d+ of/ }));

for (const by of ["the pointer", "focus"] as const)
  for (const moved of [false, true])
    for (const { words, merged } of [
      { words: "One value merge", merged: full },
      { words: "Concatenate merge", merged: `${boxed} ${full}` },
    ] as const)
      test(`${words} chosen by ${by}${moved ? ", the pick then moved," : ""} merges exactly the places shown as picked, and says how many`, async ({ page }) => {
        await formRun(page);
        await pick(page, boxed, full);
        await openWays(page);
        // First another, so that the way is chosen anew.
        for (const each of [words === "One value merge" ? "Fill merge" : "One value merge", words] as const) {
          if (by === "the pointer") await way(page, each).hover();
          else await way(page, each).locator("input:checked, [data-way]").first().focus();
        }
        const count = words === "One value merge" ? "all 5 places" : "2 picked";
        await expect(announced(page, `${words}, ${count}`)).toBeAttached();
        if (moved) {
          await rowOf(page, full).getByRole("button", { name: `Next place of ${full}` }).click();
          await expect(way(page, words)).toHaveCount(0);
        }
        const shown = await shownPicked(page);
        expect(shown.count).toBe(words === "One value merge" ? 5 : 3);
        await quickMerge(page, words).click();
        await expect(rowOf(page, merged)).toContainText(`${shown.count} places`);
        await expect(rowOf(page, merged)).toContainText(words);
        const starts = await mergedStarts(page);
        // Each place merged starts where one shown as picked did, and none other.
        for (const start of starts) expect(shown.spots.some((spot) => spot.page === start.page && Math.abs(spot.from - (start.from + start.to) / 2) < 8 && Math.abs(spot.top - start.top) < 12)).toBe(true);
        expect(new Set(starts.map(({ page: at, from, top }) => `${at} ${from} ${top}`)).size).toBe(shown.count);
      });

for (const by of ["the pointer", "focus"] as const)
  test(`Fill merge chosen by ${by} hides from the first place shown as picked to the last`, async ({ page }) => {
    await formRun(page);
    await pick(page, full, other);
    await openWays(page);
    if (by === "the pointer") await way(page, "Fill merge").hover();
    else await way(page, "Fill merge").locator("[data-way]").focus();
    await expect(announced(page, "Fill merge, 2 picked")).toBeAttached();
    const shown = await shownPicked(page);
    expect(shown.count).toBe(2);
    if (by === "focus") await page.keyboard.press("Enter");
    else await way(page, "Fill merge").locator("[data-way]").click();
    const start = page.getByRole("slider", { name: /^Start of the mark, place 1 of/ });
    const end = page.getByRole("slider", { name: /^End of the mark, place 1 of/ });
    const [[from], [to]] = [await spots(start), await spots(end)];
    const [head, tail] = shown.spots.toSorted((a, b) => a.top - b.top || a.from - b.from);
    if (from === undefined || to === undefined || head === undefined || tail === undefined) throw new Error("Nothing merged");
    expect(Math.abs((from.from + from.to) / 2 - head.from)).toBeLessThan(8);
    expect(Math.abs((to.from + to.to) / 2 - tail.to)).toBeLessThan(8);
    expect(Math.abs(to.top - tail.top)).toBeLessThan(12);
  });

test("with Fill merge chosen, a pick moved to another page turns the pill to Concatenate merge, for the places shown as picked", async ({ page }) => {
  await formRun(page);
  await pick(page, full, other);
  await openWays(page);
  await way(page, "Fill merge").hover();
  await rowOf(page, other).getByRole("button", { name: `Next place of ${other}` }).click();
  await expect(quickMerge(page, "Concatenate merge")).toBeVisible();
  await expect(rowOf(page, other)).toContainText("Picked · 2 of 2");
  const shown = await shownPicked(page);
  expect(shown.spots.map(({ page: at }) => at).toSorted()).toEqual(["page-1", "page-2"]);
  await quickMerge(page, "Concatenate merge").click();
  await expect(rowOf(page, `${full} ${other}`)).toContainText("2 places");
});

test("by the keyboard: the arrow opens the ways, the arrow keys choose the main spelling, Enter merges, and each way says what it does", async ({ page }) => {
  await formRun(page);
  await linkOf(page, boxed).press("ControlOrMeta+Enter");
  await linkOf(page, full).press("Enter");
  await mergeCard(page).getByRole("button", { name: "Other ways to merge" }).press("Enter");
  const card = way(page, "One value merge");
  await expect(card.getByRole("radio", { name: full, exact: true })).toBeFocused();
  await expect(card.getByRole("group", { name: "Which is the main spelling?" })).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(card.getByRole("radio", { name: boxed, exact: true })).toBeChecked();
  const hint = way(page, "Fill merge").getByRole("button", { name: "Hides everything from the first value to the last." });
  await hint.focus();
  await expect(page.getByRole("tooltip", { includeHidden: true }).filter({ visible: true })).toHaveText("Hides everything from the first value to the last.");
  // Escape puts the words away before it closes the card.
  await page.keyboard.press("Escape");
  await expect(card).toBeVisible();
  await card.getByRole("radio", { name: boxed, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(rowOf(page, boxed)).toContainText(`also ${full}`);
});

test("a version's own spellings write its pseudonymised file, whatever its draft has made of them since", async ({ page }) => {
  await formRun(page);
  await pick(page, boxed, full);
  await merge(page, "One value merge");
  await approve(page, undefined);
  await newVersion(page);
  await split(page, rowOf(page, full));
  const output = await downloadFromVersions(page, 1, "pseudonymised");
  await judge(form, output, [standInAt(form, first, 0, "PERSON_1"), standInAt(form, full, 0, "PERSON_1"), { check: "metadata" }]);
});
