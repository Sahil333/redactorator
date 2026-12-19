// The marks panel, the findings panel and the Stand-ins tab list their rows under a heading per
// type, in the types' order; each group folds and opens; a retyped row moves to its new type's group
// and focus goes with it (owner's feedback of 2026-12-19, item 1; docs/designs/panels-and-page.md,
// section 1).
import { expect, type Locator, type Page } from "@playwright/test";
import { dear, fixturePath, janeRoe, markText, oneWordPdf, openApp, openPdf, openStandIns, pickType, setMode, showCleaned, standInRows, toScreen, type PointBox } from "./app";
import { checked, chooseProfile, findingRows, findingsPanel, preparedHits, runButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection } from "./fakes";

const marksPanel = (page: Page) => page.getByRole("complementary", { name: "Marks" });
/** The buttons that fold or open each type's group, which name the type and count its rows. */
const groupButtons = (panel: Locator) => panel.getByRole("button", { name: /^.+ · \d+$/ });

test("the marks panel lists its rows under a heading per type, in the types' order; a group folds and opens", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");

  // Redacted comes before Person among the types, whichever was marked first.
  await expect(groupButtons(marksPanel(page))).toHaveText(["Redacted · 1", "Person · 1"]);
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/, /^Jane Roe/]);

  const person = marksPanel(page).getByRole("button", { name: "Person · 1" });
  await person.click();
  await expect(person).toHaveAttribute("aria-expanded", "false");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);
  await person.press("Enter");
  await expect(person).toHaveAttribute("aria-expanded", "true");
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/, /^Jane Roe/]);
});

test("a mark retyped in the marks panel moves to its new type's group, opened if folded, with focus on its type", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");
  await marksPanel(page).getByRole("button", { name: "Person · 1" }).click();

  await marksPanel(page).getByRole("button", { name: "Change type of Dear on page 1" }).click();
  await pickType(page, "Person");

  await expect(groupButtons(marksPanel(page))).toHaveText(["Person · 2"]);
  await expect(marksPanel(page).getByRole("button", { name: "Person · 2" })).toHaveAttribute("aria-expanded", "true");
  await expect(marksPanel(page).getByRole("button", { name: "Change type of Dear on page 1" })).toBeFocused();
});

test("a folded group opens again when a click on the page goes to one of its marks, and the row comes into view", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await markText(page, 1, dear, "Redacted");
  const person = marksPanel(page).getByRole("button", { name: "Person · 1" });
  await person.click();
  await expect(marksPanel(page).getByRole("listitem")).toHaveText([/^Dear/]);

  const [x0, y0, x1, y1] = janeRoe;
  await page.mouse.click(...(await toScreen(page, 1, (x0 + x1) / 2, (y0 + y1) / 2)));
  await expect(person).toHaveAttribute("aria-expanded", "true");
  await expect(marksPanel(page).getByRole("listitem").filter({ hasText: "Jane Roe" })).toBeInViewport();
});

// auto-edges.pdf (tests/oracle/README.md): "7788 2211" three times, "4471-2290-5531" once.
const edgesPdf = fixturePath("fixtures/auto-edges.pdf");
const account = "7788 2211";
const member = "4471-2290-5531";

test("the findings panel lists its rows under a heading per type; a row retyped moves to its new group, with focus on its type", async ({ page }) => {
  await fakeDetection(page, preparedHits, [
    [account, "us-bank-account", checked],
    [member, "phone", checked],
  ]);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);

  // Phone is a general type, which comes before the identifiers.
  await expect(groupButtons(findingsPanel(page))).toHaveText(["Phone · 1", "Bank account number (US) · 1"]);
  await expect(findingRows(page)).toHaveText([new RegExp(`^${member}`), new RegExp(`^${account}`)]);

  const phone = findingsPanel(page).getByRole("button", { name: "Phone · 1" });
  await phone.click();
  await expect(findingRows(page)).toHaveText([new RegExp(`^${account}`)]);
  await phone.click();

  const memberRow = findingRows(page).filter({ hasText: member });
  await memberRow.getByRole("button", { name: `Change the type of ${member}` }).click();
  await page.getByRole("combobox", { name: `Type for ${member}` }).fill("Bank account number (US)");
  await page.keyboard.press("Enter");

  await expect(groupButtons(findingsPanel(page))).toHaveText(["Bank account number (US) · 2"]);
  await expect(findingRows(page).filter({ hasText: member }).getByRole("button", { name: `Change the type of ${member}` })).toBeFocused();
});

test("within a type's group the findings keep the review's order, strongest evidence first", async ({ page }) => {
  await fakeDetection(page, preparedHits, [
    [member, "us-bank-account", { kind: "format", level: "format" }],
    [account, "us-bank-account", checked],
  ]);
  await openApp(page);
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(2);

  await expect(groupButtons(findingsPanel(page))).toHaveText(["Bank account number (US) · 2"]);
  await expect(findingRows(page)).toHaveText([new RegExp(`^${account}`), new RegExp(`^${member}`)]);
});

// pseudonym-two-values.pdf: "Please call Jane Roe 0161 496 0123 before noon today."
const twoValues = fixturePath("fixtures/pseudonym-two-values.pdf");
const twoValuesJane: PointBox = [133.4, 79.1, 184.7, 95.6];
const twoValuesPhone: PointBox = [188.1, 79.1, 268.1, 95.6];

test("the Stand-ins tab lists its stand-ins under a header row per type, in the types' order, each folding", async ({ page }) => {
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoValuesPhone, "Phone");
  await markText(page, 1, twoValuesJane, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);

  const table = page.getByRole("tabpanel").getByRole("table");
  await expect(groupButtons(table)).toHaveText(["Person · 1", "Phone · 1"]);
  expect((await standInRows(page)).map(([standIn]) => standIn)).toEqual(["PERSON_1", "PHONE_1"]);

  await table.getByRole("button", { name: "Person · 1" }).click();
  await expect(table.getByRole("button", { name: "Person · 1" })).toHaveAttribute("aria-expanded", "false");
  expect((await standInRows(page)).map(([standIn]) => standIn)).toEqual(["PHONE_1"]);
});

test("the Stand-ins tab's search field keeps its height when an opened group makes the rows longer than the tab", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await openApp(page);
  await openPdf(page, twoValues);
  await markText(page, 1, twoValuesPhone, "Phone");
  await markText(page, 1, twoValuesJane, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await openStandIns(page);
  const table = page.getByRole("tabpanel").getByRole("table");
  const search = page.getByRole("searchbox", { name: "Search stand-ins" });
  await table.getByRole("button", { name: "Person · 1" }).click();
  await table.getByRole("button", { name: "Phone · 1" }).click();
  const folded = await search.boundingBox();

  await table.getByRole("button", { name: "Person · 1" }).click();
  await table.getByRole("button", { name: "Phone · 1" }).click();
  expect((await search.boundingBox())?.height).toBe(folded?.height);
  expect(folded?.height).toBe(32);
});
