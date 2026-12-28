// The cleaned pages (docs/designs/auto-mode-polish.md, piece 6): what can and can't be done while
// the eye is on, and the approved file's Download from either view, as a preview is never
// downloaded (owner, 25 December 2026); in Pseudonymise,
// CUJ 2, the names and file names, and the line after the check (docs/designs/pseudonyms-and-restore.md,
// slice S4). Every saved file is judged by the outside checker.
import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { errorText, warningText } from "../../app/errors";
import { checkRules } from "../../engine/model/check";
import { isPageIndex } from "../../engine/model/geometry";
import {
  aJaneRoe,
  approveButton,
  approvalLands,
  approve,
  asks,
  bStatement,
  proposalGate,
  dear,
  downloadButton,
  drawBox,
  eyeButton,
  fixturePath,
  inExplorer,
  janeRoe,
  letterA,
  letterB,
  marks,
  markText,
  modeButton,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  openSettings,
  saveFile,
  setMode,
  show,
  showCleaned,
  showOriginal,
  standInForSaveDialog,
  type PointBox,
  approveAndDownload,
  approvalDialog,
  downloadVersionFile,
  newVersion,
  pickDownload,
  removeMark,
  valuesPanel,
  review,
} from "./app";
import { chooseProfile, findingRows, runButton } from "./auto";
import { test } from "./coverage";
import { delayApplied, failWrites, holdApprovalSearch } from "./fakes";
import { makeMark, vectors } from "./leakVectors";
import { judge, regionOf } from "./oracle";

const tallLetterBoxes = fixturePath("fixtures/tall-letter-boxes.pdf");
// tall-letter-boxes.pdf: "Jane" on the second line, whose font's letter boxes reach the line above (tests/oracle/README.md).
const tallJane: PointBox = [101.3, 106, 127.4, 110];
// letter-a.pdf: "Roe" starting its second line; approving hides its other place in this document too.
const aRoe: PointBox = [72, 119.1, 94.0, 135.6];

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const marksPanel = (page: Page) => valuesPanel(page);
const banner = (page: Page) => page.getByRole("banner");
const making = (page: Page, file = "cleaned") => notifications(page).getByRole("listitem").filter({ hasText: `Making and checking the ${file} file…` });
const firstPage = 0;
if (!isPageIndex(firstPage)) throw new Error("Not a page");

test("an approval from the original pages keeps the checked file that Download saves and the cleaned pages then show", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");

  const fromOriginal = await approveAndDownload(page);

  expect(fromOriginal).toMatch(/one-word-v1-redacted\.pdf$/);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(inExplorer(page, "one-word.pdf")).not.toContainText(/download/i);
  await judge(oneWordPdf, fromOriginal, [{ check: "absent", values: ["Jane Roe"] }, { check: "covered", word: "Jane Roe" }, { check: "metadata" }]);

  // The eye shows that same kept file, and Download from there gives it again.
  await showCleaned(page);
  const fromCleaned = await approveAndDownload(page);
  expect(await readFile(fromCleaned)).toEqual(await readFile(fromOriginal));
});

test("a file the check warns of approves with the warning in its dialog and no other click, and downloads", async ({ page }) => {
  // With the rule switched back to refusing, the leak suite judges this file's refusal (refused-letters-declared-taller).
  test.skip(checkRules["extra-text-removed"] === "refuse", "the rule refuses");
  await openApp(page);
  await openPdf(page, tallLetterBoxes);
  await markText(page, 1, tallJane, "Person");

  await approveButton(page).click();
  const warning = warningText({ code: "extra-text-removed", page: firstPage }, "redact");
  await expect(approvalDialog(page).getByRole("status")).toHaveText(warning);
  await approvalLands(page, undefined);
  const output = await downloadVersionFile(page);

  expect((await readFile(output)).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("an approval right after a mark changes is made from the marks as they are then, never from the file made before", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await showOriginal(page);

  await markText(page, 1, dear, "Redacted");
  const afterAMark = await approveAndDownload(page);
  await judge(oneWordPdf, afterAMark, [{ check: "absent", values: ["Jane Roe", "Dear"] }]);

  await newVersion(page);
  await removeMark(page, "Remove Dear on page 1");
  const afterARemoval = await approveAndDownload(page);
  expect(afterARemoval).toMatch(/one-word-v2-redacted\.pdf$/);
  await judge(oneWordPdf, afterARemoval, [{ check: "absent", values: ["Jane Roe"] }, { check: "kept", values: ["Dear"] }]);
});

test("in Pseudonymise, the line when Chrome no longer opens its save dialog names the pseudonymised file", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await setMode(page, "Pseudonymise");
  await approve(page, undefined);
  await standInForSaveDialog(page, "no-gesture");

  await pickDownload(page, "pseudonymised");
  await expect(notifications(page)).toContainText("The pseudonymised file is checked. Press Download again to save it.");
  await expect(notifications(page)).not.toContainText("cleaned file");
  expect(await page.evaluate(() => Reflect.get(window, "savedFile"))).toBeUndefined();
});

test("when Chrome no longer opens its save dialog after a long check, nothing is saved and a second press saves the checked file", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await approve(page, undefined);
  await standInForSaveDialog(page, "no-gesture");

  await pickDownload(page, "redacted");

  await expect(notifications(page)).toContainText("The cleaned file is checked. Press Download again to save it.");
  expect(await page.evaluate(() => Reflect.get(window, "savedFile"))).toBeUndefined();

  await pickDownload(page, "redacted");
  await page.waitForFunction(() => Reflect.get(window, "savedFile") instanceof File);
  await expect(making(page)).toHaveCount(0);
});

