// The Stand-ins tab (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 8, and slice
// S4): CUJs 11 and 19, the second half of CUJ 17, the tab coming and going with the switch, its
// empty line, its search, the controls it dims, and that the marks panel names no stand-in (G8).
import { expect, type Page } from "@playwright/test";
import { errorText } from "../../app/errors";
import {
  approve,
  downloadButton,
  eyeButton,
  firstProject,
  fixturePath,
  frontTab,
  markText,
  marks,
  modeButton,
  notifications,
  openApp,
  openPdf,
  openStandIns,
  projectFolder,
  saved,
  setMode,
  show,
  showCleaned,
  standInRows,
  standInsTab,
  storedText,
  writeStored,
  type PointBox,
  READER,
  asks,
  hideAll,
} from "./app";
import { runButton } from "./auto";
import { test } from "./coverage";

const tabs = (page: Page) => page.getByRole("tablist", { name: "Open tabs" }).getByRole("tab");
const panel = (page: Page) => page.getByRole("tabpanel");
const search = (page: Page) => panel(page).getByRole("searchbox", { name: "Search stand-ins" });
const banner = (page: Page) => page.getByRole("banner");
const emptyLine = "Stand-ins are given when you first view or download a pseudonymised file.";
const unreadable = errorText({ code: "stand-ins-unreadable" }) ?? "";

// pseudonym-two-values.pdf: "Please call Jane Roe 0161 496 0123 before noon today."
const twoValues = fixturePath("fixtures/pseudonym-two-values.pdf");
const janeRoe: PointBox = [133.4, 79.1, 184.7, 95.6];
const phone: PointBox = [188.1, 79.1, 268.1, 95.6];

/** CUJ 17's project: marks in three documents, in Redact, with no stand-in yet. */
async function threeDocuments(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, ...["pseudonym-two-values.pdf", "pseudonym-short-value.pdf", "pseudonym-rise.pdf"].map((file) => fixturePath(`fixtures/${file}`)));
  await show(page, "pseudonym-rise.pdf");
  await markText(page, 1, [128.7, 76.1, 244.1, 92.6], "Person");
  await show(page, "pseudonym-short-value.pdf");
  await markText(page, 1, [127.7, 83, 142.7, 92], "Person");
  await show(page, "pseudonym-two-values.pdf");
  await markText(page, 1, phone, "Phone");
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
}

test("CUJ 17: the Stand-ins tab appears empty, with its line, when the switch is set; once the eye gives stand-ins it lists them", async ({ page }) => {
  await threeDocuments(page);
  await expect(standInsTab(page)).toHaveCount(0);

  await setMode(page, "Pseudonymise");
  await expect(tabs(page).first()).toHaveAccessibleName("Stand-ins");
  await expect(frontTab(page)).toHaveText("pseudonym-two-values.pdf");
  await openStandIns(page);
  await expect(panel(page)).toHaveText(emptyLine);

  await show(page, "pseudonym-two-values.pdf");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([
    ["PERSON_1", "Augustina Pemberton", "Person", "1 place in 1 document"],
    ["PERSON_2", "Al", "Person", "1 place in 1 document"],
    ["PERSON_3", "Jane Roe", "Person", "1 place in 1 document"],
    ["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"],
  ]);
});

