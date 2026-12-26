// A finding's type can be another of its candidates, or any type, and its edges can be moved: at
// every place that can read as the new text. The row splits and joins so that each row says what it
// hides, and every change is stored (docs/designs/auto-mode.md, slice R3;
// docs/designs/phased-workbench.md, section 5). The downloads are judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { applyAndDownload, approve, changeType, documentId, firstProject, fixturePath, marks, openApp, openPdf, pickType, printTypes, projectFolder, saved, showOriginal, storedJson, toScreen, READER, newVersion, valuesPanel, writeStored } from "./app";
import { checked, chooseProfile, findingOf, findingRows, labelled, preparedHits, runButton, settle, type Prepared } from "./auto";
import { keyOf } from "../../engine/model/match";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";
import { judge } from "./oracle";

const edgesPdf = fixturePath("fixtures/auto-edges.pdf");

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" after "Acct No." twice and after "Ref" once;
// "4471-2290-5531" and "4471 2290 5531", one value; and "4471.2290", which is that value's first eight digits.
const account = "7788 2211";
const member = ["4471-2290-5531", "4471 2290 5531"] as const;
const shortMember = "4471.2290";

const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByRole("link", { name: text, exact: true }) });


const picker = (row: Locator): Locator => row.getByRole("combobox");

/** The edge handle `edge` at the `place`th of the selected finding's `of` places. */
const handle = (page: Page, edge: "Start" | "End", place: number, of: number): Locator =>
  page.getByRole("slider", { name: `${edge} of the finding, place ${place} of ${of}`, exact: true });

/** The text each place of the selected value would remove, as its start handles tell a screen reader. */
const spanTexts = (page: Page): Promise<(string | null)[]> =>
  page.getByRole("slider", { name: /^Start of the (?:finding|mark)/ }).evaluateAll((handles) => handles.map((each) => each.getAttribute("aria-valuetext")));

async function runAuto(page: Page, rows: number): Promise<void> {
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

/** Opens auto-edges.pdf with the detection worker answering with `prepared`, and runs Auto mode. */
async function reviewOf(page: Page, prepared: readonly Prepared[], rows: number): Promise<void> {
  await fakeDetection(page, preparedHits, prepared);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runAuto(page, rows);
}

/** Selects the found value written `text` at its first place, which shows its edge handles and puts focus on the first. */
async function select(page: Page, text: string, places: number): Promise<void> {
  await rowOf(page, text).getByRole("link", { name: text, exact: true }).click();
  await expect(handle(page, "Start", 1, places)).toBeFocused();
}

/** Lengthens the account number at its first place over "No. " in front of it, from the keyboard. */
async function lengthenAccount(page: Page): Promise<void> {
  await select(page, account, 3);
  // Left from "7" passes the space, and takes ".", "o", then "N".
  await page.keyboard.press("ArrowLeft");
  // The edge with keyboard focus has no box around it, only a thicker bar.
  await expect(handle(page, "Start", 1, 3)).toHaveCSS("outline-style", "none");
  await expect(handle(page, "Start", 1, 3).locator("span")).toHaveCSS("width", "5px");
  await expect(handle(page, "End", 1, 3).locator("span")).toHaveCSS("width", "2px");
  for (const _ of "oN") await page.keyboard.press("ArrowLeft");
  await expect(marks(page)).toHaveText([new RegExp(`^No. ${account}.* · 2 places`), new RegExp(`^${account}.* · 1 place`)]);
}

/** Shortens the member number's end from the keyboard, four letters back, so it ends after "2290" at both its places. */
async function shortenMember(page: Page): Promise<void> {
  await select(page, member[0], 2);
  await handle(page, "End", 1, 2).focus();
  for (let press = 0; press < 4; press++) await page.keyboard.press("ArrowLeft");
  await expect(rowOf(page, member[0])).toHaveCount(0);
}

const field = (json: unknown, name: string): unknown => (typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined);

test("the type picker lists the candidates, nearest label first, then Another type…; the mark carries the type chosen", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", labelled], [account, "in-bank-account", labelled], [account, "phone", { kind: "format", level: "format" }]], 1);
  const row = rowOf(page, account);
  expect(await findingOf(row)).toEqual({ text: account, identifier: "us-bank-account", places: 3 });
  await expect(picker(row)).toHaveAccessibleName(`Type of ${account}`);
  await expect(picker(row).locator("option")).toHaveText(["Bank account number (US)", "Bank account number (India)", "Phone", "Another type…"]);
  await expect(picker(row).locator("optgroup")).toHaveCount(0);

  await picker(row).selectOption({ label: "Bank account number (India)" });
  await expect(row).toHaveAttribute("data-identifier", "in-bank-account");
  await row.getByRole("link").click();
  await expect(row).toContainText("next to the label Acct");
  await settle(page);

  await expect(marks(page)).toHaveText([new RegExp(`^${account}.*Bank account number \\(India\\) · 3 places`)]);
});

