// While a document's findings panel shows, the side panel has two tabs, "Findings 23" and
// "Marks 4", over the two panels (docs/designs/mark-during-review.md, section 5): both stay in the
// page, Findings is in front each time the user comes to the document, and a mark or a found value
// selected on its page, or by an undo or a redo, brings its tab forward. Making a mark does not.
// The Findings tab goes away once the run is over and it has no row and no notice
// (docs/designs/phased-workbench.md, slice 5).
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { addDocuments, approve, dear, drawBox, fixturePath, markText, noPagesPdf, notifications, oneWordPdf, openApp, openPdf, pickType, setMode, show, tabTo, type PointBox, asks, hideAll, proposalGate, removeMark, changeType } from "./app";
import { announced, checked, chooseProfile, everythingMarked, findingRows, findingsPanel, openWithModel, preparedHits, runAuto, runButton, section, sectionHeader, sectionRows, settle, statement, stopButton, throughSurface } from "./auto";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";

const edgesPdf = fixturePath("fixtures/auto-edges.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");
// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times, "4471-2290-5531" once, and "Ref" at the start of its third line.
const account = "7788 2211";
const member = "4471-2290-5531";
const ref: PointBox = [72, 139.1, 90.7, 155.6];
const acct: PointBox = [72, 79.1, 95.3, 95.6];

const howToMark = "Select text or draw a box on a page to mark it.";

const marksPanel = (page: Page): Locator => page.getByRole("complementary", { name: "Marks" });
const tabs = (page: Page): Locator => page.getByRole("tablist", { name: "Findings and marks" });
const findingsTab = (page: Page): Locator => tabs(page).getByRole("tab", { name: /^Findings \d+$/ });
const marksTab = (page: Page): Locator => tabs(page).getByRole("tab", { name: /^Marks \d+$/ });
const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ hasText: text });
const crosses = (page: Page): Locator => page.getByRole("button", { name: `Untick ${account}`, exact: true });

const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Redo", exact: true });
/** The row of the panel in front whose finding or mark is selected; a mark's is tinted, also while the pointer is on the mark. */
const chosenRow = (page: Page): Locator => findingRows(page).filter({ has: page.locator("[aria-current]") }).or(marksPanel(page).locator("li.bg-mark-wash"));

/** How far the chosen row's top is from its list's, in pixels. */
const fromListTop = (page: Page) =>
  chosenRow(page).evaluate((row) => {
    let list = row.parentElement;
    while (list !== null && getComputedStyle(list).overflowY !== "auto") list = list.parentElement;
    return Math.abs(row.getBoundingClientRect().top - (list?.getBoundingClientRect().top ?? Number.NaN));
  });

async function expectInFront(page: Page, front: "Findings" | "Marks"): Promise<void> {
  await expect(findingsTab(page)).toHaveAttribute("aria-selected", String(front === "Findings"));
  await expect(marksTab(page)).toHaveAttribute("aria-selected", String(front === "Marks"));
  await expect(findingsPanel(page)).toHaveCount(front === "Findings" ? 1 : 0);
  await expect(marksPanel(page)).toHaveCount(front === "Marks" ? 1 : 0);
}

/** Opens auto-edges.pdf, in which Auto mode would find its account and member numbers, and marks "Ref" on it. */
async function refMarked(page: Page): Promise<void> {
  await fakeDetection(page, preparedHits, [
    [account, "us-bank-account", checked],
    [member, "phone", checked],
  ]);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await markText(page, 1, ref, "Person");
  await chooseProfile(page, []);
  await expect(tabs(page)).toHaveCount(0);
}

/** As `refMarked`, and runs Auto mode. */
async function reviewed(page: Page): Promise<void> {
  await refMarked(page);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);
}

/** Presses Auto without moving focus, as a run that starts, or ends, on its own later finds it. */
const runUnfocused = (page: Page) => runButton(page).evaluate((button) => button instanceof HTMLElement && button.click());

