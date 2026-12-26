// How a label is paired with its value, as the panel names it (docs/designs/auto-mode.md,
// Technical Plan, section 3): a label the rule writes with a straight apostrophe is the label a
// typeset page writes with a curly one (U+2019). packs.spec.ts judges which identifier a value
// gets; it cannot see the label named, and each such label has a shorter one that also matches.
import { expect, type Page } from "@playwright/test";
import { fixturePath, openApp, openPdf, valuesPanel } from "./app";
import { chooseProfile, runButton, saysReason } from "./auto";
import { test } from "./coverage";

async function run(page: Page, pack: "us" | "medical", choice: string): Promise<void> {
  await openApp(page);
  await openPdf(page, fixturePath(`fixtures/packs/${pack}.pdf`));
  await chooseProfile(page, [choice]);
  await runButton(page).click();
  await expect(valuesPanel(page)).toBeVisible();
}

test("a label written with a curly apostrophe on the page is named as the rule writes it", async ({ page }) => {
  await run(page, "us", "United States");
  await saysReason(page, "D5938217", "next to the label Driver's License");
});

test("the member ID label with a curly apostrophe is named in full, not by the shorter label it contains", async ({ page }) => {
  await run(page, "medical", "Medical");
  await saysReason(page, "XQ7740215", "next to the label Insured's ID Number");
});
