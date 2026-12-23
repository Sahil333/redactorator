// Marking by hand while Auto runs and while its findings are open (docs/designs/mark-during-review.md):
// marks are made with every tool, spread at once and stay whatever becomes of the findings. A found
// value is always either listed or marked: it leaves Findings once marks cover every place of it,
// and is back as it was once they do not. Undo takes back the latest step, mark or review change,
// down to the start of the run. The model worker is a fake (fakes.ts, fakeModel), which finds each
// value where it first appears on a page. The outside checker judges the files.
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  applyAndDownload,
  approve,
  documentId,
  downloadButton,
  dragText,
  drawBox,
  eyeButton,
  firstProject,
  fixturePath,
  marks,
  markText,
  messageWith,
  openApp,
  openPdf,
  openStandIns,
  pickType,
  saved,
  saveFile,
  selectText,
  setMode,
  show,
  showCleaned,
  showOriginal,
  tabTo,
  toScreen,
  type PointBox,
} from "./app";
import {
  accept,
  checked,
  chooseProfile,
  endEmptyReview,
  everythingMarked,
  findingRows,
  findingsPanel,
  labelled,
  openWithModel,
  preparedHits,
  recordAnnouncements,
  runButton,
  sectionHeader,
  stopButton,
  type Prepared,
} from "./auto";
import { test } from "./coverage";
import { fakeDetection, holdApprovalSearch, holdPageTexts, holdRead, refuseApply, warnApply, type FakeModelHit, type ModelFake } from "./fakes";
import { judge } from "./oracle";

// merge-names.pdf (tests/oracle/README.md), in 12 pt Helvetica at x 72: "I, Shams Hasan Rizvi, of 14 Park
// Road, state as follows." on page 1; "The lease was signed by Shams" and "Hasan Rizvi in front of the agent."
// on page 2; "Later Shams called Priya Natarajan and Hasan Rizvi." on page 3; a card number on page 4.
const namesPdf = fixturePath("fixtures/merge-names.pdf");
const rizviOnOne: PointBox = [160.7, 79.1, 186.7, 95.6];
const parkRoad: PointBox = [206.7, 79.1, 280.1, 95.6];
const follows: PointBox = [332.1, 79.1, 368.8, 95.6];
const leaseOnTwo: PointBox = [72, 79.1, 124.7, 95.6];
const calledOnThree: PointBox = [143.4, 79.1, 174.7, 95.6];
const card = "4111 1111 1111 1111";
const rizvi: FakeModelHit = { text: "Rizvi", identifier: "person", label: "last_name" };
const shams: FakeModelHit = { text: "Shams", identifier: "person", label: "first_name" };
const priya: FakeModelHit = { text: "Priya Natarajan", identifier: "person", label: "full_name" };

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times, "4471-2290-5531" and "4471 2290 5531", one value.
const edgesPdf = fixturePath("fixtures/auto-edges.pdf");
const account = "7788 2211";
const member = "4471-2290-5531";
const accountAndMember: readonly Prepared[] = [
  [account, "us-bank-account", labelled],
  [member, "payment-card", checked],
];
const acct: PointBox = [72, 79.1, 95.3, 95.6];
const ref: PointBox = [72, 139.1, 90.7, 155.6];

const earlierSteps = "Earlier steps can be undone once the findings are accepted or closed.";

const banner = (page: Page): Locator => page.getByRole("banner");
const undoButton = (page: Page): Locator => banner(page).getByRole("button", { name: "Undo", exact: true });
const redoButton = (page: Page): Locator => banner(page).getByRole("button", { name: "Redo", exact: true });
const tab = (page: Page, name: "Findings" | "Marks"): Locator => page.getByRole("tablist", { name: "Findings and marks" }).getByRole("tab", { name: new RegExp(`^${name} \\d+$`) });
const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByRole("link", { name: text, exact: true }) });
const tickOf = (page: Page, text: string): Locator => rowOf(page, text).getByRole("checkbox");
const markRow = (page: Page, text: string): Locator => marks(page).filter({ has: page.getByRole("link", { name: text, exact: true }) });
const startEdge = (page: Page, place: number, of: number): Locator => page.getByRole("slider", { name: `Start of the finding, place ${place} of ${of}`, exact: true });

