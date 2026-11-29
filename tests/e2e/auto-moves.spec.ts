// A move of one place's edges applies wherever the text it adds or removes is present, and leaves
// every other place as it was; rows never join, and a row's title stays the value as found
// (docs/designs/auto-mode-polish.md, piece 1). Run with the real medical pack; the download of
// one finding whose places end with different spans is judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { applyAndDownload, fixturePath, marks, openApp, openPdf, printTypes, saved } from "./app";
import { chooseProfile, findingRows, findingsPanel, runButton } from "./auto";
import { test } from "./coverage";
import { judge } from "./oracle";

const movesPdf = fixturePath("fixtures/auto-moves.pdf");

// auto-moves.pdf (tests/oracle/README.md): the card after "Card No." twice, with "active" and
// "closed" after it, and after "Ref" once; the member ID "MBR-44718290", and "44718290" alone.
const card = "4000 0566 5566 5556";
const member = "MBR-44718290";
const memberNumber = "44718290";

/** The edge handle `edge` at the `place`th of the selected finding's `of` places. */
const handle = (page: Page, edge: "Start" | "End", place: number, of: number): Locator =>
  page.getByRole("slider", { name: `${edge} of the finding, place ${place} of ${of}`, exact: true });

/** The text each place of the selected finding would remove, as its start handles tell a screen reader. */
const spanTexts = (page: Page): Promise<(string | null)[]> =>
  page.getByRole("slider", { name: /^Start of the finding/ }).evaluateAll((handles) => handles.map((each) => each.getAttribute("aria-valuetext")));

/** Each row's title: the value as found. */
const titles = (page: Page): Promise<(string | null)[]> => findingRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-text")));

async function press(page: Page, key: "ArrowLeft" | "ArrowRight", times: number): Promise<void> {
  for (let at = 0; at < times; at++) await page.keyboard.press(key);
}

/** Opens auto-moves.pdf, runs Auto mode with Medical chosen, and checks the three rows it offers. */
async function review(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, movesPdf);
  await chooseProfile(page, ["Medical"]);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(3);
  expect(await titles(page)).toEqual([card, member, memberNumber]);
}

/** Selects the row titled `title`, which puts focus on the start handle of its first place. */
async function select(page: Page, title: string, places: number): Promise<void> {
  await findingRows(page).filter({ has: page.getByRole("link", { name: title, exact: true }) }).getByRole("link", { name: title, exact: true }).click();
  await expect(handle(page, "Start", 1, places)).toBeFocused();
}

test("a second move on the other side widens only the places that have its text, and keeps the first move everywhere else", async ({ page }) => {
  await review(page);
  await select(page, card, 3);
  // Left from "4" passes the space and the dot, which are joiners, and takes "o", then "N".
  await press(page, "ArrowLeft", 2);
  expect(await spanTexts(page)).toEqual([`No. ${card}`, `No. ${card}`, card]);

  await handle(page, "End", 1, 3).focus();
  // Right from the last "6" passes the space and takes "active", one letter at a time.
  await press(page, "ArrowRight", 6);
  expect.soft(await spanTexts(page)).toEqual([`No. ${card} active`, `No. ${card}`, card]);
  expect.soft(await titles(page)).toEqual([card, member, memberNumber]);
  await expect.soft(findingRows(page).first()).toContainText("Edges moved in 2 of 3 places");
});

test("a value shortened to another row's text stays its own row, and lengthening it again gives it back", async ({ page }) => {
  await review(page);
  await select(page, member, 1);
  // Right from "M" takes "B", "R", then passes the hyphen to "4".
  await press(page, "ArrowRight", 3);
  await expect(page.locator(":focus")).toHaveAttribute("aria-valuetext", memberNumber);
  await expect.soft(findingRows(page)).toHaveCount(3);
  expect.soft(await titles(page)).toEqual([card, member, memberNumber]);
  expect.soft(await spanTexts(page)).toEqual([memberNumber]);
  // A value at one place says only that its edges moved.
  await expect.soft(findingRows(page).nth(1)).toContainText(/Edges moved$/);

  // Back over the "R" alone, then over "MB".
  await press(page, "ArrowLeft", 1);
  expect.soft(await spanTexts(page)).toEqual([`R-${memberNumber}`]);
  await press(page, "ArrowLeft", 2);
  expect.soft(await spanTexts(page)).toEqual([member]);
  await expect.soft(findingRows(page)).toHaveCount(3);
  expect.soft(await titles(page)).toEqual([card, member, memberNumber]);
});

// Each span's glyphs, by where their centres lie, in 12 pt Helvetica at x 72 on lines from y 700 down by 30.
const line = (baseline: number, x0: number, x1: number) => ({ page: 1, box: [x0, baseline - 2, x1, baseline + 10] as const });
const removed = [line(700, 101.3, 274.8), line(670, 101.3, 210.1), line(640, 94.0, 180.7), line(610, 168.7, 222.0), line(580, 141.3, 194.7)];

test("one finding whose places end wider, wider and shorter, and shorter is removed as each span reads, after a reload too; two rows of one text make one mark value", async ({ page }) => {
  await review(page);
  await select(page, card, 3);
  await press(page, "ArrowLeft", 2);
  await handle(page, "End", 1, 3).focus();
  await press(page, "ArrowRight", 6);
  // Back from the end of place 3 over "5556": place 2 also ends with it, place 1 now ends with "active".
  await handle(page, "End", 3, 3).focus();
  await press(page, "ArrowLeft", 4);
  const cardSpans = [`No. ${card} active`, "No. 4000 0566 5566", "4000 0566 5566"];
  expect(await spanTexts(page)).toEqual(cardSpans);
  await expect(findingRows(page).first()).toContainText("Edges moved in 3 of 3 places");
  await select(page, member, 1);
  await press(page, "ArrowRight", 3);
  await saved(page);

  await page.reload();
  await expect(findingRows(page)).toHaveCount(3);
  expect(await titles(page)).toEqual([card, member, memberNumber]);
  await select(page, card, 3);
  expect(await spanTexts(page)).toEqual(cardSpans);
  await findingsPanel(page).getByRole("button", { name: "Accept" }).click();
  await page.getByRole("dialog", { name: "Accept 3 findings?" }).getByRole("button", { name: "Accept" }).click();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(marks(page).filter({ hasText: /^44718290.* · 2 places/ })).toHaveCount(1);

  const kept = [
    { check: "present", text: "5556 closed" },
    { check: "present", text: "Ref" },
    { check: "present", text: "5556 held" },
    { check: "present", text: "Member ID: MBR-" },
    { check: "present", text: "Member No:" },
    { check: "kept", values: ["Card"] },
    { check: "structure" },
  ] as const;
  await judge(movesPdf, await applyAndDownload(page), [{ check: "glyphs-absent", regions: removed }, ...kept]);
  await page.getByRole("button", { name: "Back to editing" }).click();
  // Each box now prints its type, so the spans are judged by their text: "5556" is gone from place 1 only.
  await printTypes(page);
  await judge(movesPdf, await applyAndDownload(page), [{ check: "absent", values: ["No.", "active", "4000 0566 5566", memberNumber] }, ...kept]);
});