test("while the cleaned pages show the marks can't change: the Marks panel's controls, Undo, Redo and their keys are off; its links and the zoom still work", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, dear, "Redacted");
  await markText(page, 1, janeRoe, "Person");
  await banner(page).getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(1);
  await showCleaned(page);

  await expect(marksPanel(page)).toContainText("Values can be changed on the original pages.");
  await expect(marksPanel(page).getByRole("button", { name: "More for Dear" })).toBeDisabled();
  await expect(banner(page).getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(banner(page).getByRole("button", { name: "Redo" })).toBeDisabled();
  await marksPanel(page).getByRole("link", { name: "Dear" }).focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(marks(page)).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");

  await marksPanel(page).getByRole("link", { name: "Dear" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByRole("button", { name: "Fit to width" })).toHaveAttribute("aria-pressed", "false");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(making(page)).toHaveCount(0);

  await showOriginal(page);
  await expect(marksPanel(page).getByRole("button", { name: "More for Dear" })).toBeEnabled();
  await expect(marksPanel(page)).not.toContainText("Values can be changed on the original pages.");
  await banner(page).getByRole("button", { name: "Redo" }).click();
  await expect(marks(page)).toHaveCount(2);
});

test("while the cleaned pages show, the answers at the gate and a link id are off too", async ({ page }) => {
  await openApp(page, "/?label");
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aJaneRoe, "Person");
  await approve(page, asks());
  await show(page, "letter-b.pdf");
  await markText(page, 1, bStatement, "Redacted");
  await showCleaned(page);

  const answers = [
    proposalGate(page).getByRole("button", { name: "Hide Jane Roe" }),
    proposalGate(page).getByRole("button", { name: "Keep Jane Roe visible" }),
    proposalGate(page).getByRole("button", { name: /^Hide all/ }),
  ];
  for (const answer of answers) await expect(answer).toBeDisabled();
  await expect(marksPanel(page).getByRole("textbox", { name: "Link id for Statement on page 1" })).toBeDisabled();

  await showOriginal(page);
  for (const answer of answers) await expect(answer).toBeEnabled();
  await expect(marksPanel(page).getByRole("textbox", { name: "Link id for Statement on page 1" })).toBeEnabled();
});

test("while the cleaned pages show, an open findings review can't be changed: no tick and no type", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).not.toHaveCount(0);
  await showCleaned(page);

  const panel = valuesPanel(page);
  await expect(panel).toContainText("Values can be changed on the original pages.");
  await expect(panel.getByRole("checkbox", { name: "Hide every value" })).toBeDisabled();
  for (const box of await findingRows(page).getByRole("checkbox").all()) await expect(box).toBeDisabled();
  for (const type of await findingRows(page).getByRole("button", { name: /^More for / }).all()) await expect(type).toBeDisabled();
  for (const type of await findingRows(page).getByRole("combobox").all()) await expect(type).toBeDisabled();

  await showOriginal(page);
  await expect(panel.getByRole("checkbox", { name: "Hide every value" })).toBeEnabled();
  await expect(panel).not.toContainText("Values can be changed on the original pages.");
});