test("CUJ 11: a stand-in typed in the search box shows its row, with its spellings, type and places, and nothing in the project changes", async ({ page }) => {
  const [first, second] = [fixturePath("fixtures/pseudonym-overlap-h-1.pdf"), fixturePath("fixtures/pseudonym-overlap-h-2.pdf")];
  await openApp(page);
  await openPdf(page, first, second, twoValues);
  await show(page, "pseudonym-overlap-h-1.pdf");
  await markText(page, 1, [136, 79.1, 268.1, 95.6], "Person");
  await approve(page, asks("pseudonym-overlap-h-2.pdf"));
  await show(page, "pseudonym-overlap-h-2.pdf");
  await hideAll(page);
  await show(page, "pseudonym-two-values.pdf");
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, phone, "Phone");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await saved(page);
  const folder = await projectFolder(page, firstProject);
  const stored = async () => [await storedText(page, `${folder}/.localguard/${READER}/project.json`), await storedText(page, `${folder}/.localguard/stand-ins.json`)];
  const before = await stored();

  await openStandIns(page);
  await expect(panel(page).getByRole("table").locator("tbody tr:not([data-group])")).toHaveCount(3);
  await search(page).fill("PERSON_1");
  expect(await standInRows(page)).toEqual([["PERSON_1", "Ottilie Fairbanks-Rhodes", "Person", "2 places in 2 documents"]]);
  await search(page).fill("person_2");
  expect(await standInRows(page)).toEqual([["PERSON_2", "Jane Roe", "Person", "1 place in 1 document"]]);

  await saved(page);
  expect(await stored()).toEqual(before);
});

test("the search box filters by spelling too, ignoring case, and says when nothing matches", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, phone, "Phone");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);

  await search(page).fill("jane");
  expect(await standInRows(page)).toEqual([["PERSON_1", "Jane Roe", "Person", "1 place in 1 document"]]);
  await search(page).fill("496");
  expect(await standInRows(page)).toEqual([["PHONE_1", "0161 496 0123", "Phone", "1 place in 1 document"]]);
  await search(page).fill("Roe Jane");
  await expect(panel(page).getByRole("table")).toHaveCount(0);
  await expect(panel(page)).toContainText("No stand-in or spelling matches this search.");
  await search(page).fill("");
  expect(await standInRows(page)).toHaveLength(2);
});

test("the Stand-ins tab is pinned first with no close button, goes with the switch to Redact, and is not remembered", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await setMode(page, "Pseudonymise");
  await expect(tabs(page)).toHaveText(["Stand-ins", "pseudonym-two-values.pdf"]);
  await expect(page.getByRole("button", { name: "Close Stand-ins" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Close pseudonym-two-values.pdf" })).toBeVisible();

  // From the keyboard: Left moves from the document's tab to the Stand-ins tab, and brings it to the front.
  await frontTab(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(standInsTab(page)).toBeFocused();
  await expect(standInsTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(panel(page)).toHaveText(emptyLine);

  // Set to Redact from the Stand-ins tab, the tab goes and the document that was in front shows.
  await setMode(page, "Redact");
  await expect(tabs(page)).toHaveText(["pseudonym-two-values.pdf"]);
  await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  // With no document open, Redact leaves the project's empty view.
  await setMode(page, "Pseudonymise");
  await expect(frontTab(page)).toHaveText("pseudonym-two-values.pdf");
  await page.getByRole("button", { name: "Close pseudonym-two-values.pdf" }).click();
  await openStandIns(page);
  await setMode(page, "Redact");
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.getByText("Open a document from the list, or drop PDFs or images here to add them.")).toBeVisible();

  // A reload opens the project in Redact, with its document tabs only.
  await setMode(page, "Pseudonymise");
  await openStandIns(page);
  await page.reload();
  await expect(modeButton(page, "Redact")).toBeChecked();
  await expect(tabs(page)).toHaveCount(0);
});

test("with the Stand-ins tab in front, the tools, Auto, the eye, undo, Download and Approve are dimmed and the switch works", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await openStandIns(page);

  for (const control of [
    runButton(page),
    banner(page).getByRole("button", { name: "Select text" }),
    banner(page).getByRole("button", { name: "Draw box" }),
    banner(page).getByRole("button", { name: "Undo" }),
    eyeButton(page),
    downloadButton(page),
    banner(page).getByRole("button", { name: "Approve" }),
  ])
    await expect(control).toBeDisabled();
  await expect(banner(page).getByRole("button", { name: "Add documents" })).toBeEnabled();
  await expect(modeButton(page, "Redact")).toBeEnabled();
  // The undo keys are held too.
  await panel(page).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(standInsTab(page)).toHaveAttribute("aria-selected", "true");

  await show(page, "pseudonym-two-values.pdf");
  await expect(marks(page)).toHaveCount(1);
  await expect(eyeButton(page)).toBeEnabled();
  await expect(banner(page).getByRole("button", { name: "Undo" })).toBeEnabled();
});

test("G8: the marks panel names no stand-in, in this document or the whole project, while the pseudonymised pages show", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, phone, "Phone");
  // Approved, so the whole project lists the values too.
  await approve(page, undefined);
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await expect(page.getByRole("button", { name: "PERSON_1" })).toBeVisible();

  const marksPanel = page.getByRole("complementary", { name: "Marks" });
  await expect(marksPanel).toContainText("Jane Roe");
  await expect(marksPanel).not.toContainText(/PERSON_|PHONE_/);
  await marksPanel.getByRole("button", { name: "Whole project" }).click();
  await expect(marksPanel).toContainText("Jane Roe");
  await expect(marksPanel).not.toContainText(/PERSON_|PHONE_/);
});