test("Another type… opens the full type picker; a type no candidate has says Chosen by user, and stays in the list", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", labelled], [account, "phone", { kind: "format", level: "format" }]], 1);
  const row = rowOf(page, account);
  await picker(row).selectOption({ label: "Another type…" });
  await page.getByRole("combobox", { name: `Type for ${account}` }).fill("Person");
  await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("data-identifier", "person");
  await row.getByRole("link").click();
  await expect(row).toContainText("Chosen by user");
  await expect(picker(row).locator("option")).toHaveText(["Bank account number (US)", "Phone", "Person", "Another type…"]);
  await settle(page);

  await expect(marks(page)).toHaveText([new RegExp(`^${account}.*Person · 3 places`)]);
});

test("a type picked with the pointer leaves the picker without an outline; the keyboard brings it back", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", labelled], [account, "phone", { kind: "format", level: "format" }]], 1);
  const row = rowOf(page, account);
  await picker(row).click();
  await picker(row).selectOption({ label: "Phone" });
  await expect(row).toHaveAttribute("data-identifier", "phone");
  await expect(picker(row)).toBeFocused();
  await expect(picker(row)).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Shift");
  await expect(picker(row)).toHaveCSS("outline-style", "solid");
  // Focus that comes back by the keyboard shows the outline too.
  await picker(row).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(picker(row)).toBeFocused();
  await expect(picker(row)).toHaveCSS("outline-style", "solid");
});

test("a value with one candidate has its type in its group's heading, and Change type in its menu opens the type picker, Redacted first", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked]], 1);
  const row = rowOf(page, account);
  await expect(picker(row)).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("heading", { name: "Bank account number (US) · 1" })).toBeVisible();
  await changeType(row, /^Change type of /);
  await expect(page.getByRole("listbox", { name: "Types" }).getByRole("option").first()).toHaveText("Redacted");
  await pickType(page, "Redacted");
  await expect(row).toHaveAttribute("data-identifier", "other");
  await expect(row.getByRole("button", { name: `More for ${account}` })).toBeFocused();
  await row.getByRole("link").click();
  await expect(row).toContainText("Chosen by user");
  await settle(page);

  await expect(marks(page)).toHaveText([new RegExp(`^${account}.*Redacted · 3 places`)]);
});

test("a row whose places run long keeps its menu inside the row, in the narrowest panel", async ({ page }) => {
  // auto-pages.pdf has "Statement page N" on each of its twelve pages: "12 places", with the arrows after it.
  await fakeDetection(page, preparedHits, [["Statement", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await page.getByRole("separator", { name: "Resize the values" }).press("Home");
  const row = rowOf(page, "Statement");
  await row.hover();

  const [rowBox, menuBox, nextBox] = await Promise.all([row, row.getByRole("button", { name: "More for Statement" }), row.getByRole("button", { name: "Next place of Statement" })].map((each) => each.boundingBox()));
  if (rowBox == null || menuBox == null || nextBox == null) throw new Error("The row or its controls are not on screen");
  for (const { x, width } of [menuBox, nextBox]) expect(x + width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
});

test("a lengthened edge hides the wider text where it stands, and the row splits: the value as found keeps its own row", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked]], 1);
  await lengthenAccount(page);

  await expect(findingRows(page)).toHaveCount(0);
  await expect.poll(() => spanTexts(page)).toEqual([`No. ${account}`, `No. ${account}`]);
  await settle(page);
  // The value as found stands inside the wider text too, which hides it there.
  await expect(marks(page)).toHaveText([new RegExp(`^No. ${account}.*Bank account number \\(US\\) · 2 places`), new RegExp(`^${account}.*Bank account number \\(US\\) · 1 place`)]);
});