test("while the cleaned pages show, Settings opens: Appearance is off and says where to change it, and Patterns can still be changed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);

  const settings = await openSettings(page, "Appearance");
  await expect(settings).toContainText("The appearance can be changed on the original pages.");
  await expect(settings.getByRole("switch", { name: "Print type in the redaction box" })).toBeDisabled();
  await expect(settings.getByRole("radio", { name: "White" })).toBeDisabled();
  await expect(settings.getByRole("radio", { name: "Custom" })).toBeDisabled();
  await expect(settings.getByLabel(/^Colour in use: /)).toBeDisabled();

  await settings.getByRole("tab", { name: "Auto" }).click();
  const legal = settings.getByRole("checkbox", { name: /^Legal/ });
  await legal.check();
  await expect(legal).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(making(page)).toHaveCount(0);

  await showOriginal(page);
  const again = await openSettings(page, "Appearance");
  await expect(again.getByRole("switch", { name: "Print type in the redaction box" })).toBeEnabled();
  await expect(again).not.toContainText("The appearance can be changed on the original pages.");
});

test("Approve stays on in the cleaned view: once approved the pages show version 1's kept file, read-only, and Download gives it", async ({ page }) => {
  await delayApplied(page, 1500);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  // A preview is never downloaded: a file is had by approving.
  await expect(page.getByRole("button", { name: /^Download/ })).toHaveCount(0);
  await expect(approveButton(page)).toBeEnabled();

  await approve(page, undefined);

  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(eyeButton(page)).toHaveAccessibleName("Show original pages");
  await expect(page.getByRole("application", { name: "Page 1, select text" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(marksPanel(page).getByRole("button", { name: "More for Jane Roe" })).toHaveCount(0);
  // An approved document shows no undo, and its Download is the band's.
  await expect(banner(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
  await expect(page.getByText("Showing the original pages.")).toHaveCount(0);
  await expect(making(page)).toHaveCount(0);
  await expect(downloadButton(page)).toHaveAccessibleName("Download");
  const cleaned = await approveAndDownload(page);
  expect(cleaned).toMatch(/one-word-v1-redacted\.pdf$/);
  await judge(oneWordPdf, cleaned, [{ check: "absent", values: ["Jane Roe"] }]);
});

test("an approval from the cleaned view that adds marks to this document has the cleaned pages made again with them", async ({ page }) => {
  // The mark's other place is still being found when the approval starts, so the approval marks it.
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await markText(page, 1, aRoe, "Person");
  await showCleaned(page);
  await expect(marksPanel(page)).not.toContainText("2 places");

  await approveButton(page).click();
  await release();
  // The place the approval adds is in the file it keeps.
  await approvalLands(page, /1 value hidden/);

  await expect(marks(page)).toHaveCount(1);
  await expect(marksPanel(page)).toContainText("2 places");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  const cleaned = await approveAndDownload(page);
  expect(cleaned).toMatch(/letter-a-v1-redacted\.pdf$/);
  await judge(letterA, cleaned, [{ check: "absent", values: ["Roe"] }]);
});

test("opening another document from the cleaned view shows its original pages with its own eye off; coming back shows the cleaned pages; and Projects can be reached", async ({ page }) => {
  await openApp(page);
  await openPdf(page, letterA, letterB);
  await showCleaned(page);

  await review(page, "letter-b.pdf");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("application", { name: "Page 1, select text" })).toBeVisible();
  await show(page, "letter-a.pdf");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");

  await banner(page).getByRole("link", { name: "Projects" }).click();
  await expect(eyeButton(page)).toHaveCount(0);
});

test("the eye turns off at once while the cleaned pages are being made again", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await showCleaned(page);
  await delayApplied(page, 1500);
  await page.reload();
  await showCleaned(page);
  await setMode(page, "Pseudonymise");
  await expect(making(page, "pseudonymised")).toHaveCount(1);

  await showOriginal(page);

  await expect(page.getByRole("application", { name: "Page 1, select text" })).toBeVisible();
  await expect(making(page, "pseudonymised")).toHaveCount(0);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

// pseudonym-two-values.pdf: "Please call Jane Roe 0161 496 0123 before noon today."
const twoValues = fixturePath("fixtures/pseudonym-two-values.pdf");
const twoJaneRoe: PointBox = [133.4, 79.1, 184.7, 95.6];
const twoPhone: PointBox = [188.1, 79.1, 268.1, 95.6];
const underline = (page: Page, standIn: string) => page.locator("#page-1").getByRole("button", { name: standIn, exact: true });

test("a value that ends a line inside a clipping path is shown as its whole stand-in, underlined up to the clip's edge, with no warning", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/pseudonym-clip-line-end.pdf"));
  await markText(page, 1, [230.1, 79.1, 274.7, 95.6], "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await expect(notifications(page)).toContainText("Checked: 1 value is replaced by a stand-in, and the file's metadata is gone.");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const [line, sheet] = [await underline(page, "PERSON_1").boundingBox(), await page.locator("#page-1").boundingBox()];
  if (line === null || sheet === null) throw new Error("Nothing is shown");
  // The clip ends 6 points after the value, at 280.75 of the page's 612 points.
  expect(((line.x + line.width - sheet.x) / sheet.width) * 612).toBeCloseTo(280.75, 0);
});

test("CUJ 2: in Pseudonymise the eye shows the pseudonymised pages, each stand-in underlined with its spellings, type and places on hover and focus; Redact then shows the redacted pages", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await markText(page, 1, twoPhone, "Phone");
  await setMode(page, "Pseudonymise");

  await showCleaned(page);
  await expect(notifications(page)).toContainText("Checked: 2 values are replaced by stand-ins, and the file's metadata is gone.");
  await expect(page.locator("#page-1").getByRole("button")).toHaveCount(2);
  const person = underline(page, "PERSON_1");
  await expect(person).toHaveCSS("border-bottom-style", "dotted");
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  await person.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Jane RoePerson · 1 place in 1 document");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  // From the keyboard: focus shows the details, which a screen reader reads as the underline's description; Escape hides them.
  await underline(page, "PHONE_1").focus();
  await expect(page.getByRole("tooltip")).toHaveText("0161 496 0123Phone · 1 place in 1 document");
  await expect(underline(page, "PHONE_1")).toHaveAccessibleDescription("0161 496 0123 Phone · 1 place in 1 document");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(person).toBeFocused();
  await expect(page.getByRole("tooltip")).toHaveText("Jane RoePerson · 1 place in 1 document");

  // A click, as a tap on a touch screen, shows them too.
  await page.locator("#page-1").click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await person.click();
  await expect(page.getByRole("tooltip")).toHaveText("Jane RoePerson · 1 place in 1 document");

  await setMode(page, "Redact");
  await expect(notifications(page)).toContainText("Checked: no text is left under the 2 marks, and the file's metadata is gone.");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#page-1").getByRole("button")).toHaveCount(0);
});

const toolButtons = (page: Page) => banner(page).getByRole("group", { name: "Tool" }).getByRole("button");
/** The pages last shown, dimmed and out of reach while the file of the mode switched to is made. */
const outdatedPage = (page: Page) => page.locator("[inert] #page-1");

test("while a switch's file is made, the eye stays on and the pages last shown stay, dimmed and out of reach, until the new mode's pages replace them", async ({ page }) => {
  await delayApplied(page, 1500);
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await showCleaned(page);
  await expect(making(page)).toHaveCount(0, { timeout: 10_000 });

  await setMode(page, "Pseudonymise");

  await expect(making(page, "pseudonymised")).toHaveCount(1);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(outdatedPage(page).locator("canvas")).toBeVisible();
  await expect(page.getByRole("application", { name: "Page 1, select text" })).toHaveCount(0);
  await expect(toolButtons(page)).toHaveCount(2);
  for (const tool of await toolButtons(page).all()) await expect(tool).toBeDisabled();
  await expect(making(page, "pseudonymised")).toHaveCount(0, { timeout: 10_000 });
  await expect(outdatedPage(page)).toHaveCount(0);
  await expect(underline(page, "PERSON_1")).toBeVisible();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");

  // A press on the eye while the next file is made shows the original pages at once.
  await setMode(page, "Redact");
  await expect(making(page)).toHaveCount(1);
  await expect(outdatedPage(page)).toHaveCount(1);
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("application", { name: "Page 1, select text" })).toBeVisible();
  await expect(outdatedPage(page)).toHaveCount(0);
  await expect(making(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("when a switch's file cannot be made, the eye turns off and the original pages show, as when the eye is pressed", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await showCleaned(page);
  await failWrites(page);

  await setMode(page, "Pseudonymise");

  await expect(page.getByRole("alert")).toHaveText(errorText({ code: "save-failed" }) ?? "");
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("application", { name: "Page 1, select text" })).toBeVisible();
  await expect(outdatedPage(page)).toHaveCount(0);
});

test("the eye's name follows the mode; no Download shows before approval, and after it the band's Download saves the file picked, whatever the mode", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await expect(eyeButton(page)).toHaveAccessibleName("Show cleaned pages");
  await expect(page.getByRole("button", { name: /^Download/ })).toHaveCount(0);

  await setMode(page, "Pseudonymise");
  await expect(eyeButton(page)).toHaveAccessibleName("Show pseudonymised pages");
  await expect(eyeButton(page)).toHaveAttribute("title", "Show pseudonymised pages");
  await expect(page.getByRole("button", { name: /^Download/ })).toHaveCount(0);

  await showCleaned(page);
  await expect(eyeButton(page)).toHaveAccessibleName("Show original pages");
  await expect(page.getByText("Showing the pseudonymised pages.")).toBeAttached();
  await approve(page, undefined);
  // Approved, Download is the band's, of the version; the pseudonymised file is made the first time it is shown or downloaded.
  await expect(downloadButton(page)).toHaveAccessibleName("Download");
  const approved = await downloadVersionFile(page, "pseudonymised");
  expect(approved).toMatch(/pseudonym-two-values-v1-pseudonymised\.pdf$/);
  await judge(twoValues, approved, [{ check: "absent", values: ["Jane Roe"] }, { check: "stand-in", region: regionOf(twoJaneRoe), standIn: "PERSON_1" }]);

  // The switch shows Pseudonymise, and the redacted file is still had.
  const redacted = await downloadVersionFile(page, "redacted");
  expect(redacted).toMatch(/pseudonym-two-values-v1-redacted\.pdf$/);
  await judge(twoValues, redacted, [{ check: "absent", values: ["Jane Roe"] }, { check: "covered", word: "Jane Roe" }]);
});

test("in Pseudonymise the line after the check counts the values replaced and the boxes", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await markText(page, 1, twoPhone, "Phone");
  await drawBox(page, 1, [72, 200, 200, 260], "Signature");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await expect(notifications(page)).toContainText(
    "Checked: 2 values are replaced by stand-ins, no text is left under the box, and the file's metadata is gone. This document isn't approved yet, so this is a preview.",
  );
  await showOriginal(page);

  // A mark of the type Redacted is a box too.
  await removeMark(page, "Remove Jane Roe on page 1");
  await removeMark(page, "Remove 0161 496 0123 on page 1");
  await markText(page, 1, twoJaneRoe, "Redacted");
  await showCleaned(page);
  await expect(notifications(page)).toContainText("Checked: no text is left under the 2 boxes, and the file's metadata is gone.");
});

test("the switch holds still while a version's file is made and saved", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoJaneRoe, "Person");
  await setMode(page, "Pseudonymise");
  await approve(page, undefined);
  // The pseudonymised file is made at its first download.
  const saved = saveFile(page, async () => {
    await pickDownload(page, "pseudonymised");
    await expect(modeButton(page, "Redact")).toBeDisabled();
  });
  expect(await saved).toMatch(/pseudonym-two-values-v1-pseudonymised\.pdf$/);
  await expect(modeButton(page, "Redact")).toBeEnabled();
});

// ocr-typed-turned.pdf: one page, its name on a line turned 5 degrees.
const typedTurned = vectors.find(({ id }) => id === "ocr-typed-turned-line");

/** Waits for the file of `kind` being made to show, and expects its one page drawn. */
async function drawnOnceMade(page: Page, kind: "cleaned" | "pseudonymised"): Promise<void> {
  await expect(making(page, kind)).toHaveCount(0, { timeout: 15_000 });
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
}

test("a one-page document's cleaned page is drawn when the mode is switched there and back while a file is made, in both modes, and after another tab", async ({ page }) => {
  if (typedTurned === undefined) throw new Error("No leak entry ocr-typed-turned-line");
  await delayApplied(page, 1500);
  await openApp(page);
  await openPdf(page, fixturePath(typedTurned.fixture), oneWordPdf);
  await show(page, "ocr-typed-turned.pdf");
  await makeMark(page, typedTurned);
  await showCleaned(page);
  await drawnOnceMade(page, "cleaned");

  await setMode(page, "Pseudonymise");
  await setMode(page, "Redact");
  await expect(making(page)).toHaveCount(1);
  await drawnOnceMade(page, "cleaned");

  await setMode(page, "Pseudonymise");
  await drawnOnceMade(page, "pseudonymised");
  await setMode(page, "Redact");
  await setMode(page, "Pseudonymise");
  await expect(making(page, "pseudonymised")).toHaveCount(1);
  await drawnOnceMade(page, "pseudonymised");

  await show(page, "one-word.pdf");
  await show(page, "ocr-typed-turned.pdf");
  await drawnOnceMade(page, "pseudonymised");
});