/** Marks every place of `text` as `type` from the search bar, and closes the bar. */
async function markAll(page: Page, text: string, type: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+f");
  const bar = page.getByRole("search", { name: "Find in this document" });
  await bar.getByRole("searchbox", { name: "Find" }).fill(text);
  await bar.getByRole("button", { name: /^Type for the marks/ }).click();
  const picker = page.getByRole("combobox", { name: "Type for the marks" });
  await picker.fill(type);
  await picker.press("Enter");
  await bar.getByRole("button", { name: /^Mark \d+ match/ }).click();
  await bar.getByRole("button", { name: "Close find" }).click();
}

/** Undoes the next step, which has to be `step`. */
async function undo(page: Page, step: string): Promise<void> {
  await expect(undoButton(page)).toHaveAttribute("title", `Undo: ${step}`);
  await undoButton(page).click();
}

/** Redoes the next step, which has to be `step`. */
async function redo(page: Page, step: string): Promise<void> {
  await expect(redoButton(page)).toHaveAttribute("title", `Redo: ${step}`);
  await redoButton(page).click();
}

/** Presses the cross of the mark `name` on page `pageNumber`, over which `box` lies. */
async function pressCross(page: Page, name: string, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<void> {
  await page.mouse.move(...(await toScreen(page, pageNumber, (x0 + x1) / 2, (y0 + y1) / 2)));
  const cross = page.locator(`#page-${pageNumber}`).getByRole("button", { name: `Remove ${name}`, exact: true });
  await expect(cross).toHaveCSS("opacity", "1");
  const area = await cross.boundingBox();
  if (area === null) throw new Error("The cross is not on screen");
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
}

async function closeReview(page: Page): Promise<void> {
  await findingsPanel(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();
  await expect(findingsPanel(page)).toHaveCount(0);
}

/** Opens merge-names.pdf, on which the model finds `hits` and the patterns the card, and runs Auto; the model holds page `held`, by its index, until it is released. */
async function namesRun(page: Page, hits: Readonly<Record<number, readonly FakeModelHit[]>>, held?: number, before: () => Promise<void> = () => Promise.resolve()): Promise<ModelFake> {
  const model = await openWithModel(page, { hits, ...(held !== undefined && { pages: { [held]: "hold" } }) });
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await before();
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText(held === undefined ? /^Model · (\d+|nothing found)$/ : `Model · reading page ${held + 1} of 4`);
  return model;
}

/** Opens auto-edges.pdf and runs Auto, which finds its account and member numbers. */
async function edgesReview(page: Page, before: () => Promise<void> = () => Promise.resolve(), rows = 2): Promise<void> {
  await fakeDetection(page, preparedHits, accountAndMember);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await before();
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

test("one pass while the model reads: untick, mark a missed value, widen a finding, draw a box, undo twice, then accept and approve; nothing chosen is left in the file", async ({ page }) => {
  const model = await namesRun(page, { 0: [rizvi], 1: [rizvi], 2: [rizvi, priya] }, 2);
  await tickOf(page, card).uncheck();
  await markText(page, 1, parkRoad, "Address");
  await expect(tab(page, "Marks")).toHaveText("Marks 1");
  await expect(tab(page, "Findings")).toHaveAttribute("aria-selected", "true");
  const widen = async () => {
    await rowOf(page, "Rizvi").getByRole("link").click();
    await expect(startEdge(page, 1, 2)).toBeFocused();
    for (const _ of "Hasan") await page.keyboard.press("ArrowLeft");
    await expect(startEdge(page, 1, 2)).toHaveAttribute("aria-valuetext", "Hasan Rizvi");
  };
  await widen();
  await drawBox(page, 2, leaseOnTwo, "Redacted");
  await undo(page, "mark a box");
  await undo(page, "edges of Rizvi");
  await expect(rowOf(page, "Rizvi")).not.toContainText("Edges moved");
  await expect(tab(page, "Marks")).toHaveText("Marks 1");
  await widen();

  await model.release();
  await expect(stopButton(page)).toHaveCount(0);
  await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-places", "3");
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(3);
  await approve(page, undefined);
  await judge(namesPdf, await applyAndDownload(page), [
    { check: "absent", values: ["Rizvi", "Hasan", "Park Road", "Priya", "Natarajan"] },
    { check: "kept", values: ["The lease was signed by Shams", "in front of the agent.", card] },
    { check: "structure" },
  ]);
});

test("Mark all on a found value takes its row off Findings; undo, the mark's cross and Don't hide here each bring it back with its tick, type and edges", async ({ page }) => {
  await namesRun(page, { 0: [rizvi, shams], 1: [rizvi], 2: [rizvi] });
  await rowOf(page, "Rizvi").getByRole("button", { name: "Change the type of Rizvi" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Type for Rizvi" }).fill("Company");
  await page.keyboard.press("Enter");
  await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-identifier", "company");
  await rowOf(page, "Rizvi").getByRole("link").click();
  for (const _ of "Hasan") await page.keyboard.press("ArrowLeft");
  await expect(startEdge(page, 1, 3)).toHaveAttribute("aria-valuetext", "Hasan Rizvi");
  await tickOf(page, "Rizvi").uncheck();
  const isBack = async () => {
    await tab(page, "Findings").click();
    await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-identifier", "company");
    await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-places", "3");
    await expect(rowOf(page, "Rizvi")).toContainText("Edges moved in 3 of 3 places");
    await expect(tickOf(page, "Rizvi")).not.toBeChecked();
  };
  const markIt = async () => {
    await markAll(page, "Hasan Rizvi", "Person");
    await expect(rowOf(page, "Rizvi")).toHaveCount(0);
    await expect(tab(page, "Findings")).toHaveText("Findings 2");
    await expect(tab(page, "Findings")).toHaveAttribute("aria-selected", "true");
    await tab(page, "Marks").click();
    await expect(markRow(page, "Hasan Rizvi")).toContainText("Person · 3 places");
  };
  await isBack();

  await markIt();
  await undo(page, "mark 3 places");
  await expect(tab(page, "Findings")).toHaveText("Findings 3");
  // The row was selected from its link; focus stays on Undo as it comes back.
  await expect(undoButton(page)).toBeFocused();
  await isBack();

  await markIt();
  await pressCross(page, "Hasan Rizvi", 1, [122.7, 79.1, 186.7, 95.6]);
  await isBack();

  // Hidden across the project once an approval says so, the value can be kept visible here.
  await markIt();
  await tab(page, "Findings").click();
  await closeReview(page);
  await approve(page, undefined);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await tab(page, "Marks").click();
  await markRow(page, "Hasan Rizvi").getByRole("button", { name: /^Don't hide Hasan Rizvi/ }).click();
  await tab(page, "Findings").click();
  await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-places", "3");
  await expect(tickOf(page, "Rizvi")).toBeChecked();
  await undo(page, "Don't hide Hasan Rizvi here");
  await expect(rowOf(page, "Rizvi")).toHaveCount(0);
});

test("a finding widened over a hand mark stays listed, and Accept removes the whole name", async ({ page }) => {
  await namesRun(page, { 0: [rizvi], 1: [rizvi], 2: [rizvi] });
  await rowOf(page, "Rizvi").getByRole("link").click();
  await expect(startEdge(page, 1, 3)).toBeFocused();
  for (const _ of "Hasan") await page.keyboard.press("ArrowLeft");
  await markAll(page, "Rizvi", "Person");
  await expect(tab(page, "Marks")).toHaveText("Marks 3");
  await expect(rowOf(page, "Rizvi")).toHaveAttribute("data-places", "3");
  await expect(rowOf(page, "Rizvi")).toContainText("Edges moved in 3 of 3 places");
  await accept(page, 2);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(markRow(page, "Hasan Rizvi")).toContainText("3 places");
  await judge(namesPdf, await applyAndDownload(page), [
    { check: "absent", values: ["Rizvi", "Hasan"] },
    { check: "kept", values: ["The lease was signed by Shams", "of 14 Park Road, state as follows."] },
    { check: "structure" },
  ]);
});

test("the last finding marked by hand leaves an empty review; it is back after Undo, and after a reload once the mark is removed", async ({ page }) => {
  await fakeDetection(page, preparedHits, [[account, "us-bank-account", labelled]]);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  await markAll(page, account, "Person");
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await undo(page, "mark 3 places");
  await expect(rowOf(page, account)).toHaveAttribute("data-places", "3");
  await redo(page, "mark 3 places");
  // The marks are selected again, which brings their tab forward.
  await tab(page, "Findings").click();
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await saved(page);

  await page.reload();
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await tab(page, "Marks").click();
  await markRow(page, account).getByRole("button", { name: /^Remove mark/ }).click();
  await tab(page, "Findings").click();
  await expect(rowOf(page, account)).toHaveAttribute("data-places", "3");
  await expect(tickOf(page, account)).toBeChecked();
  await markAll(page, account, "Person");
  await endEmptyReview(page, "Accept");
  await expect(markRow(page, account)).toContainText("3 places");
});

test("a value marked before the model reaches its page is not listed, and is once the mark is undone, also when it is all the model found", async ({ page }) => {
  const model = await namesRun(page, { 2: [priya] }, 1);
  await markAll(page, "Priya Natarajan", "Person");
  await model.release();
  await expect(stopButton(page)).toHaveCount(0);
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 0");
  await undo(page, "mark Priya Natarajan");
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(tickOf(page, "Priya Natarajan")).toBeChecked();
});

test("a mark from before the run can be retyped during the review, and once removed its value is in Findings", async ({ page }) => {
  await edgesReview(page, async () => {
    await markText(page, 1, [120.7, 79.1, 177.4, 95.6], "Person");
    await markText(page, 1, ref, "Redacted");
  }, 1);
  await tab(page, "Marks").click();
  await expect(markRow(page, account)).toContainText("Person · 3 places");
  await markRow(page, account).getByRole("button", { name: /^Change type of/ }).click();
  await pickType(page, "Address");
  await expect(markRow(page, account)).toContainText("Address · 3 places");
  await expect(tab(page, "Findings")).toHaveText("Findings 1");
  await markRow(page, account).getByRole("link").focus();
  await page.keyboard.press("Delete");
  await expect(markRow(page, account)).toHaveCount(0);
  // Focus goes on in the marks, not to the finding that came back.
  await expect(markRow(page, "Ref").getByRole("link")).toBeFocused();
  await tab(page, "Findings").click();
  await expect(rowOf(page, account)).toHaveAttribute("data-places", "3");
  await expect(tickOf(page, account)).toBeChecked();

  await undo(page, `remove ${account}`);
  await undo(page, `type of ${account}`);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).toHaveAccessibleDescription(earlierSteps);
});

test("undo and redo take ticks and marks in turn, a new step of either clears the redo of both, and a mark between two presses on an edge parts them", async ({ page }) => {
  await edgesReview(page);
  await tickOf(page, account).uncheck();
  await markText(page, 1, ref, "Redacted");
  await tickOf(page, member).uncheck();
  await undo(page, `untick ${member}`);
  await undo(page, "mark Ref");
  await expect(tab(page, "Marks")).toHaveText("Marks 0");
  await undo(page, `untick ${account}`);
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("aria-description");
  await redo(page, `untick ${account}`);
  await redo(page, "mark Ref");
  await expect(tab(page, "Marks")).toHaveText("Marks 1");
  await redo(page, `untick ${member}`);
  await expect(tickOf(page, member)).not.toBeChecked();
  await expect(redoButton(page)).toBeDisabled();

  // A new mark clears a tick's redo, and a tick a mark's.
  await undo(page, `untick ${member}`);
  await markText(page, 1, acct, "Redacted");
  await expect(redoButton(page)).toBeDisabled();
  await undo(page, "mark Acct");
  await tickOf(page, member).uncheck();
  await expect(redoButton(page)).toBeDisabled();
  await tickOf(page, member).check();

  const end = page.getByRole("slider", { name: "End of the finding, place 1 of 1", exact: true });
  const press = async (reads: string) => {
    await rowOf(page, member).getByRole("link").click();
    await end.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(end).toHaveAttribute("aria-valuetext", reads);
  };
  await press("4471-2290-553");
  await markText(page, 1, acct, "Redacted");
  await press("4471-2290-55");
  await undo(page, `edges of ${member}`);
  await undo(page, "mark Acct");
  // A mark made and undone in between parts them too.
  await press("4471-2290-55");
  await undo(page, `edges of ${member}`);
  await expect(rowOf(page, member)).toContainText("Edges moved");
  await undo(page, `edges of ${member}`);
  await expect(rowOf(page, member)).not.toContainText("Edges moved");
});

test("a mark made after another document was approved during the run can be undone", async ({ page }) => {
  const copy = join(await mkdtemp(join(tmpdir(), "marking-copy-")), "names-copy.pdf");
  await copyFile(namesPdf, copy);
  const model = await openWithModel(page, { hits: { 0: [rizvi] }, pages: { 1: "hold" } });
  await openPdf(page, namesPdf, copy);
  await chooseProfile(page, []);
  await show(page, "merge-names.pdf");
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 2 of 4");
  await markText(page, 1, follows, "Redacted");
  await show(page, "names-copy.pdf");
  await markText(page, 1, parkRoad, "Address");
  await approve(page, /hides 1 place in merge-names\.pdf/);

  await show(page, "merge-names.pdf");
  await expect(tab(page, "Marks")).toHaveText("Marks 2");
  // The approval ends the steps on marks made before it.
  await expect(undoButton(page)).toBeDisabled();
  await markText(page, 3, calledOnThree, "Redacted");
  await undo(page, "mark called");
  await expect(tab(page, "Marks")).toHaveText("Marks 2");
  await model.release();
  await expect(stopButton(page)).toHaveCount(0);
});

for (const ends of ["Accept", "Close"] as const) {
  test(`after ${ends} the hand mark of the review is still there, and undo takes ${ends === "Accept" ? "the accepted marks and then it" : "it"} back`, async ({ page }) => {
    await edgesReview(page);
    await markText(page, 1, ref, "Redacted");
    if (ends === "Accept") {
      await accept(page, 2);
      await expect(marks(page)).toHaveCount(3);
      await undoButton(page).click();
      await expect(page.getByRole("dialog", { name: "Undo Auto's marks?" })).toContainText("The findings do not come back.");
      await page.getByRole("dialog", { name: "Undo Auto's marks?" }).getByRole("button", { name: "Remove marks" }).click();
      await expect(findingsPanel(page)).toHaveCount(0);
    } else await closeReview(page);
    await expect(marks(page)).toHaveText([/^Ref/]);
    await undo(page, "mark Ref");
    await expect(marks(page)).toHaveCount(0);
    await expect(undoButton(page)).toBeDisabled();
  });
}

for (const when of ["a run", "a review"] as const) {
  test(`text selection, a box, the keyboard and Mark all each mark during ${when}, and a mark spreads at once`, async ({ page }) => {
    const model = await namesRun(page, { 0: [rizvi], 1: [shams] }, when === "a run" ? 1 : undefined);
    const count = (marked: number) => expect(tab(page, "Marks")).toHaveText(`Marks ${marked}`);
    await selectText(page, 1, [82, 79.1, 119.4, 95.6]);
    await pickType(page, "Person");
    // "Shams" is on pages 1, 2 and 3.
    await count(3);
    await drawBox(page, 1, [72, 300, 200, 340], "Redacted");
    await count(4);

    await banner(page).getByRole("button", { name: "Select text", exact: true }).click();
    const surface = page.getByRole("application", { name: /^Page 3, / });
    await page.locator("#page-3").scrollIntoViewIfNeeded();
    await expect(page.getByRole("img", { name: "Page 3" })).toBeVisible();
    await surface.focus();
    // "Later", the first word on the page.
    await expect(async () => {
      await page.keyboard.press("ArrowRight");
      await expect(page.getByText("Selected: Later", { exact: true })).toHaveCount(1, { timeout: 500 });
    }).toPass();
    await page.keyboard.press("Enter");
    await pickType(page, "Redacted");
    await count(5);

    await markAll(page, "Priya Natarajan", "Person");
    await count(6);
    if (when === "a run") {
      await expect(stopButton(page)).toBeVisible();
      await model.release();
      await expect(stopButton(page)).toHaveCount(0);
    }
    await expect(rowOf(page, "Shams")).toHaveCount(0);
    await count(6);
  });
}

test("a reload keeps the marks, the rows and the ticks, and the undo steps are gone", async ({ page }) => {
  await edgesReview(page);
  await tickOf(page, member).uncheck();
  await markText(page, 1, ref, "Redacted");
  await markText(page, 1, acct, "Redacted");
  await saved(page);
  await page.reload();
  await expect(findingRows(page)).toHaveCount(2);
  await expect(tickOf(page, member)).not.toBeChecked();
  await expect(tickOf(page, account)).toBeChecked();
  // "Acct" is on two lines.
  await expect(tab(page, "Marks")).toHaveText("Marks 3");
  await expect(undoButton(page)).toBeDisabled();
  await expect(undoButton(page)).not.toHaveAttribute("aria-description");
});

test("a value marked by hand while Accept works keeps its marks and type, and Accept marks no place of it twice", async ({ page }) => {
  await edgesReview(page);
  // Accept reads the document's stored text before it marks.
  const release = await holdRead(page, `${await documentId(page, firstProject, "auto-edges.pdf")}.json`, 1);
  await accept(page, 2);
  await markAll(page, account, "Person");
  await expect(tab(page, "Marks")).toHaveText("Marks 3");
  await release();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(markRow(page, account)).toContainText("Person · 3 places");
  await expect(markRow(page, member)).toContainText("1 place");
  await expect(page.getByRole("complementary", { name: "Marks" })).toContainText("4 marks");
});

test("marking by hand never moves the pages: not as it takes a place off the finding selected, nor as the finding comes back", async ({ page }) => {
  // auto-pages.pdf (tests/oracle/README.md): "Statement page N" on each of its twelve pages.
  await fakeDetection(page, preparedHits, [["Statement", "company", checked]]);
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  // Pages 2 and 3 seen, so their found values are drawn.
  for (const seen of [2, 3]) {
    await page.locator(`#page-${seen}`).scrollIntoViewIfNeeded();
    await expect(page.locator(`#page-${seen} [data-finding]`)).toHaveCount(1);
  }
  const scrolled = () => page.locator("main").evaluate((pane) => pane.scrollTop);
  const statement: PointBox = [72, 79.1, 126.7, 95.6];
  await page.mouse.click(...(await toScreen(page, 1, 100, 87)));
  await expect(page.getByRole("slider").first()).toBeVisible();
  // From the end of "Statement page 1" back over the found value.
  await dragText(page, 1, [165, 87, 73, 87]);
  const before = await scrolled();
  await pickType(page, "Company");
  await expect(rowOf(page, "Statement")).toHaveAttribute("data-places", "11");
  await expect(page.getByRole("slider")).toHaveCount(0);
  expect(await scrolled()).toBe(before);

  // Selected on page 2, then marked everywhere; on page 3 its cross brings the row back.
  await page.mouse.click(...(await toScreen(page, 2, 100, 87)));
  await expect(page.getByRole("slider").first()).toBeVisible();
  await markAll(page, "Statement", "Person");
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await page.mouse.move(...(await toScreen(page, 3, 100, 87)));
  const onThree = await scrolled();
  await pressCross(page, "Statement", 3, statement);
  await expect(rowOf(page, "Statement")).toHaveAttribute("data-places", "11");
  expect(await scrolled()).toBe(onThree);
  await expect(page.getByRole("slider")).toHaveCount(0);
});

test("the pages stay put as a mark's spread takes the place just gone to off the finding", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Shams", "person", labelled]]);
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, namesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(rowOf(page, "Shams")).toHaveAttribute("data-places", "3");
  // Pages 2 and 3 seen, so their found values are drawn.
  for (const seen of [2, 3]) {
    await page.locator(`#page-${seen}`).scrollIntoViewIfNeeded();
    await expect(page.locator(`#page-${seen} [data-finding]`)).toHaveCount(1);
  }
  // "Shams Hasan", from its end back; it is on pages 1 and 2, and "Shams" alone on page 3.
  await dragText(page, 1, [156, 87, 83, 87]);
  await pickType(page, "Person");
  await expect(rowOf(page, "Shams")).toHaveAttribute("data-places", "2");
  await page.mouse.click(...(await toScreen(page, 2, 225, 87)));
  await expect(rowOf(page, "Shams")).toContainText("Place 1 of 2");
  const scrolled = () => page.locator("main").evaluate((pane) => pane.scrollTop);
  const before = await scrolled();
  await release();
  await expect(rowOf(page, "Shams")).toHaveAttribute("data-places", "1");
  expect(await scrolled()).toBe(before);
});

for (const [typing, open] of [
  ["a new mark's type", (page: Page) => selectText(page, 1, [130, 79.1, 166.7, 95.6])],
  [
    "a mark's new type, in the Marks tab",
    async (page: Page) => {
      await tab(page, "Marks").click();
      await marks(page).getByRole("button", { name: /^Change type of/ }).click();
    },
  ],
] as const) {
  test(`a finding gone to on a page still being read takes no focus from the picker while ${typing} is typed`, async ({ page }) => {
    await fakeDetection(page, preparedHits, [["4777 7777 7777 7778", "payment-card", checked]]);
    // The text of pages 1 and 2 arrives, and then none until released.
    const release = await holdPageTexts(page, 2);
    await openApp(page);
    await openPdf(page, fixturePath("fixtures/auto-pages.pdf"));
    await chooseProfile(page, []);
    await drawBox(page, 1, [300, 300, 360, 340], "Redacted");
    await runButton(page).click();
    // The card is on page 5.
    await findingRows(page).getByRole("link").click();
    await open(page);
    const picker = page.getByRole("combobox", { name: "Type for this mark" });
    await picker.fill("Pers");
    await release();
    await page.locator("#page-5").scrollIntoViewIfNeeded();
    await expect(page.locator("#page-5 [data-finding]")).toHaveCount(1);
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue("Pers");
    await picker.press("Enter");
    await tab(page, "Marks").click();
    await expect(marks(page).filter({ hasText: "Person" })).toHaveCount(1);
  });
}

test("by keyboard Tab goes from the page to its found values' crosses", async ({ page }) => {
  await edgesReview(page);
  await page.getByRole("application", { name: /^Page 1, / }).focus();
  await tabTo(page, page.getByRole("button", { name: `Untick ${account}`, exact: true }).first());
  await expect(rowOf(page, account).getByRole("link")).toHaveAttribute("aria-current", "true");
  await expect(tickOf(page, account)).toBeChecked();
});

test("a screen reader hears each new hand mark, before a run, during it and in its review, the same words twice too; Mark all keeps its own", async ({ page }) => {
  let read = (): Promise<string[]> => Promise.resolve([]);
  const marked = async () => (await read()).filter((text) => text.startsWith("Marked")).map((text) => text.trim());
  const model = await namesRun(page, { 0: [rizvi] }, 1, async () => {
    read = await recordAnnouncements(page);
    await markText(page, 1, follows, "Redacted");
  });
  await markText(page, 1, parkRoad, "Address");
  await model.release();
  await expect(stopButton(page)).toHaveCount(0);
  await drawBox(page, 1, [72, 300, 200, 340], "Redacted");
  await drawBox(page, 1, [72, 400, 200, 440], "Redacted");
  await expect.poll(marked).toEqual(["Marked follows", "Marked 14 Park Road", "Marked a box", "Marked a box"]);
  await markAll(page, "Shams", "Person");
  await expect(tab(page, "Marks")).toHaveText("Marks 7");
  await expect.poll(marked).toEqual(["Marked follows", "Marked 14 Park Road", "Marked a box", "Marked a box", "Marked 3 places as Person."]);
});

/** The line that says how many rows of the review are left. */
const notAccepted = (page: Page): Locator => messageWith(page, "not accepted yet.");
const twoLeft = "2 findings are not accepted yet.";
const oneLeft = "1 finding is not accepted yet.";

async function dismissLine(page: Page): Promise<void> {
  await notAccepted(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(notAccepted(page)).toHaveCount(0);
}

test("each cleaned file made or shown, and each Download, says how many findings are not accepted, ticked or not, and refuses nothing", async ({ page }) => {
  await edgesReview(page);
  await tickOf(page, member).uncheck();
  await expect(notAccepted(page)).toHaveCount(0);

  // Made and shown.
  await showCleaned(page);
  await expect(notAccepted(page)).toHaveText(twoLeft);
  await expect(messageWith(page, "Checked: nothing is marked")).toHaveCount(1);
  await dismissLine(page);
  // The kept file, saved, and then shown again. Turning the eye off says nothing.
  await saveFile(page, () => downloadButton(page).click());
  await expect(notAccepted(page)).toHaveText(twoLeft);
  await dismissLine(page);
  await showOriginal(page);
  await expect(notAccepted(page)).toHaveCount(0);
  await showCleaned(page);
  await expect(notAccepted(page)).toHaveText(twoLeft);
  await showOriginal(page);

  // A mark puts the file out of date, and its line with it.
  await markAll(page, account, "Person");
  await expect(notAccepted(page)).toHaveCount(0);
  await saveFile(page, () => downloadButton(page).click());
  await expect(notAccepted(page)).toHaveText(oneLeft);
  await setMode(page, "Pseudonymise");
  await expect(notAccepted(page)).toHaveCount(0);
  await showCleaned(page);
  await expect(messageWith(page, "Checked: 3 values are replaced by stand-ins")).toHaveCount(1);
  await expect(notAccepted(page)).toHaveText(oneLeft);
  await dismissLine(page);
  await openStandIns(page);
  await expect(notAccepted(page)).toHaveCount(0);
  await show(page, "auto-edges.pdf");
  await expect(notAccepted(page)).toHaveText(oneLeft);
  await showOriginal(page);
  await closeReview(page);
  await expect(notAccepted(page)).toHaveCount(0);
});

test("the line about findings not accepted comes beside the check's warnings, and none with a refused file or an empty review", async ({ page }) => {
  await refuseApply(page, [{ code: "apply-failed" }]);
  await edgesReview(page);
  await eyeButton(page).click();
  await expect(messageWith(page, "The marks could not be applied. Try again.")).toHaveCount(1);
  await expect(notAccepted(page)).toHaveCount(0);
  await showCleaned(page);
  await expect(notAccepted(page)).toHaveText(twoLeft);
  await showOriginal(page);

  await markAll(page, account, "Person");
  await markAll(page, member, "Person");
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await showCleaned(page);
  await expect(messageWith(page, "Checked: no text is left under the")).toHaveCount(1);
  await expect(notAccepted(page)).toHaveCount(0);
});

test("a file with a warning says how many findings are not accepted too", async ({ page }) => {
  await warnApply(page, [{ findings: [{ code: "text-moved", page: 0 }], more: 0 }]);
  await edgesReview(page);
  await showCleaned(page);
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(messageWith(page, "Checked:")).toHaveCount(0);
  await expect(notAccepted(page)).toHaveText(twoLeft);
});

test("findings that come after a file was made bring no line until the next Download", async ({ page }) => {
  await edgesReview(page, async () => {
    await saveFile(page, () => downloadButton(page).click());
    await expect(messageWith(page, "Checked: nothing is marked")).toHaveCount(1);
  });
  await expect(notAccepted(page)).toHaveCount(0);
  // The same file is valid again once the mode is back.
  await setMode(page, "Pseudonymise");
  await setMode(page, "Redact");
  await expect(downloadButton(page)).toBeEnabled();
  await expect(notAccepted(page)).toHaveCount(0);
  await saveFile(page, () => downloadButton(page).click());
  await expect(notAccepted(page)).toHaveText(twoLeft);

  // Left standing as the review is closed, it goes for good.
  await closeReview(page);
  await expect(notAccepted(page)).toHaveCount(0);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);
  await expect(notAccepted(page)).toHaveCount(0);
});
