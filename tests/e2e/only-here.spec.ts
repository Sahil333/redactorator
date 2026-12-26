// "Only here" (docs/designs/phased-workbench.md, slice 3): "Only this" in the type picker hides
// one place of a value; a row lists every place of its value, ticked or not; a value that reaches
// only here never spreads, in its document, at its approval or to other documents. Every file is
// judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  approve,
  approveAndDownload,
  approveButton,
  asks,
  currentStep,
  documentId,
  drawOnly,
  explorer,
  firstProject,
  fixturePath,
  inExplorer,
  letterB,
  literally,
  logoB,
  marks,
  newVersion,
  openApp,
  openPdf,
  pickType,
  projectFolder,
  proposalGate,
  RECORD,
  saved,
  dragText,
  show,
  storedJson,
  storeUnderOlderReader,
  writeStored,
  type PointBox,
  removeMark,
} from "./app";
import { checked, chooseProfile, findingRows, preparedHits, runButton, settle } from "./auto";
import { fakeDetection } from "./fakes";
import { judge, regionOf } from "./oracle";

const lease = fixturePath("fixtures/age-lease.pdf");
const invoice = fixturePath("fixtures/age-invoice.pdf");

// Where age-lease.pdf draws its values, in the app's box convention (tests/oracle/README.md).
const age: PointBox = [226.7, 79.1, 240.1, 95.6];
const rent: PointBox = [175.4, 109.1, 188.7, 125.6];
const dana: PointBox = [112.7, 79.1, 190.0, 95.6];
const signedWhitlock: PointBox = [128.7, 199.1, 174.0, 215.6];
// "30" in age-invoice.pdf's second line.
const invoiceThirty: PointBox = [133.4, 109.1, 146.7, 125.6];
// "1234.5678" in letter-b.pdf's second line, "Her account 1234-5678 was closed, and 1234.5678 too."
const bSecondAccount: PointBox = [290.1, 99.1, 346.8, 115.6];
// Where logo-b.pdf draws each image, in user space, and a box over most of its half-size copy, in the app's convention.
const logoHalf = [100, 550, 244, 646] as const;
const logoTurned = [304, 550, 400, 694] as const;
const logoResaved = [100, 250, 388, 442] as const;
const mostOfHalfLogo: PointBox = [95, 141, 231, 251];

const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
const picker = (page: Page) => page.getByRole("combobox", { name: "Type for this mark" });
const option = (page: Page, type: string) => page.getByRole("listbox", { name: "Types" }).getByRole("option", { name: type, exact: true });
/** "Hide where?" in the open picker. */
const where = (page: Page) => page.getByRole("group", { name: "Hide where?" });
/** The mark on a row whose value isn't spread. */
const notSpread = (row: Locator) => row.getByRole("img", { name: "Not spread" });

/** Switches Spread in the row's ⋯ menu, which stays open for it, then closes the menu. */
async function switchSpread(page: Page, value: string, on: boolean): Promise<void> {
  await row(page, value).getByRole("button", { name: `More for ${value}` }).click();
  const spread = page.getByRole("menuitemcheckbox", { name: "Spread" });
  await expect(spread).toHaveAttribute("aria-checked", String(!on));
  // On its label: its "i" is in the middle of the line.
  await spread.click({ position: { x: 20, y: 10 } });
  await expect(spread).toHaveAttribute("aria-checked", String(on));
  await page.keyboard.press("Escape");
  await expect(spread).toBeHidden();
}

/** Selects the text inside `box` by a drag along it: "30" is taller than it is wide, which `selectText` would drag down. */
async function selectAlong(page: Page, [x0, y0, x1, y1]: PointBox): Promise<void> {
  await dragText(page, 1, [x0 + 1, (y0 + y1) / 2, x1 - 1, (y0 + y1) / 2]);
}

/** Selects the text inside `box` along it, then picks `type`. */
async function markAlong(page: Page, box: PointBox, type: string): Promise<void> {
  await selectAlong(page, box);
  await pickType(page, type);
}

