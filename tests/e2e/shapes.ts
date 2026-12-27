// The two documents the owner merged values and moved edges in (tests/oracle/README.md,
// merge-statement.pdf and merge-letter.pdf), and what the tests of both do with the list.
import { expect, type Locator, type Page } from "@playwright/test";
import { fixturePath, openPdf, valuesPanel } from "./app";
import { chooseProfile, openWithModel, runAuto, throughSurface } from "./auto";
import type { FakeModelHit, FakeModelPlan } from "./fakes";
import { judge, regionOf, type Region } from "./oracle";
import { wordPlaces } from "./places";

export const statement = fixturePath("fixtures/merge-statement.pdf");
export const letter = fixturePath("fixtures/merge-letter.pdf");

export const person = (text: string): FakeModelHit => ({ text, identifier: "person", label: "person", strong: true });

/** What the fake model finds in the statement, each value where it first stands on its page. */
export const statementHits: NonNullable<FakeModelPlan["hits"]> = {
  0: [person("Shams"), person("Hasan Rizvi"), person("Priya Natarajan"), person("Leela"), person("Fernandes"), person("Mehta Rao"), person("MEERA K"), person("Dev Malhotra")],
  1: [person("Dev")],
};

/** Opens `files` with the model finding `hits`, and runs Auto with no patterns on the one in front. */
export async function runOn(page: Page, files: readonly [string, ...string[]], hits: NonNullable<FakeModelPlan["hits"]>): Promise<void> {
  await openWithModel(page, { hits });
  await openPdf(page, ...files);
  await chooseProfile(page, []);
  await runAuto(page);
}

/** The row named `name`: a value, or the whole text of merged ones. */
export const rowOf = (page: Page, name: string): Locator => valuesPanel(page).locator("li[data-row]").filter({ has: page.getByRole("link", { name, exact: true }) });
export const linkOf = (page: Page, name: string): Locator => rowOf(page, name).getByRole("link");

/** Every row as its name and how many places it has: "Shams: 3 places". */
export const rows = (page: Page): Promise<string[]> =>
  valuesPanel(page)
    .locator("li[data-row]")
    .evaluateAll((all) =>
      all.map((row) => {
        const places = /\d+ (?:of \d+ )?places?(?:, left visible)?/.exec(row.textContent ?? "")?.[0] ?? "";
        return `${row.querySelector("a")?.textContent ?? ""}: ${places}`;
      }),
    );

/** The place of `text` that stands `nth` on its pages, found or marked, drawn. */
export async function placeOn(page: Page, file: string, text: string, nth = 0): Promise<{ readonly page: number; readonly at: Locator }> {
  const place = wordPlaces(file, text)[nth];
  if (place === undefined) throw new Error(`No place ${nth} of ${text}`);
  const sheet = page.locator(`#page-${place.page}`);
  await sheet.scrollIntoViewIfNeeded();
  const [x0, y0, x1, y1] = place.box;
  // Found or marked, a place is drawn over its letters: the one whose middle is the letters'.
  const all = sheet.locator('[data-finding], [data-unticked], [id^="mark-"]');
  let found: number | undefined;
  await expect(async () => {
    found = await all.evaluateAll(
      (drawn, [x, y, wide]) =>
        drawn.findIndex((each) => {
          const frame = each.closest(".page-sheet");
          const box = each.getBoundingClientRect();
          const over = frame?.getBoundingClientRect();
          if (frame === null || over === undefined) return false;
          const scale = over.width / Number(frame.getAttribute("data-points-wide"));
          const [left, top] = [(box.left - over.left) / scale, (box.top - over.top) / scale];
          return Math.abs(left + box.width / scale / 2 - x) < 2 && Math.abs(top + box.height / scale / 2 - y) < 4 && Math.abs(box.width / scale - wide) < 3;
        }),
      [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0] as const,
    );
    expect(found).toBeGreaterThanOrEqual(0);
  }).toPass();
  return { page: place.page, at: all.nth(found ?? 0) };
}

/** Clicks the `nth` place of `text` on its page; the first of several to merge with Cmd or Ctrl. */
export async function clickPlace(page: Page, file: string, text: string, nth = 0, picks = false): Promise<void> {
  const { at } = await placeOn(page, file, text, nth);
  await at.click({ ...throughSurface, ...(picks && { modifiers: ["ControlOrMeta"] }) });
}

export const mergeCard = (page: Page): Locator => page.getByRole("dialog", { name: "Merge", exact: true });
/** The three merges, and the plain one where the first two would give the same. */
type MergeName = "Fill merge" | "Concatenate merge" | "One value merge" | "Merge";
/** The pill's button where there is a choice, which opens the ways. */
export const chooseMerge = (page: Page): Locator => mergeCard(page).getByRole("button", { name: "Merge…", exact: true });
/** A way to merge, among those the card opens, by the words over its picture. */
export const way = (page: Page, words: MergeName): Locator => mergeCard(page).locator("[data-option]").filter({ has: page.locator("b", { hasText: new RegExp(`^${words}$`) }) });
/** The pill's button, by the merge it does in one press. */
export const quickMerge = (page: Page, words: MergeName): Locator => mergeCard(page).getByRole("button", { name: words, exact: true });
/** Opens the ways to merge: by "Merge…", or by the arrow beside the button that does the likeliest. */
export const openWays = (page: Page): Promise<void> => mergeCard(page).getByRole("button", { name: /^(Merge…|Other ways to merge)$/ }).click();
/** Merges the values picked as `words` says: in one press where that is the likeliest way, else among the ways. */
export async function merge(page: Page, words: MergeName = "Merge"): Promise<void> {
  if ((await quickMerge(page, words).count()) > 0) await quickMerge(page, words).click();
  else {
    await openWays(page);
    if (words === "One value merge") await way(page, words).getByRole("button", { name: /^One value merge: / }).click();
    else await way(page, words).click();
  }
  await expect(mergeCard(page)).toHaveCount(0);
}
export const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
export const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });

/** Picks a value by "Merge with…" in its row's menu. */
export async function mergeWith(page: Page, row: Locator): Promise<void> {
  await row.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: /^Merge .* with other values$/ }).click();
  await expect(mergeCard(page)).toBeVisible();
}

export async function split(page: Page, row: Locator): Promise<void> {
  await row.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: /^Split / }).click();
}

export const regions = (file: string, text: string, ...nths: readonly number[]): Region[] => {
  const all = wordPlaces(file, text).map(({ page, box }) => regionOf(box, page));
  return nths.length === 0 ? all : nths.flatMap((nth) => all[nth] ?? []);
};

/** Has the outside checker say that `output`, made from `input`, lost the letters at `gone` and no others. */
export async function lostOnly(input: string, output: string, gone: readonly Region[]): Promise<void> {
  await judge(input, output, [{ check: "glyphs-absent", regions: gone }, { check: "positions", words: [], exceptions: gone }, { check: "metadata" }]);
}