test("in a review the findings and the marks are two tabs with their counts, Findings in front; once a second run has made marks of the findings, the marks panel stands alone", async ({ page }) => {
  await reviewed(page);
  await expect(tabs(page).getByRole("tab")).toHaveText(["Findings 2", "Marks 1"]);
  await expectInFront(page, "Findings");
  await expect(findingsPanel(page)).toContainText("2 findings");
  await expect(findingsPanel(page).getByRole("heading", { name: "Findings", exact: true })).toHaveCount(1);
  await expect(page.getByRole("separator", { name: "Resize the findings panel" })).toHaveCount(1);

  await marksTab(page).click();
  await expectInFront(page, "Marks");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Ref/]);
  await expect(marksPanel(page)).toContainText("1 mark");
  await expect(marksPanel(page).getByRole("heading", { name: "Marks", exact: true })).toHaveCount(1);
  // An unticked row is still listed, so it still counts.
  await findingsTab(page).click();
  await rowOf(page, member).getByRole("checkbox").first().uncheck();
  await expect(findingsTab(page)).toHaveText("Findings 2");

  // Focus is on the row's box, which goes away with the panel.
  await runUnfocused(page);
  await expect(tabs(page)).toHaveCount(0);
  // The hand mark, the value ticked, and the one left visible.
  await expect(marksPanel(page).getByRole("listitem")).toHaveCount(3);
  await expect(marksPanel(page).getByRole("heading", { name: "Marks", exact: true })).toBeFocused();
  await expect(page.getByRole("separator", { name: "Resize the marks panel" })).toHaveCount(1);
});

test("by keyboard one Tab stop holds the tabs; Left, Right, Home and End move between them and focus goes along", async ({ page }) => {
  await reviewed(page);
  await findingsTab(page).focus();
  for (const [key, front] of [["ArrowRight", "Marks"], ["ArrowRight", "Marks"], ["ArrowLeft", "Findings"], ["End", "Marks"], ["Home", "Findings"]] as const) {
    await page.keyboard.press(key);
    await expectInFront(page, front);
    await expect(front === "Marks" ? marksTab(page) : findingsTab(page)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(findingsPanel(page).getByRole("checkbox", { name: "All findings" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(findingsTab(page)).toBeFocused();
});

test("folded groups, the marks panel's view and the findings picked to merge are kept over a switch and back", async ({ page }) => {
  await reviewed(page);
  await rowOf(page, account).getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await findingsPanel(page).getByRole("button", { name: "Phone · 1" }).click();
  await expect(findingRows(page)).toHaveCount(1);
  await marksTab(page).click();
  await marksPanel(page).getByRole("button", { name: "Person · 1" }).click();
  await expect(marksPanel(page).getByRole("listitem")).toHaveCount(0);

  await findingsTab(page).click();
  await expect(findingsPanel(page)).toContainText("1 picked");
  await expect(findingsPanel(page).getByRole("button", { name: "Phone · 1" })).toHaveAttribute("aria-expanded", "false");
  await expect(findingRows(page)).toHaveCount(1);
  await marksTab(page).click();
  await expect(marksPanel(page).getByRole("button", { name: "Person · 1" })).toHaveAttribute("aria-expanded", "false");
});

test("a found value picked to merge on the page with Marks in front brings Findings forward, whose merge bar and live region say so", async ({ page }) => {
  await reviewed(page);
  await marksTab(page).click();
  await page.locator("#page-1 [data-finding]").first().click({ modifiers: ["ControlOrMeta"], ...throughSurface });
  await expectInFront(page, "Findings");
  await expect(findingsPanel(page)).toContainText("1 picked");
  await expect(announced(page, `${account} picked, 1 picked`)).toBeAttached();
});

test("the marks a second run makes of the findings show, and a fold in the Marks tab is kept", async ({ page }) => {
  await reviewed(page);
  await marksTab(page).click();
  await marksPanel(page).getByRole("button", { name: "Person · 1" }).click();
  await findingsTab(page).click();
  await settle(page);
  await expect(marksPanel(page)).toContainText("6 marks");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^4471-2290-5531/, /^7788 2211/]);
  await expect(marksPanel(page).getByRole("button", { name: "Person · 1" })).toHaveAttribute("aria-expanded", "false");
});

test("Findings is in front again after another document or the Stand-ins tab, whatever was chosen before", async ({ page }) => {
  await reviewed(page);
  await addDocuments(page, oneWordPdf);
  await show(page, "one-word.pdf");
  await expect(tabs(page)).toHaveCount(0);
  await expect(marksPanel(page)).toHaveCount(1);

  await show(page, "auto-edges.pdf");
  await marksTab(page).click();
  await expectInFront(page, "Marks");
  await show(page, "one-word.pdf");
  await show(page, "auto-edges.pdf");
  await expectInFront(page, "Findings");

  await marksTab(page).click();
  await setMode(page, "Pseudonymise");
  await page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab", { name: "Stand-ins" }).click();
  await show(page, "auto-edges.pdf");
  await expectInFront(page, "Findings");
});

test("a type picker opened under Marks while the model reads stays open as the run ends with nothing found", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 0: "hold" } });
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await markText(page, 1, dear, "Redacted");
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 1 of 1");
  await marksTab(page).click();
  await changeType(marksPanel(page), /^Change type of Dear/);
  const picker = marksPanel(page).getByRole("combobox", { name: "Type for this mark" });
  await picker.fill("Pers");
  await model.release();

  await expect(tabs(page)).toHaveCount(0);
  await expect(picker).toHaveValue("Pers");
  await expect(picker).toBeFocused();
  await picker.press("Enter");
  await expect(marksPanel(page).getByRole("listitem")).toContainText("Person");
});