/** Chooses "Only this" in the open picker, then `type`. */
async function onlyHere(page: Page, type: string): Promise<void> {
  await where(page).getByRole("button", { name: "Only this" }).click();
  await expect(picker(page)).toBeFocused();
  await option(page, type).click();
  await expect(picker(page)).toHaveCount(0);
}

/** A click beside the page, which selects nothing: a row then says how many of its places are hidden, not which one is shown. */
async function letGo(page: Page): Promise<void> {
  const sheet = await page.locator("#page-1").boundingBox();
  if (sheet === null) throw new Error("No page");
  await page.mouse.click(sheet.x - 10, sheet.y + 200);
}

/** The row of the Marks panel that lists `value`. */
const row = (page: Page, value: string): Locator => marks(page).filter({ has: page.getByRole("link", { name: value, exact: true }) });

/** The hidden values of the first project's record, each with the documents that hide it. */
async function hiddenValues(page: Page): Promise<{ readonly text: string; readonly documents: readonly string[] }[]> {
  await saved(page);
  const record: unknown = await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`);
  const hidden: unknown = Reflect.get(Object(record), "hidden");
  if (!Array.isArray(hidden)) throw new Error("No hidden values");
  return hidden.map((value) => ({ text: String(Reflect.get(Object(value), "text")), documents: Array.from(Reflect.get(Object(value), "documents") ?? []).map(String) }));
}

/** The stored record of the document `file` of the first project. */
async function storedDocument(page: Page, file: string): Promise<unknown> {
  await saved(page);
  const record: unknown = await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`);
  const documents: unknown = Reflect.get(Object(record), "documents");
  return Array.isArray(documents) ? documents.find((document) => Reflect.get(Object(document), "file") === file) : undefined;
}

/** The checks of a lease written with only `gone` removed: nothing there, and every other glyph where it was. */
const onlyGone = (...gone: readonly PointBox[]) => [
  { check: "glyphs-absent" as const, regions: gone.map((box) => regionOf(box)) },
  { check: "positions" as const, words: [], exceptions: gone.map((box) => regionOf(box)) },
  { check: "metadata" as const },
];

/** Opens the invoice and the lease, the invoice approved hiding "30", and the lease in front, its gate asking about it. */
async function invoiceHidesThirty(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, invoice, lease);
  await show(page, "age-invoice.pdf");
  await markAlong(page, invoiceThirty, "Redacted");
  await approve(page, asks());
  await show(page, "age-lease.pdf");
  await expect(proposalGate(page).getByRole("listitem").filter({ hasText: "30" })).toContainText("Redacted · 4 places");
}

test("CUJ 2: the age alone is hidden by Only here, which answers the gate, and no other document changes or is asked", async ({ page }) => {
  await invoiceHidesThirty(page);
  const invoiceBefore = await storedDocument(page, "age-invoice.pdf");

  await selectAlong(page, age);
  await expect(where(page).getByRole("button", { name: "All 4 places", pressed: true })).toBeVisible();
  await expect(where(page).getByRole("button", { name: "Only this", pressed: false })).toBeVisible();
  await expect(where(page).getByRole("button", { name: "All 4 places" })).toBeVisible();
  await onlyHere(page, "Redacted");

  await expect(row(page, "30")).toContainText("Redacted · 1 of 4 places");
  await expect(notSpread(row(page, "30"))).toBeVisible();
  await expect(page.locator("#page-1 [data-visible]")).toHaveCount(3);
  await expect(proposalGate(page)).toHaveCount(0);

  await approveButton(page).click();
  const dialog = page.getByRole("dialog", { name: /^Approve/ });
  await expect(dialog).toContainText("1 value hidden");
  await expect(dialog).not.toContainText("will need checking");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(currentStep(page)).toContainText("Approved");
  // The lease joins no value's list, and the invoice is not asked, nor changed.
  expect(await hiddenValues(page)).toEqual([{ text: "30", documents: [await documentId(page, firstProject, "age-invoice.pdf")] }]);
  await expect(inExplorer(page, "age-invoice.pdf")).not.toContainText("to check");
  expect(await storedDocument(page, "age-invoice.pdf")).toEqual(invoiceBefore);
  // An approved document shows no ticks.
  await expect(row(page, "30").getByRole("checkbox")).toHaveCount(0);
  await expect(row(page, "30")).toContainText("Redacted · 1 of 4 places");

  await judge(lease, await approveAndDownload(page), onlyGone(age));
});

