import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { addDocuments, expectNotAdded, explorer, firstProject, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, projectFile, projectsPageShown, restorePasted, restoreResult, saved, setMode, showCleaned, twoPagePdf, watchForProjectsPage } from "./app";
import { account, accountButton, accountIdOf, customerOf, day, documentsUsed, newIdentity, secondsNow, signedOut, signInAs, stripe, stripeEvent, stripeStandInOrigin } from "./account";
import { failWrites, holdWrites } from "./fakes";

// Payment, the paid plan's warnings and the lock (docs/designs/accounts-and-offline.md, CUJs 4, 6
// and 9, Technical Plan, sections 5 and 7), against the Stripe stand-in. Every test here signs in
// its own account: the shared account is paid by a grant.
test.use(signedOut);

const limitReason = "Not added: you have used your 10 free documents.";
const payPage = (page: Page) => page.getByRole("heading", { name: "Your plan has lapsed" });
const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name });
const markCount = ["documents", "0", "marks", "length"];

/** A date as the app writes it. */
const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Signs a new person in, as a free account that has used `used` documents, on its empty home; with its id. */
async function signedIn(page: Page, used = 0) {
  const person = newIdentity("email");
  await signInAs(page, person);
  if (used > 0) await documentsUsed(page, used);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  return { ...person, id };
}

/** The warning of a plan that will not renew, which ends at `until`. */
const planEnds = (until: number) => `Your plan ends on ${dateOf(until)}. You lose access to your projects 7 days after the plan ends.`;

/** Opens the account menu and picks `item`. */
async function fromMenu(page: Page, item: string) {
  await accountButton(page).click();
  await menuItem(page, item).click();
}

/** Runs a check-in now, as the browser coming back online does. */
const checkInNow = (page: Page) => page.evaluate(() => dispatchEvent(new Event("online")));

/**
 * Gives the account at `email` a Stripe subscription whose paid time ended `ago` seconds ago, and
 * optionally a renewal whose charge failed, then tells the server as Stripe's event would.
 */
async function paidUntilAgo(page: Page, email: string, ago: number, { failed = false } = {}) {
  const customer = await customerOf(page, email);
  await stripe.subscribe(customer);
  await stripe.invoice(customer, true, secondsNow() - ago);
  if (failed) await stripe.invoice(customer, false, secondsNow() - ago + 30 * day);
  await stripeEvent(customer);
  return customer;
}