test("while the model reads, the counts so far show on the tabs and in the panel, and an empty Marks tab says how to mark, as it does with no run", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 2: "hold" }, hits: { 0: [statement], 2: [{ text: "page 3", identifier: "person", label: "last_name" }] } });
  await openPdf(page, pagesPdf);
  await expect(marksPanel(page)).toContainText(howToMark);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 3 of 12");
  await expect(tabs(page).getByRole("tab")).toHaveText(["Findings 4", "Marks 0"]);
  await expect(findingsPanel(page)).toContainText("4 so far");

  await marksTab(page).click();
  await expect(marksPanel(page)).toContainText(howToMark);
  await model.release();
  // The model reads on, and the tab the user chose stays in front.
  await expect(findingsTab(page)).toHaveText("Findings 5");
  await expect(stopButton(page)).toHaveCount(0);
  await expectInFront(page, "Marks");
  await expect(marksPanel(page)).toContainText(howToMark);

  await findingsTab(page).click();
  await expect(section(page, "Model")).toBeVisible();
  await expect(sectionRows(page, "Model")).toHaveCount(2);
});

test("a click on a found value on the page brings Findings forward with its row at the top, also when its group was folded", async ({ page }) => {
  await openApp(page);
  // 300 card numbers on page 2, six to a line.
  await openPdf(page, fixturePath("fixtures/auto-shapes.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).not.toHaveCount(0);
  const found = page.locator("#page-2 [data-finding]");
  await page.locator("#page-2").scrollIntoViewIfNeeded();
  for (const [at, folded] of [[40, false], [100, true]] as const) {
    if (folded) await findingsPanel(page).getByRole("button", { name: /^Payment card · / }).click();
    await marksTab(page).click();
    await expectInFront(page, "Marks");
    await found.nth(at).click(throughSurface);
    await expectInFront(page, "Findings");
    await expect(chosenRow(page)).toHaveCount(1);
    await expect.poll(() => fromListTop(page)).toBeLessThanOrEqual(1.5);
  }

  // Unticking with the cross selects nothing, so the tab in front stays.
  await marksTab(page).click();
  await found.nth(150).hover(throughSurface);
  await page.locator("#page-2 [data-place-cross]:not(.opacity-0)").first().click(throughSurface);
  await expectInFront(page, "Marks");
});

test("by keyboard a found value's cross brings Findings forward, and unticking with it moves focus to the row's tick, also in a folded group", async ({ page }) => {
  await reviewed(page);
  const tick = rowOf(page, account).getByRole("checkbox").first();
  await marksTab(page).click();
  await page.getByRole("separator", { name: "Resize the findings panel" }).focus();
  const focused = () => crosses(page).first().evaluate((cross) => cross === document.activeElement);
  for (let presses = 0; presses < 20 && !(await focused()); presses++) await page.keyboard.press("Shift+Tab");
  await expect(crosses(page).first()).toBeFocused();
  await expectInFront(page, "Findings");
  await page.keyboard.press("Enter");
  await expect(tick).not.toBeChecked();
  await expect(tick).toBeFocused();

  await tick.check();
  const group = findingsPanel(page).getByRole("button", { name: "Bank account number (US) · 1" });
  await page.locator("#page-1 [data-finding]").first().click(throughSurface);
  await group.click();
  await expect(rowOf(page, account)).toHaveCount(0);
  await crosses(page).first().focus();
  await page.keyboard.press("Enter");
  await expect(tick).not.toBeChecked();
  await expect(tick).toBeFocused();
});

test("focus in the marks panel goes to the Findings heading once findings come in front of it, and a dismissed message leaves focus in the panel shown", async ({ page }) => {
  await refMarked(page);
  await marksPanel(page).getByRole("link", { name: "Ref" }).focus();
  await runUnfocused(page);
  const heading = findingsPanel(page).getByRole("heading", { name: "Findings", exact: true });
  await expect(heading).toBeFocused();

  await marksTab(page).click();
  await addDocuments(page, noPagesPdf);
  await notifications(page).getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");
  await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
  await expect(marksPanel(page).getByRole("heading", { name: "Marks", exact: true })).toBeFocused();
});

test("a click on a mark on the page brings Marks forward with its row at the top, also when its group was folded; its cross leaves the tab as it is", async ({ page }) => {
  await openApp(page);
  // 300 card numbers on page 2, six to a line.
  await openPdf(page, fixturePath("fixtures/auto-shapes.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).not.toHaveCount(0);
  await settle(page);
  await expect(tabs(page)).toHaveCount(0);
  await expect(notifications(page)).toContainText(everythingMarked);
  // One value taken off the marks is a finding again with the next run, so both tabs are there.
  await removeMark(marksPanel(page), /^Remove mark/);
  await runAuto(page);
  await expectInFront(page, "Findings");
  await expect(findingsTab(page)).toHaveText("Findings 1");
  await page.locator("#page-2").scrollIntoViewIfNeeded();
  const drawn = page.locator("#page-2 [id^='mark-']");
  for (const [at, folded] of [[40, false], [100, true]] as const) {
    if (folded) {
      await marksTab(page).click();
      await marksPanel(page).getByRole("button", { name: /^Payment card · / }).click();
      await findingsTab(page).click();
    }
    await expectInFront(page, "Findings");
    await drawn.nth(at).click(throughSurface);
    await expectInFront(page, "Marks");
    await expect(chosenRow(page)).toHaveCount(1);
    await expect.poll(() => fromListTop(page)).toBeLessThanOrEqual(1.5);
    await findingsTab(page).click();
  }

  await drawn.nth(150).hover(throughSurface);
  // The cross unticks that value, which stays in the marks, left visible, and is not offered again
  // (docs/designs/phased-workbench.md, section 3).
  await page.locator("#page-2 [data-place-cross]:not(.opacity-0)").first().click(throughSurface);
  await expect(page.locator("#page-2 [data-visible]")).toHaveCount(1);
  await expect(findingsTab(page)).toHaveText("Findings 1");
  await expectInFront(page, "Findings");
});

test("by keyboard a mark's cross that takes focus brings Marks forward", async ({ page }) => {
  await reviewed(page);
  await page.getByRole("application", { name: /^Page 1, / }).focus();
  const cross = page.getByRole("button", { name: "Untick Ref", exact: true });
  await tabTo(page, cross);
  await expectInFront(page, "Marks");
  await expect(chosenRow(page)).toHaveText(/^Ref/);
  await expect(cross).toBeFocused();
});

/** Undoes or redoes `step` with `before` in front, and expects `after` in front and the row that starts with `selects` selected, or none. */
async function steps(page: Page, direction: "Undo" | "Redo", step: string, before: "Findings" | "Marks", after: "Findings" | "Marks", selects?: string): Promise<void> {
  await (before === "Findings" ? findingsTab(page) : marksTab(page)).click();
  const button = direction === "Undo" ? undoButton(page) : redoButton(page);
  await expect(button).toHaveAttribute("title", `${direction}: ${step}`);
  await button.click();
  await expect(announced(page, `${direction === "Undo" ? "Undone" : "Redone"}: ${step}`)).toBeAttached();
  await expectInFront(page, after);
  if (selects === undefined) return;
  await expect(chosenRow(page)).toHaveText(new RegExp(`^${selects}`));
  await expect(chosenRow(page)).toBeInViewport();
}

test("undo and redo of a step on marks bring Marks forward when the mark is there after it, and leave the tab when it is not; making a mark leaves it too", async ({ page }) => {
  await reviewed(page);
  await markText(page, 1, acct, "Redacted");
  await expectInFront(page, "Findings");
  await steps(page, "Undo", "mark Acct", "Findings", "Findings");
  await steps(page, "Redo", "mark Acct", "Findings", "Marks", "Acct");
  await steps(page, "Undo", "mark Acct", "Marks", "Marks");
  await drawBox(page, 1, [300, 300, 360, 340], "Redacted");
  await expectInFront(page, "Marks");
  await steps(page, "Undo", "mark a box", "Findings", "Findings");
  await steps(page, "Redo", "mark a box", "Findings", "Marks", "Box");

  await changeType(marksPanel(page), /^Change type of Ref/);
  await pickType(page, "Company");
  await steps(page, "Undo", "type of Ref", "Findings", "Marks", "Ref");
  await steps(page, "Redo", "type of Ref", "Findings", "Marks", "Ref");
  await removeMark(marksPanel(page), /^Remove mark Ref/);
  await steps(page, "Undo", "remove Ref", "Findings", "Marks", "Ref");
  await steps(page, "Redo", "remove Ref", "Findings", "Findings");
});

test("undo and redo of Hide at the gate bring Marks forward only as the marks come back", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "tabs-copy-")), "edges-copy.pdf");
  await copyFile(edgesPdf, copy);
  await fakeDetection(page, preparedHits, [[account, "us-bank-account", checked], [member, "phone", checked]]);
  await openApp(page);
  await openPdf(page, edgesPdf, copy);
  await show(page, "edges-copy.pdf");
  await markText(page, 1, ref, "Person");
  await approve(page, asks());
  await show(page, "auto-edges.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);
  await marksTab(page).click();
  await proposalGate(page).getByRole("button", { name: "Hide Ref" }).click();
  await steps(page, "Undo", "hide Ref", "Findings", "Findings");
  await steps(page, "Redo", "hide Ref", "Findings", "Marks", "Ref");
});

test("undo and redo of a review step bring Findings forward with its row selected; one of every row leaves the tab", async ({ page }) => {
  await reviewed(page);
  await rowOf(page, member).getByRole("checkbox").first().uncheck();
  await steps(page, "Undo", `untick ${member}`, "Marks", "Findings", member);
  await steps(page, "Redo", `untick ${member}`, "Marks", "Findings", member);

  await rowOf(page, member).getByRole("button", { name: `Change the type of ${member}` }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: `Type for ${member}` }).fill("Company");
  await page.keyboard.press("Enter");
  await steps(page, "Undo", `type of ${member}`, "Marks", "Findings", member);
  await steps(page, "Redo", `type of ${member}`, "Marks", "Findings", member);

  await rowOf(page, member).getByRole("link").click();
  await page.getByRole("slider", { name: "End of the finding, place 1 of 1", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await steps(page, "Undo", `edges of ${member}`, "Marks", "Findings", member);
  await steps(page, "Redo", `edges of ${member}`, "Marks", "Findings", member);

  await findingsPanel(page).getByRole("checkbox", { name: "All findings" }).check();
  await steps(page, "Undo", "tick all", "Marks", "Marks");
  await steps(page, "Redo", "tick all", "Marks", "Marks");
});

test("undo and redo of a merge bring Findings forward with the row they leave", async ({ page }) => {
  // On auto-edges.pdf's first line, side by side.
  await fakeDetection(page, preparedHits, [["7788", "us-bank-account", checked], ["2211", "us-bank-account", checked]]);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  for (const part of ["7788", "2211"]) await rowOf(page, part).getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await findingsPanel(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(rowOf(page, account)).toHaveCount(1);
  await steps(page, "Undo", `merge of ${account}`, "Marks", "Findings", "7788");
  await steps(page, "Redo", `merge of ${account}`, "Marks", "Findings", account);
});

test("an undo after Hide marked a value whose finding was unticked takes back Hide first, which selects no row and leaves the tab, then the untick", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "tabs-copy-")), "edges-copy.pdf");
  await copyFile(edgesPdf, copy);
  await fakeDetection(page, preparedHits, [[account, "us-bank-account", checked], [member, "phone", checked]]);
  await openApp(page);
  await openPdf(page, edgesPdf, copy);
  await chooseProfile(page, []);
  await show(page, "edges-copy.pdf");
  await markText(page, 1, [120.7, 79.1, 177.4, 95.6], "Person");
  await approve(page, asks());
  await show(page, "auto-edges.pdf");
  await runButton(page).click();
  await rowOf(page, account).getByRole("checkbox").first().uncheck();
  await marksTab(page).click();
  await hideAll(page);
  await findingsTab(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await steps(page, "Undo", `hide ${account}`, "Marks", "Marks");
  await steps(page, "Undo", `untick ${account}`, "Marks", "Findings", account);
});

test("focus left in the panel behind by an undo goes to the heading of the panel in front", async ({ page }) => {
  await reviewed(page);
  await markText(page, 1, acct, "Redacted");
  await undoButton(page).click();
  await rowOf(page, member).getByRole("checkbox").first().focus();
  await page.keyboard.press("ControlOrMeta+y");
  await expectInFront(page, "Marks");
  await expect(marksPanel(page).getByRole("heading", { name: "Marks", exact: true })).toBeFocused();

  await page.keyboard.press("ControlOrMeta+z");
  await findingsTab(page).click();
  await rowOf(page, member).getByRole("checkbox").first().uncheck();
  await marksTab(page).click();
  await marksPanel(page).getByRole("link", { name: "Ref" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expectInFront(page, "Findings");
  await expect(findingsPanel(page).getByRole("heading", { name: "Findings", exact: true })).toBeFocused();
});