test("a shortened edge, dragged with the pointer, moves at every place; a later run offers the whole value again, ticked", async ({ page }) => {
  await reviewOf(page, [[member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked]], 1);
  await select(page, member[0], 2);
  // "Member 4471-2290-5531 since 2019" is at x 72, y 610, in 12 pt Helvetica: the "0" ending "2290" runs from x 170.0 to 176.7.
  const to = await toScreen(page, 1, 174, 178);
  const from = await handle(page, "End", 1, 2).boundingBox();
  if (from === null) throw new Error("The end handle is not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();

  // The shorter value stands at one more place, "Card 4471.2290 issued", which its row lists.
  await expect(marks(page)).toHaveText([/^4471-2290.* · 3 places/]);
  await expect.poll(() => spanTexts(page)).toEqual(["4471-2290", "4471 2290", "4471.2290"]);
  // From the keyboard the end passes the dash between digits, and comes back.
  const end = page.getByRole("slider", { name: /^End of the mark, place 1 of/ });
  await end.focus();
  await page.keyboard.press("ArrowRight");
  await expect(end).toHaveAttribute("aria-valuetext", "4471-2290-5");
  await page.keyboard.press("ArrowLeft");
  await expect(end).toHaveAttribute("aria-valuetext", "4471-2290");
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  // The whole value hides the shorter one inside it, whose row keeps the place outside.
  await expect(marks(page)).toHaveText([/^4471.2290.* · 1 place/]);
  expect(await findingOf(findingRows(page).first())).toEqual({ text: member[0], identifier: "us-bank-account", places: 2 });
  await expect(findingRows(page).first().getByRole("checkbox")).toBeChecked();
});

test("a value moved to read as another row joins it, and its unticked place stays unticked", async ({ page }) => {
  await reviewOf(page, [[member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked], [shortMember, "us-bank-account", checked]], 2);
  await rowOf(page, shortMember).getByRole("checkbox").uncheck();
  // Four letters back from the end, past "5531", "4471-2290-" reads as "4471.2290" does.
  await shortenMember(page);
  await expect(valuesPanel(page).locator("li[data-row]")).toHaveText([/2 of 3 places/]);
  await approve(page, /1 value hidden/);
});

test("a chosen type and a moved edge are stored: a reload shows both, and runs nothing", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked], [account, "phone", { kind: "format", level: "format" }]], 1);
  await picker(rowOf(page, account)).selectOption({ label: "Phone" });
  await lengthenAccount(page);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-edges.pdf");
  const findings = `${await projectFolder(page, firstProject)}/.localguard/${READER}/findings-4/${document}`;
  const run = field(await storedJson(page, `${findings}.run.json`), "run");

  await page.reload();
  const rows = [new RegExp(`^No. ${account}.*Phone · 2 places`), new RegExp(`^${account}.*Phone · 1 place`)];
  await expect(marks(page)).toHaveText(rows);
  await expect(findingRows(page)).toHaveCount(0);
  expect(field(await storedJson(page, `${findings}.run.json`), "run")).toEqual(run);
});

test("edges an earlier build moved, stored with its findings, open as the rows they read as", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked], [member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked]], 2);
  await rowOf(page, account).getByRole("checkbox").uncheck();
  await rowOf(page, account).getByRole("checkbox").check();
  await saved(page);
  const state = `${await projectFolder(page, firstProject)}/.localguard/${READER}/findings-4/${await documentId(page, firstProject, "auto-edges.pdf")}.state.json`;
  const moves = [{ edge: "start", adds: "o. " }, { edge: "start", adds: "n" }];
  await writeStored(page, state, JSON.stringify({ ...Object(await storedJson(page, state)), changes: { "77882211": { moves }, [keyOf(member[0])]: { moves: [{ edge: "end", removes: "5531" }, { edge: "start", removes: "44" }] } } }));
  await page.reload();
  await expect(marks(page)).toHaveText([new RegExp(`^No. ${account}.* · 2 places`), new RegExp(`^${account}.* · 1 place`), /^71-2290.* · 2 places/]);
  await expect(findingRows(page)).toHaveCount(0);
  await judge(edgesPdf, await applyAndDownload(page), [{ check: "absent", values: ["No.", account, "71-2290", "71 2290"] }, { check: "kept", values: ["Acct", "Ref", "5531"] }, { check: "structure" }]);
});

test("the download of a lengthened and a shortened value passes the outside checker, with and without types printed", async ({ page }) => {
  await reviewOf(page, [[account, "us-bank-account", checked], [member[0], "us-bank-account", checked], [member[1], "us-bank-account", checked]], 2);
  await lengthenAccount(page);
  await shortenMember(page);
  await expect.poll(() => spanTexts(page)).toEqual(["4471-2290", "4471 2290", "4471.2290"]);

  // The wider text is gone from its two places, the value as found from the third; only the shortened
  // part of the other is gone, and that shortened value's other place, "4471.2290", too.
  const checks = [
    { check: "absent", values: ["No.", account, "4471-2290", "4471 2290", shortMember] },
    { check: "kept", values: ["Acct", "opened", "closed", "Ref", "held", "5531"] },
    { check: "structure" },
  ] as const;
  await judge(edgesPdf, await applyAndDownload(page), checks);
  await showOriginal(page);
  await newVersion(page);
  await printTypes(page);
  await judge(edgesPdf, await applyAndDownload(page), checks);
});