test("CUJ 2 by keyboard: Shift+Enter in the picker hides only this place, and the picker says so to a screen reader", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await selectAlong(page, age);
  await expect(picker(page)).toHaveAccessibleDescription("Shift+Enter hides only this place.");
  await picker(page).fill("Age");
  await expect(where(page).getByRole("button", { name: "All 4 places" })).toBeVisible();
  await picker(page).press("Shift+Enter");
  await expect(picker(page)).toHaveCount(0);
  await expect(row(page, "30")).toContainText("Age · 1 of 4 places");

  // The pill by keyboard, before the field: Escape from it closes the picker, and a new mark starts from all places.
  await selectAlong(page, signedWhitlock);
  await page.keyboard.press("Shift+Tab");
  const onlyThis = where(page).getByRole("button", { name: "Only this" });
  await expect(onlyThis).toBeFocused();
  await page.keyboard.press("Space");
  await expect(onlyThis).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);

  // Enter with all places chosen hides every place.
  await selectAlong(page, dana);
  await pickType(page, "Person");
  await expect(row(page, "Dana Whitlock")).toContainText("Person · 1 place");
  await judge(lease, await approveAndDownload(page), onlyGone(age, dana));
});

test("a box on an image hides that copy alone, the other copies listed unticked", async ({ page }) => {
  await openApp(page);
  await openPdf(page, logoB);
  await drawOnly(page, 1, mostOfHalfLogo);
  await expect(where(page).getByRole("button", { name: "All 3 places" })).toBeVisible();
  await onlyHere(page, "Redacted");
  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page).first()).toContainText("Redacted · 1 of 3 places");
  // A part of an image has no words around it: its line says where it is.
  await marks(page).first().getByRole("button", { name: "places of" }).click();
  await expect(marks(page).first().getByRole("listitem")).toHaveText(["Place 1, page 1", "Place 2, page 1", "Place 3, page 1"]);

  await judge(logoB, await approveAndDownload(page), [
    { check: "pixels", at: logoHalf, region: [100, 550, 231, 646] },
    { check: "unchanged", at: logoTurned },
    { check: "unchanged", at: logoResaved },
    { check: "metadata" },
  ]);
});

test("a value hidden everywhere in version 1 and only at its ticked place in version 2 leaves the project's list, and the other document is no longer asked", async ({ page }) => {
  await openApp(page);
  await openPdf(page, invoice, lease);
  await show(page, "age-lease.pdf");
  await markAlong(page, age, "Redacted");
  await expect(row(page, "30")).toContainText("Redacted · 4 places");
  await approve(page, asks());
  await expect(inExplorer(page, "age-invoice.pdf")).toContainText("1 to check");
  const invoiceBefore = await storedDocument(page, "age-invoice.pdf");

  await newVersion(page);
  await row(page, "30").getByRole("button", { name: "Places of 30" }).click();
  const places = row(page, "30").getByRole("list", { name: "Places of 30" });
  for (const at of [2, 3, 4]) await places.getByRole("checkbox", { name: `Hide 30, Place ${at}, page 1` }).uncheck();
  await expect(row(page, "30")).toContainText("Redacted · 1 of 4 places");
  await switchSpread(page, "30", false);
  await expect(notSpread(row(page, "30"))).toBeVisible();

  await approveButton(page).click();
  const dialog = page.getByRole("dialog", { name: /^Approve/ });
  await expect(dialog).not.toContainText("will need checking");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(currentStep(page)).toContainText("Version 2");
  expect(await hiddenValues(page)).toEqual([]);
  await expect(inExplorer(page, "age-invoice.pdf")).not.toContainText("to check");
  expect(await storedDocument(page, "age-invoice.pdf")).toEqual(invoiceBefore);
  await judge(lease, await approveAndDownload(page), onlyGone(age));
});

