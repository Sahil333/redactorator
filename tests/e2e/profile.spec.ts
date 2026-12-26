import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import { approvalLands, approve, approveButton, firstProject, janeRoe, markText, oneWordPdf, openApp, openPdf, openSettings, pastAuto, projectFile, saved, show } from "./app";
import { chooseProfile, openProfileChooser, profileChooser, profileEntry } from "./auto";
import { holdApprovalSearch } from "./fakes";

async function storedProfile(page: Page): Promise<unknown> {
  await saved(page);
  const project = await projectFile(page, firstProject);
  return typeof project === "object" && project !== null ? Reflect.get(project, "profile") : undefined;
}

const choices = ["United States", "United Kingdom", "India", "Canada", "Australia", "Finance", "Legal", "Medical"];
const shipped = ["India", "Finance", "Legal"];

/** Expects exactly `ticked` of the patterns to be ticked in `within`, the card or the settings. */
async function expectPatterns(within: Locator, ticked: readonly string[]): Promise<void> {
  for (const name of choices) await expect(within.getByRole("checkbox", { name, exact: true })).toBeChecked({ checked: ticked.includes(name) });
}

test("a new project has no choice of its own: India, Finance and Legal, which we ship, are ticked in the settings and the card, with what each pattern adds on hover", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  expect(await storedProfile(page)).toBeUndefined();
  await expect(profileEntry(page)).toHaveAccessibleDescription("India, Finance, Legal · Model off");

  const settings = await openSettings(page, "Auto");
  await expect(settings.getByRole("group", { name: "Countries" }).getByRole("checkbox")).toHaveCount(5);
  await expect(settings.getByRole("group", { name: "Industries" }).getByRole("checkbox")).toHaveCount(3);
  await expectPatterns(settings, shipped);
  await expect(settings.getByTitle("Adds: BIC, LEI, ISIN, CUSIP, Crypto wallet address")).toHaveText("Finance");
  await expect(settings.getByTitle(/^Adds: Aadhaar, .*, ABHA number$/)).toHaveText("India");
  await expect(settings).toContainText("Always: Payment card, IBAN, Email, Phone, Date of birth");
  await expect(settings).toContainText("For all your projects. A project can have its own.");
  await page.keyboard.press("Escape");
  await expectPatterns(await openProfileChooser(page), shipped);
});

test("the card takes focus and gives it back, and Escape drops what was changed in it", async ({ page }) => {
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

test("the card works from the keyboard: Space ticks, Save for this project stores the choice and gives focus back to its button", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await profileEntry(page).focus();
  await page.keyboard.press("Enter");
  const chooser = profileChooser(page);
  await expect(chooser.getByRole("checkbox", { name: "United States" })).toBeFocused();
  await page.keyboard.press("Space");
  await chooser.getByRole("button", { name: "Save for this project" }).focus();
  await page.keyboard.press("Enter");

  await expect(chooser).toHaveCount(0);
  await expect(profileEntry(page)).toBeFocused();
  expect(await storedProfile(page)).toEqual({ countries: ["us", "in"], industries: ["finance", "legal"] });
});

test("the button reads Auto settings, and says on hover the patterns chosen, in the card's order, and the model's kinds", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await expect(profileEntry(page)).toHaveAccessibleDescription("No country or industry · Model off");
  await expect(profileEntry(page)).toHaveText("Auto settings");
  await chooseProfile(page, ["Medical", "India"]);
  await expect(profileEntry(page)).toHaveAccessibleDescription("India, Medical · Model off");
  await chooseProfile(page, ["Legal", "United Kingdom", "Australia", "United States", "Finance"]);
  await expect(profileEntry(page)).toHaveAccessibleDescription("United States, United Kingdom, Australia, Finance, Legal · Model off");
});

test("a choice changed in the settings counts at once for a project with none of its own, and no longer once the project has one", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("checkbox", { name: "Canada" }).check();
  await settings.getByRole("checkbox", { name: "India" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(profileEntry(page)).toHaveAccessibleDescription("Canada, Finance, Legal · Model off");
  expect(await storedProfile(page)).toBeUndefined();

  await chooseProfile(page, ["United States"]);
  await openSettings(page, "Auto");
  await expectPatterns(settings, ["Canada", "Finance", "Legal"]);
  await settings.getByRole("checkbox", { name: "Medical" }).check();
  await page.keyboard.press("Escape");
  await expect(profileEntry(page)).toHaveAccessibleDescription("United States · Model off");
  // A new project follows the settings again, also after a reload.
  await page.getByRole("link", { name: "Projects" }).click();
  await page.reload();
  await page.getByLabel("New project").setInputFiles(oneWordPdf);
  await expect(profileEntry(page)).toHaveAccessibleDescription("Canada, Finance, Legal, Medical · Model off");
});

test("the card can be saved with nothing selected, and the stored answer survives a reload", async ({ page }) => {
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

test("saving the choices puts no document back in review and makes no undo step", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf, oneWordPdf);
  await show(page, "one-word.pdf");
  await approve(page, undefined);
  // An approved document shows no undo, nor what Auto looks for: it is set from another document.
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveCount(0);
  await show(page, "one-word (2).pdf");
  await pastAuto(page);

  await chooseProfile(page, ["United Kingdom", "Legal"]);

  expect(await storedProfile(page)).toEqual({ countries: ["uk"], industries: ["legal"] });
  await expect(undo).toBeDisabled();
  await show(page, "one-word.pdf");
  await expect(page.getByRole("region", { name: "Phase" }).locator('li[aria-current="step"]').filter({ hasText: "Approved" })).toBeVisible();
});

test("choices saved while an approval is worked out are refused, and the card says why", async ({ page }) => {
  const release = await holdApprovalSearch(page);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await approveButton(page).click();
  await expect(approveButton(page)).toBeDisabled();

  const chooser = await openProfileChooser(page);
  await chooser.getByRole("checkbox", { name: "Canada" }).check();
  await chooser.getByRole("button", { name: "Save for this project" }).click();

  await expect(chooser.getByRole("alert")).toHaveText("A document is being approved. Try again once the approval is done.");
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toHaveCount(0);
  await release();
  await approvalLands(page, undefined);
  expect(await storedProfile(page)).toBeUndefined();
});