test("P15: a value of marks that partly overlap is listed as the last file found it, and is missing after the project opens again until a file is made", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-overlap-c.pdf"));
  await markText(page, 1, [118, 79.1, 208.7, 95.6], "Person");
  await markText(page, 1, [168, 79.1, 249.4, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([["PERSON_1", "Rosalind Achebe-Nwosu", "Person", "1 place in 1 document"]]);

  await saved(page);
  await page.reload();
  await setMode(page, "Pseudonymise");
  await openStandIns(page);
  await expect(panel(page)).toHaveText(emptyLine);

  await show(page, "pseudonym-overlap-c.pdf");
  await showCleaned(page);
  await openStandIns(page);
  expect(await standInRows(page)).toEqual([["PERSON_1", "Rosalind Achebe-Nwosu", "Person", "1 place in 1 document"]]);
});

test("CUJ 19: with a damaged stand-ins file the project opens and Redact works; a notice says so, Pseudonymise is refused, and the file is not changed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  const file = `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`;
  const damaged = '{"format":"redactorator-stand-ins","version":1,"given":[{"standIn":"person 1"}]';
  await writeStored(page, file, damaged);

  await page.reload();
  await expect(page.getByRole("alert")).toHaveText(unreadable);
  await showCleaned(page);
  await expect(page.getByRole("button", { name: "Show original pages" })).toBeVisible();
  await eyeButton(page).click();

  await setMode(page, "Pseudonymise");
  await openStandIns(page);
  // Once in the tab, and once in the notice over it.
  await expect(panel(page).getByText(unreadable, { exact: true })).toHaveCount(2);
  // The engine takes no pseudonymised file, so the eye and Download are off; the notice says why.
  await show(page, "pseudonym-two-values.pdf");
  await expect(eyeButton(page)).toBeDisabled();
  await expect(downloadButton(page)).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveText(unreadable);
  expect(await storedText(page, file)).toBe(damaged);
});

test("with a damaged stand-ins file, setting the switch to Pseudonymise while the cleaned pages show turns the eye off, and the notice says why", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, janeRoe, "Person");
  await saved(page);
  const file = `${await projectFolder(page, firstProject)}/.localguard/stand-ins.json`;
  await writeStored(page, file, "not a table");
  await page.reload();
  const alerts = page.getByRole("alert");
  await expect(alerts).toHaveText(unreadable);

  for (const dismissed of [false, true]) {
    await setMode(page, "Redact");
    await showCleaned(page);
    // Put away, the notice raised as the project opened can only come back with the refusal.
    if (dismissed) await notifications(page).getByRole("listitem").filter({ has: alerts }).getByRole("button", { name: "Dismiss" }).click();
    await expect(alerts).toHaveCount(dismissed ? 0 : 1);

    await setMode(page, "Pseudonymise");

    await expect(eyeButton(page)).toHaveAccessibleName("Show pseudonymised pages");
    await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
    await expect(eyeButton(page)).toBeDisabled();
    await expect(page.getByText("Showing the original pages.", { exact: true })).toBeAttached();
    await expect(alerts).toHaveText([unreadable]);
  }
});