test("Only here on a listed value ticks its one place and unticks nothing; on a place hidden everywhere it changes nothing; a type picked for all places ticks them all", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await selectAlong(page, rent);
  await onlyHere(page, "Redacted");
  await expect(row(page, "30")).toContainText("1 of 4 places");
  await selectAlong(page, age);
  await expect(where(page).getByRole("button", { name: "All 4 places" })).toBeVisible();
  await onlyHere(page, "Redacted");
  await expect(row(page, "30")).toContainText("2 of 4 places");
  await expect(notSpread(row(page, "30"))).toBeVisible();

  // Spread on ticks every place, and the row reaches every place.
  await switchSpread(page, "30", true);
  await expect(row(page, "30")).toContainText("Redacted · 4 places");
  await expect(notSpread(row(page, "30"))).toHaveCount(0);
  await selectAlong(page, rent);
  await expect(page.getByText("Already hidden.", { exact: true })).toBeVisible();
  await expect(picker(page)).toHaveAccessibleDescription("Already hidden. Shift+Enter hides only this place.");
  await onlyHere(page, "Redacted");
  await expect(row(page, "30")).toContainText("Redacted · 4 places");
  await expect(marks(page)).toHaveCount(1);

  // Unticked on the page by its cross, the place stays listed and outlined; its tick takes it back.
  await row(page, "30").getByRole("button", { name: "Places of 30" }).click();
  const places = row(page, "30").getByRole("list", { name: "Places of 30" });
  await places.getByRole("checkbox", { name: "Hide 30, Place 1, page 1" }).uncheck();
  await places.getByRole("checkbox", { name: "Hide 30, Place 2, page 1" }).uncheck();
  await expect(row(page, "30")).toContainText("2 of 4 places");
  // A type picked for all places ticks every place, those left visible too.
  await selectAlong(page, age);
  await pickType(page, "Redacted");
  await expect(row(page, "30")).toContainText("Redacted · 4 places");
  await expect(page.locator("#page-1 [data-visible]")).toHaveCount(0);
  await judge(lease, await approveAndDownload(page), onlyGone(...[0, 1, 2, 3].map((line) => thirtyAt(line))));
});

// Each "30" of the lease, by line.
const thirties: readonly [number, number][] = [
  [age[0], age[2]],
  [rent[0], rent[2]],
  [163.4, 176.7],
  [193.4, 206.7],
];
const thirtyAt = (line: number): PointBox => {
  const [x0, x1] = thirties[line] ?? [0, 0];
  return [x0, 79.1 + 30 * line, x1, 95.6 + 30 * line];
};

test("an unticked place holds back only its own value: where a ticked value covers it, hiding wins, and the row says so", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await markAlong(page, signedWhitlock, "Person");
  await expect(row(page, "Whitlock")).toContainText("Person · 2 places");
  await row(page, "Whitlock").getByRole("button", { name: "Places of Whitlock" }).click();
  await row(page, "Whitlock").getByRole("checkbox", { name: "Hide Whitlock, Place 1, page 1" }).uncheck();
  await expect(row(page, "Whitlock")).toContainText("1 of 2 places");
  await markAlong(page, dana, "Person");
  await expect(row(page, "Whitlock")).toContainText("Partly hidden by Dana Whitlock");
  await expect(row(page, "Whitlock")).toContainText("1 of 2 places");
  await judge(lease, await approveAndDownload(page), onlyGone(dana, signedWhitlock));
});

