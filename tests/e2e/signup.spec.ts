import { expect } from "@playwright/test";
import { test } from "./coverage";
import { addDocuments, crossPagePdf, documentButtons, letterA, letterB, logoA, logoB, longPdf, oneWordPdf, openApp, openPdf, rotatedCroppedPdf, tablePdf, tjStringsPdf, twoPagePdf } from "./app";
import { accountButton, accountIdOf, countedFor, newIdentity, signInAs, signInWithCode } from "./account";
import { movePage, moveTo, newAddress, openWith, signInButton } from "./visitors";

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
  await expect(menu).toHaveText(`${person.email.charAt(0).toUpperCase()}${person.email}Take the tourThemeLightDarkSystemAllow anonymous usage dataSign out`);
  await expect(menu).not.toHaveText(/\b(plan|Upgrade|Manage)\b/i);
  expect(countedFor(person.email)).toBe(0);
});

test("with payment off, a visitor who has added 3 documents signs in and adds a 4th, and nothing is counted for the account", async ({ page }) => {
  await openWith(page, twoPagePdf, oneWordPdf, crossPagePdf);
  const address = newAddress();
  await signInButton(page).click();
  await signInWithCode(page, address, movePage(page));
  await moveTo(page, address);
  await expect(documentButtons(page)).toHaveCount(3);

  await addDocuments(page, letterA);

  await expect(documentButtons(page)).toHaveCount(4);
  expect(countedFor(address)).toBe(0);
});
