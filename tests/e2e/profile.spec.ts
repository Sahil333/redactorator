import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { approvalLands, approve, approveButton, firstProject, janeRoe, markText, oneWordPdf, openApp, openPdf, openSettings, projectFile, saved, show } from "./app";
import { chooseProfile, openProfileChooser, profileChooser, profileEntry } from "./auto";
import { holdApprovalSearch } from "./fakes";

async function storedProfile(page: Page): Promise<unknown> {
  await saved(page);
  const project = await projectFile(page, firstProject);
  return typeof project === "object" && project !== null ? Reflect.get(project, "profile") : undefined;
}

const choices = ["United States", "United Kingdom", "India", "Canada", "Australia", "Finance", "Legal", "Medical"];

test("a new project has no profile; the settings' Patterns section starts with nothing selected and lists what each choice adds", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  expect(await storedProfile(page)).toBeUndefined();
  await expect(profileEntry(page)).toHaveText("Universal only");

  const chooser = await openSettings(page, "Auto");

  await expect(chooser.getByRole("group", { name: "Countries" }).getByRole("checkbox")).toHaveCount(5);
  await expect(chooser.getByRole("group", { name: "Industries" }).getByRole("checkbox")).toHaveCount(3);
  for (const name of choices) {
    const box = chooser.getByRole("checkbox", { name, exact: true });
    await expect(box).not.toBeChecked();
    await expect(box).toHaveAccessibleDescription(/^Adds: \S/);
  }
  await expect(chooser.getByRole("checkbox", { name: "Finance" })).toHaveAccessibleDescription("Adds: BIC, LEI, ISIN, CUSIP, Crypto wallet address");
  await expect(chooser.getByRole("checkbox", { name: "Medical" })).toHaveAccessibleDescription(
    "Adds: Provider tax ID (US), Health insurance member ID, Insurance claim number, Prescription number",
  );
  // India's pack is the longest; every one of its identifiers is named, none hidden behind a control.
  await expect(chooser.getByRole("checkbox", { name: "India" })).toHaveAccessibleDescription(/Aadhaar, .*, ABHA number$/);
  await expect(chooser.getByText("Adds: Aadhaar,")).toBeVisible();
  await expect(chooser).toContainText("Every run looks for Payment card, IBAN, Email, Phone and Date of birth, whatever you choose.");
});

test("the patterns popover takes focus and gives it back, and Escape leaves the profile as it was", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await saved(page);
  await profileEntry(page).focus();
  await page.keyboard.press("Enter");

  const chooser = profileChooser(page);
  await expect(chooser.getByRole("checkbox", { name: "United States" })).toBeFocused();
  await expect(chooser).toContainText("Always: Payment card, IBAN, Email, Phone, Date of birth");
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");

  await expect(chooser).toHaveCount(0);
  await expect(profileEntry(page)).toBeFocused();
  expect(await storedProfile(page)).toBeUndefined();
});

test("the patterns popover works from the keyboard: Space ticks, Save stores the choice and gives focus back to the chip", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await profileEntry(page).focus();
  await page.keyboard.press("Enter");
  const chooser = profileChooser(page);
  await expect(chooser.getByRole("checkbox", { name: "United States" })).toBeFocused();
  await page.keyboard.press("Space");
  await chooser.getByRole("button", { name: "Save" }).focus();
  await page.keyboard.press("Enter");

  await expect(chooser).toHaveCount(0);
  await expect(profileEntry(page)).toBeFocused();
  expect(await storedProfile(page)).toEqual({ countries: ["us"], industries: [] });
});

test("the chip names up to two choices in the chooser's order, then a count", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await expect(profileEntry(page)).toHaveText("Universal only");
  await expect(profileEntry(page)).toHaveAccessibleName("Patterns: Universal only");

  await chooseProfile(page, []);
  await expect(profileEntry(page)).toHaveText("Universal only");
  await chooseProfile(page, ["Medical", "India"]);
  await expect(profileEntry(page)).toHaveText("India, Medical");
  await chooseProfile(page, ["Legal", "United Kingdom", "Australia", "United States", "Finance"]);
  await expect(profileEntry(page)).toHaveText("US, UK +3");
  await expect(profileEntry(page)).toHaveAccessibleName("Patterns: US, UK +3");
});

test("a choice ticked in the settings' Patterns section is stored at once and named by the chip", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("checkbox", { name: "Canada" }).check();
  await settings.getByRole("checkbox", { name: "Legal" }).check();

  expect(await storedProfile(page)).toEqual({ countries: ["ca"], industries: ["legal"] });
  await page.keyboard.press("Escape");
  await expect(profileEntry(page)).toHaveText("Canada, Legal");
  const chooser = await openProfileChooser(page);
  await expect(chooser.getByRole("checkbox", { name: "Canada" })).toBeChecked();
  await expect(chooser.getByRole("checkbox", { name: "Legal" })).toBeChecked();
});

test("the chooser can be saved with nothing selected, and the stored answer survives a reload", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);

  await chooseProfile(page, []);

  await expect(profileEntry(page)).toBeFocused();
  expect(await storedProfile(page)).toEqual({ countries: [], industries: [] });

  await chooseProfile(page, ["India", "United States", "Finance"]);
  expect(await storedProfile(page)).toEqual({ countries: ["us", "in"], industries: ["finance"] });

  await page.reload();
  const chooser = await openProfileChooser(page);
  for (const name of choices) {
    const box = chooser.getByRole("checkbox", { name, exact: true });
    if (["India", "United States", "Finance"].includes(name)) await expect(box).toBeChecked();
    else await expect(box).not.toBeChecked();
  }
});

test("setting the profile puts no document back in review and makes no undo step", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, oneWordPdf);
  await show(page, "one-word.pdf");
  await approve(page, undefined);
  // An approved document shows no undo, nor Auto and its patterns: they are set from another document.
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveCount(0);
  await show(page, "one-word (2).pdf");

  await chooseProfile(page, ["United Kingdom", "Legal"]);

  expect(await storedProfile(page)).toEqual({ countries: ["uk"], industries: ["legal"] });
  await expect(undo).toBeDisabled();
  await show(page, "one-word.pdf");
  await expect(page.getByRole("region", { name: "Phase" }).locator('li[aria-current="step"]').filter({ hasText: "Approved" })).toBeVisible();
});

test("a profile set while an approval is worked out is refused, and the popover says why", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await approveButton(page).click();
  await expect(approveButton(page)).toBeDisabled();

  const chooser = await openProfileChooser(page);
  await chooser.getByRole("checkbox", { name: "Canada" }).check();
  await chooser.getByRole("button", { name: "Save" }).click();

  await expect(chooser.getByRole("alert")).toHaveText("A document is being approved. Try again once the approval is done.");
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toHaveCount(0);
  await release();
  await approvalLands(page, undefined);
  expect(await storedProfile(page)).toBeUndefined();
});