test("a cross on the page unticks every place of its value, and a tick takes them back; undo takes back ticks and reach", async ({ page }) => {
  const outlined = page.locator("#page-1 [data-visible]");
  await openApp(page);
  await openPdf(page, lease);
  await markAlong(page, age, "Redacted");
  await expect(row(page, "30")).toContainText("Redacted · 4 places");
  const untick = page.getByRole("button", { name: "Untick 30" }).first();
  await untick.focus();
  await untick.press("Enter");
  await expect(outlined).toHaveCount(4);
  const tick = page.getByRole("button", { name: "Tick 30", exact: true });
  await expect(tick.first()).toBeFocused();
  await tick.first().press("Enter");
  await expect(outlined).toHaveCount(0);

  // One place unticked in the panel: its tick on the page takes it alone.
  await row(page, "30").getByRole("button", { name: "Places of 30" }).click();
  const second = row(page, "30").getByRole("checkbox", { name: "Hide 30, Place 2, page 1" });
  await second.uncheck();
  await expect(outlined).toHaveCount(1);
  await tick.focus();
  await tick.press("Enter");
  await expect(second).toBeChecked();
  await second.uncheck();

  await switchSpread(page, "30", false);
  await expect(notSpread(row(page, "30"))).toBeVisible();
  // In a row that reaches only here, the cross still unticks what is hidden, and a tick takes one place.
  await untick.focus();
  await untick.press("Enter");
  await expect(outlined).toHaveCount(4);
  await tick.first().focus();
  await tick.first().press("Enter");
  await expect(outlined).toHaveCount(3);
  await undoButton(page).click();
  await undoButton(page).click();
  await expect(outlined).toHaveCount(1);
  await expect(undoButton(page)).toHaveAccessibleDescription("stop spreading 30");
  await undoButton(page).click();
  await expect(notSpread(row(page, "30"))).toHaveCount(0);
  await expect(undoButton(page)).toHaveAccessibleDescription("untick 30");
  await undoButton(page).click();
  await expect(outlined).toHaveCount(0);
  await redoButton(page).click();
  await expect(outlined).toHaveCount(1);
  await letGo(page);
  await expect(row(page, "30")).toContainText("3 of 4 places");
  await judge(lease, await approveAndDownload(page), onlyGone(age, thirtyAt(2), thirtyAt(3)));
});

test("unticking a value leaves its row where it is among the others of its type", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await markAlong(page, age, "Redacted");
  await markAlong(page, dana, "Redacted");
  const rows = [/^30/, /^Dana Whitlock/];
  await expect(marks(page)).toHaveText(rows);
  const tick = row(page, "30").getByRole("checkbox", { name: /^Hide 30/ });
  await tick.uncheck();
  await expect(row(page, "30")).toContainText("left visible");
  await expect(marks(page)).toHaveText(rows);
  await tick.check();
  await expect(marks(page)).toHaveText(rows);
});

test("a row's places open as a list with the words around each, the arrows go through them without moving, and Spread says what it does", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await markAlong(page, age, "Redacted");
  const thirty = row(page, "30");
  const next = thirty.getByRole("button", { name: "Next place of 30" });
  await thirty.hover();
  const before = await next.boundingBox();
  await next.click();
  await next.click();
  await expect(thirty).toContainText("2 / 4");
  await thirty.getByRole("button", { name: "Places of 30" }).click();
  const lines = thirty.getByRole("list", { name: "Places of 30" }).getByRole("listitem");
  await expect(lines).toHaveText(["…Dana Whitlock, aged 30, of Flat 2.", "…due on day 30 of each month.", "…Either side gives 30 days of notice.", "…is kept for 30 weeks."].map((words) => new RegExp(`^${literally(words)}`)));
  // The line of the place stepped to is the current one, and a press on another goes there.
  const current = thirty.locator("[aria-current]");
  await expect(current).toContainText("on day 30");
  await lines.nth(2).getByRole("button").click();
  await expect(thirty).toContainText("3 / 4");
  await next.click();
  await next.click();
  await expect(current).toContainText("aged 30");
  await lines.nth(1).getByRole("checkbox").uncheck();
  expect(await next.boundingBox()).toEqual(before);

  await thirty.getByRole("button", { name: "More for 30" }).click();
  await page.getByRole("menuitem", { name: /^On: Hides everywhere in this document/ }).hover();
  const hint = page.getByRole("tooltip", { includeHidden: true }).filter({ hasText: "On: Hides everywhere" });
  await expect(hint).toContainText("Off: Hides only the ticked places in this document, doesn't spread to other documents.");
  await expect(hint).toBeInViewport({ ratio: 1 });
});

