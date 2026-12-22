import { expect } from "@playwright/test";
import { test } from "./coverage";
import { crossPagePdf, documentButtons, letterA, letterB, logoA, logoB, longPdf, oneWordPdf, openApp, openPdf, rotatedCroppedPdf, tablePdf, tjStringsPdf, twoPagePdf } from "./app";
import { accountButton, accountIdOf, countedFor, newIdentity, signInAs } from "./account";

// The payment-off browser run (docs/designs/sign-up-only.md, Technical Plan, section 5): the server
// started with PAYMENT=off and the app built with payment hidden. CUJ 1.

test("with payment off and hidden, a new account adds 11 documents, its menu holds no plan, and nothing is counted", async ({ page }) => {
  const person = newIdentity("email");
  await signInAs(page, person);
  await openApp(page, "/", { account: await accountIdOf(page) });

  await openPdf(page, twoPagePdf, oneWordPdf, crossPagePdf, tablePdf, longPdf, tjStringsPdf, rotatedCroppedPdf, letterA, letterB, logoA, logoB);

  await expect(documentButtons(page)).toHaveCount(11);
  await accountButton(page).click();
  const menu = page.getByRole("menu", { name: `Account: ${person.email}` });
  await expect(menu).toHaveText(`${person.email.charAt(0).toUpperCase()}${person.email}Take the tourThemeLightDarkSystemSign out`);
  await expect(menu).not.toHaveText(/\b(plan|Upgrade|Manage)\b/i);
  expect(countedFor(person.email)).toBe(0);
});