test("journey 4: at 10, an add is refused with a way to pay; paying on Stripe's page returns to the same project as paid without waiting for the webhook, and the add works", async ({ page }) => {
  const person = await signedIn(page, 9);
  await openPdf(page, oneWordPdf);
  await saved(page);

  await addDocuments(page, twoPagePdf);
  const refused = await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await expect(refused).toContainText(`${limitReason} Upgrade`);
  await watchForProjectsPage(page);
  await refused.getByRole("link", { name: "Upgrade" }).click();

  // The stand-in's checkout completes at once and sends the browser back through the server.
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  expect(await projectsPageShown(page)).toBe(false);
  expect(new URL(page.url()).hash).toMatch(/^#project=/);
  await accountButton(page).click();
  await expect(page.getByRole("menu")).toContainText("Paid plan");
  await expect(menuItem(page, "Manage plan")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(explorer(page).getByText(/free documents/)).toHaveCount(0);
  await addDocuments(page, twoPagePdf);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);

  const shown = account("show", person.email);
  expect(shown).toContain("State:      paid");
  expect(shown).toContain(" payment ");
  expect(shown).not.toContain(" stripe ");
});

test("upgrading from the free documents' note and from the account menu each go to checkout; the portal link opens Stripe's portal for a paid account and comes back to the project", async ({ page }) => {
  const person = await signedIn(page, 10);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  await accountButton(page).click();
  await expect(page.getByRole("menu")).toContainText("Free plan");
  await menuItem(page, "Upgrade").click();
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  await openPdf(page, oneWordPdf);
  await saved(page);
  const customer = await customerOf(page, person.email);
  await watchForProjectsPage(page);

  await fromMenu(page, "Manage plan");

  await expect(page.getByRole("heading", { name: "Stand-in portal" })).toBeVisible();
  expect(new URL(page.url()).origin).toBe(stripeStandInOrigin);
  await expect(page.getByText(`Customer ${customer}`)).toBeVisible();
  await page.getByRole("link", { name: "Return" }).click();
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  expect(await projectsPageShown(page)).toBe(false);
});

test("an account whose subscription has not ended is sent to the portal, not to a second checkout", async ({ page }) => {
  const person = await signedIn(page);
  await paidUntilAgo(page, person.email, day, { failed: true });

  await page.goto("/api/v1/billing/checkout");

  await expect(page.getByRole("heading", { name: "Stand-in portal" })).toBeVisible();
  expect(account("show", person.email).match(/ payment /g)).toHaveLength(1);
});

test("journey 6: a failed renewal warns with the lock date and a link to update the card, a paid retry clears it, and once lapsed only the pay page shows, from which paying opens the app again", async ({ page }) => {
  const person = await signedIn(page);
  const customer = await paidUntilAgo(page, person.email, day, { failed: true });
  await page.reload();

  const warning = page.getByText(`Your payment failed. Update your card before ${dateOf(secondsNow() - day + 7 * day)}`);
  await expect(warning).toBeVisible();
  await warning.getByRole("link", { name: "Update your card" }).click();
  await expect(page.getByRole("heading", { name: "Stand-in portal" })).toBeVisible();
  await page.getByRole("link", { name: "Return" }).click();
  await expect(warning).toBeVisible();

  await stripe.invoice(customer, true, secondsNow() + 29 * day);
  await stripeEvent(customer, "invoice.paid");
  await checkInNow(page);
  await expect(warning).toHaveCount(0);

  // Another account, whose retries all failed 8 days ago and whose subscription Stripe cancelled.
  const lapsed = await signedIn(page);
  const ended = await paidUntilAgo(page, lapsed.email, 8 * day, { failed: true });
  await stripe.changeSubscriptions(ended, { status: "canceled" });
  await stripeEvent(ended, "customer.subscription.deleted");
  await page.reload();

  await expect(payPage(page)).toBeVisible();
  await expect(page.getByText("Code: lapsed")).toBeVisible();
  await page.getByRole("link", { name: "Pay for the plan" }).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${lapsed.email}`);
  await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
  expect(account("show", lapsed.email)).toContain("State:      paid");
});

test("the three warnings: a failed charge, a plan that will not renew, and a renewal not yet confirmed, each computed from the record", async ({ page }) => {
  const failed = await signedIn(page);
  await paidUntilAgo(page, failed.email, day, { failed: true });
  await page.reload();
  await expect(page.getByText(/^Your payment failed\. Update your card before /)).toBeVisible();

  const unconfirmed = await signedIn(page);
  await paidUntilAgo(page, unconfirmed.email, 2 * day);
  await page.reload();
  await expect(page.getByText(`We can't confirm your renewal. Connect before ${dateOf(secondsNow() - 2 * day + 7 * day)} to keep working.`)).toBeVisible();

  // Cancelled in the portal: the plan runs to its period's end, and the warning shows in its last 7 days.
  const cancelling = await signedIn(page);
  const customer = await customerOf(page, cancelling.email);
  await stripe.subscribe(customer);
  await stripe.invoice(customer, true, secondsNow() + 3 * day);
  await stripeEvent(customer);
  await page.reload();
  await expect(page.getByText(/^Your plan ends on/)).toHaveCount(0);
  await fromMenu(page, "Manage plan");
  await page.getByRole("link", { name: "Cancel plan" }).click();
  const until = secondsNow() + 3 * day;
  await expect(page.getByText(planEnds(until))).toBeVisible();
});

test("journey 9: a grant opens the app as paid at the next check-in, shows its end date from 7 days before it, and locks 7 days after it", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page, 10);
  const end = new Date(Date.now() + 10 * day * 1000).toISOString().slice(0, 10);
  const until = Date.parse(`${end}T23:59:59Z`) / 1000;

  account("grant", person.email, "--until", end, "--note", "pilot", "--yes");
  await checkInNow(page);

  await expect(page.getByText(/free documents/)).toHaveCount(0);
  const warning = page.getByText(planEnds(until));
  await expect(warning).toHaveCount(0);
  await page.clock.fastForward((until - 7 * day - secondsNow() + 60) * 1000);
  await expect(warning).toBeVisible();

  account("end", person.email);
  await checkInNow(page);
  await expect(payPage(page)).toBeVisible();
});