test("the list says the words around places on pages not read yet, and the arrows stay put with every place unticked in a narrow panel", async ({ page }) => {
  // auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages.
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await markAlong(page, [72, 79.1, 126.7, 95.6], "Company");
  const statement = row(page, "Statement");
  await expect(statement).toContainText("Company · 12 places");
  await statement.getByRole("button", { name: "places of Statement" }).click();
  await expect(statement.getByRole("list", { name: "Places of Statement" }).getByRole("listitem").last()).toHaveText(/^Statement page 12/);

  // The panel at its narrowest.
  const splitter = page.getByRole("separator", { name: "Resize the marks panel" });
  await splitter.focus();
  await page.keyboard.press("Home");
  const next = statement.getByRole("button", { name: "Next place of Statement" });
  await next.focus();
  const before = await next.boundingBox();
  await statement.getByRole("checkbox", { name: /^Hide Statement on/ }).uncheck();
  await expect(statement).toContainText("12 places, left visible");
  await switchSpread(page, "Statement", false);
  await expect(notSpread(statement)).toBeVisible();
  expect(await next.boundingBox()).toEqual(before);
});

test("Keep visible at the gate lists the value with its places unticked, so it is answered, and Spread ticks them", async ({ page }) => {
  await invoiceHidesThirty(page);
  await proposalGate(page).getByRole("button", { name: "Keep 30 visible" }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(row(page, "30")).toContainText("Redacted · 4 places, left visible");
  const lease = await storedDocument(page, "age-lease.pdf");
  expect(Reflect.get(Object(lease), "shown")).toEqual([]);
  // Removing the row asks again.
  await removeMark(row(page, "30"), /^Remove mark 30/);
  await expect(proposalGate(page).getByRole("listitem").filter({ hasText: "30" })).toBeVisible();
});

test("a place that no longer matches the page holds Approve off until it is unticked; one left visible blocks nothing; both survive an update", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await selectAlong(page, age);
  await onlyHere(page, "Redacted");
  await markAlong(page, signedWhitlock, "Person");
  await expect(row(page, "30")).toContainText("1 of 4 places");

  // An update: the record was written under an older reader, and its places are placed again.
  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "age-lease.pdf");
  await expect(row(page, "30")).toContainText("Redacted · 1 of 4 places");
  await expect(page.locator("#page-1 [data-visible]")).toHaveCount(3);

  // As if this build read "Whitlock" otherwise: its marks are found nowhere.
  await saved(page);
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  await writeStored(page, path, JSON.stringify(await storedJson(page, path)).replaceAll("Whitlock", "Nowhere12"));
  await page.reload();
  await show(page, "age-lease.pdf");
  await expect(approveButton(page)).toHaveAccessibleDescription("A place no longer matches the page.");
  await row(page, "Nowhere12").getByRole("checkbox", { name: /^Hide Nowhere12/ }).uncheck();
  await expect(approveButton(page)).toBeEnabled();
  await expect(explorer(page)).toBeVisible();
  await judge(lease, await approveAndDownload(page), onlyGone(age));
});

test("a place unticked holds back its own value: approving hides the ticked places and leaves it", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease);
  await markAlong(page, age, "Redacted");
  await row(page, "30").getByRole("button", { name: "Places of 30" }).click();
  await row(page, "30").getByRole("checkbox", { name: "Hide 30, Place 2, page 1" }).uncheck();
  await letGo(page);
  await expect(row(page, "30")).toContainText("3 of 4 places");
  const output = await approveAndDownload(page);
  await judge(lease, output, [...onlyGone(age, thirtyAt(2), thirtyAt(3)), { check: "present", text: "day 30 of" }]);
});

test("a value with an open finding counts as listed: Only here on another place leaves the finding, which settles with both hidden", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["1234-5678", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, letterB);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  // "1234.5678", the same value, which the run did not find.
  await selectAlong(page, bSecondAccount);
  await onlyHere(page, "Financial account");
  await expect(findingRows(page)).toHaveCount(1);
  await settle(page);
  await expect(row(page, "1234-5678")).toContainText("2 places");
  // The settled marks reach every place, so the row does again, and the value is hidden across the project.
  await expect(notSpread(row(page, "1234-5678"))).toHaveCount(0);
  const output = await approveAndDownload(page);
  expect(await hiddenValues(page)).toEqual([expect.objectContaining({ documents: [await documentId(page, firstProject, "letter-b.pdf")] })]);
  await judge(letterB, output, [{ check: "absent", values: ["1234-5678", "1234.5678"] }, { check: "present", text: "Monroe Street" }]);
});