test("a lapsed answer during a session saves and closes the open project, then shows the pay page; paying reopens the project", async ({ page }) => {
  const person = await signedIn(page);
  account("grant", person.email, "--until", "2099-01-01", "--note", "pilot", "--yes");
  await page.reload();
  await openPdf(page, oneWordPdf);
  await saved(page);
  const release = await holdWrites(page, "project.json");
  await markText(page, 1, janeRoe, "Person");

  account("end", person.email);
  await checkInNow(page);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await release();

  await expect(payPage(page)).toBeVisible();
  expect(await projectFile(page, firstProject, person.id)).toHaveProperty(markCount, 1);
  await page.getByRole("link", { name: "Pay for the plan" }).click();
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
});

test("when the open project cannot be saved, Manage plan does not leave: the project stays open and usable, and says it is not saved", async ({ page }) => {
  const person = await signedIn(page);
  account("grant", person.email, "--until", "2099-01-01", "--note", "pilot", "--yes");
  await page.reload();
  await openPdf(page, oneWordPdf);
  await saved(page);
  await failWrites(page);
  await markText(page, 1, janeRoe, "Person");
  await expect(page.getByRole("banner").getByText("Not saved")).toBeVisible();

  await fromMenu(page, "Manage plan");

  // The project is neither held inert nor left: Undo works on it.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(notifications(page)).toContainText("Your latest changes could not be saved.");
  expect(new URL(page.url()).origin).not.toBe(stripeStandInOrigin);
});

test("with a restore tab open, the portal link and Sign out ask first, since a restore's results are not saved", async ({ page }) => {
  const person = await signedIn(page);
  account("grant", person.email, "--until", "2099-01-01", "--note", "pilot", "--yes");
  await page.reload();
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await restorePasted(page, "PERSON_1");
  await expect(restoreResult(page)).toBeVisible();
  const question = page.getByRole("dialog", { name: "Leave without your restored results?" });

  await fromMenu(page, "Manage plan");
  await expect(question).toContainText("Restored results are kept only while this page is open. Download any you need first.");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(restoreResult(page)).toBeVisible();
  await fromMenu(page, "Sign out");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(accountButton(page)).toBeVisible();

  // An account paid by a grant alone has only checkout to manage, which the stand-in completes at once.
  await fromMenu(page, "Manage plan");
  await question.getByRole("button", { name: "Leave" }).click();
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  await expect(restoreResult(page)).toHaveCount(0);
  expect(account("show", person.email)).toContain(" payment ");
});

test("a restore question left open goes with the app when another account takes its place", async ({ page, context }) => {
  const person = await signedIn(page);
  account("grant", person.email, "--until", "2099-01-01", "--note", "pilot", "--yes");
  await page.reload();
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await restorePasted(page, "PERSON_1");
  await fromMenu(page, "Manage plan");
  const question = page.getByRole("dialog", { name: "Leave without your restored results?" });
  await expect(question).toBeVisible();
  const other = newIdentity("email");
  const second = await context.newPage();
  await signInAs(second, other);
  await expect(accountButton(second)).toHaveAccessibleName(`Account: ${other.email}`);

  await checkInNow(page);

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${other.email}`);
  await expect(question).toHaveCount(0);
});

test("when Stripe cannot be reached, a trip to pay comes back to a page that says so, and Back to the app returns", async ({ page }) => {
  await signedIn(page, 10);
  // Where the server sends the browser when Stripe does not answer (server/billing.test.ts).
  await page.goto("/?refused=payment-unavailable");

  await expect(page.getByRole("heading", { name: "We can't reach our payment provider" })).toBeVisible();
  await expect(page.getByText("Nothing was charged. Try again shortly.")).toBeVisible();
  await expect(page.getByText("Code: payment-unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Back to the app" }).click();
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
});
