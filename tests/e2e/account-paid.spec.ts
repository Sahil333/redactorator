import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { addDocuments, expectNotAdded, explorer, firstProject, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, projectFile, projectsPageShown, restorePasted, restoreResult, saved, setMode, showCleaned, twoPagePdf, watchForProjectsPage } from "./app";
import { account, accountButton, accountIdOf, day, documentsUsed, newIdentity, razorpay, razorpayPagesOrigin, secondsNow, signedOut, signInAs, subscribedAs, subscriptionsOf } from "./account";
import { failWrites, holdWrites } from "./fakes";

// Payment, the paid plan's warnings and the lock (docs/designs/accounts-and-offline.md, CUJs 6 and 9,
// Technical Plan, section 5; docs/designs/payments-razorpay.md, CUJs 1 and 7), against the Razorpay
// stand-in. Every test here signs in its own account: the shared account is paid by a grant.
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

/** On the stand-in's Hosted Checkout, reached through the hand-off page: checks what it was sent and presses `button`. */
async function onCheckout(page: Page, button: "Pay" | "Fail" | "Cancel Payment") {
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  await expect(page.getByRole("heading", { name: "LocalGuard AI" })).toBeVisible();
  await expect(page.getByText("Amount payable is ₹1,299")).toBeVisible();
  await page.getByRole("button", { name: button, exact: true }).click();
}

test("journey 1: at 10, an add is refused with a way to pay; paying on Razorpay's page returns to the same project as paid without waiting for an event, and the add works", async ({ page }) => {
  const person = await signedIn(page, 9);
  await openPdf(page, oneWordPdf);
  await saved(page);

  await addDocuments(page, twoPagePdf);
  const refused = await expectNotAdded(page, limitReason, ["two-pages.pdf"]);
  await expect(refused).toContainText(`${limitReason} Upgrade`);
  await watchForProjectsPage(page);
  await refused.getByRole("link", { name: "Upgrade" }).click();
  await onCheckout(page, "Pay");

  // Razorpay's page posts back to the server, which reads Razorpay and sends the browser to the app.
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
  expect(shown).not.toContain(" razorpay ");
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active"]);
});

// The hand-off page's form is submitted before the page has finished loading, so the browser
// replaces its history entry: Back from Razorpay's page never lands on it to be posted on again.
test("Back from Razorpay's page goes back to the app's page, not to the hand-off page, and a second trip reuses the subscription", async ({ page }) => {
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);

  await page.goBack();

  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  await page.goForward();
  await onCheckout(page, "Cancel Payment");
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  expect(subscriptionsOf(person.email)).toHaveLength(1);
});

test("paid while Razorpay still reads the subscription `created`, as it does for a few seconds: the app opens as paid, and the menu's Manage plan goes to the subscription's page, not to a second payment", async ({ page }) => {
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.settling(paying?.id ?? "", 2);
  await onCheckout(page, "Pay");

  await expect(page.getByText(/free documents/)).toHaveCount(0);
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["created"]);
  await fromMenu(page, "Manage plan");

  await expect(page.getByRole("heading", { name: "Stand-in subscription" })).toBeVisible();
  expect(subscriptionsOf(person.email)).toHaveLength(1);
});

test("upgrading from the account menu goes to checkout; for slice R1 the portal link opens the subscription's own page on Razorpay, which does not come back", async ({ page }) => {
  const person = await signedIn(page, 10);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  await accountButton(page).click();
  await expect(page.getByRole("menu")).toContainText("Free plan");
  await menuItem(page, "Upgrade").click();
  await onCheckout(page, "Pay");
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  const [subscription] = subscriptionsOf(person.email);

  await fromMenu(page, "Manage plan");

  await expect(page.getByRole("heading", { name: "Stand-in subscription" })).toBeVisible();
  expect(page.url()).toBe(`${razorpayPagesOrigin}/subscriptions/${subscription?.id}`);
  await expect(page.getByText("Your subscription is active")).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
});

test("an account whose subscription has not ended is sent back to the app, not to a second payment", async ({ page }) => {
  const person = await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);

  await page.goto("/api/v1/billing/checkout");

  await expect(accountButton(page)).toBeVisible();
  expect(new URL(page.url()).origin).not.toBe(razorpayPagesOrigin);
  expect(subscriptionsOf(person.email)).toHaveLength(1);
  expect(account("show", person.email).match(/ payment /g)).toHaveLength(1);
});

test("journey 6: a failed renewal warns with the lock date and a link to Razorpay's page, a paid retry clears it, and once lapsed only the pay page shows", async ({ page }) => {
  await signedIn(page);
  const subscription = await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);
  await page.reload();

  const warning = page.getByText(`Your payment failed. Update your card before ${dateOf(secondsNow() - day + 7 * day)}`);
  await expect(warning).toBeVisible();
  await warning.getByRole("link", { name: "Update your card" }).click();
  await expect(page.getByRole("heading", { name: "Stand-in subscription" })).toBeVisible();
  await page.goBack();
  await expect(warning).toBeVisible();

  // Razorpay's own retry is paid, and its event reaches the server.
  await razorpay.renew(subscription, { start: secondsNow() - day, end: secondsNow() + 29 * day, paid: true });
  expect((await razorpay.event(subscription, "subscription.charged")).status).toBe(200);
  await checkInNow(page);
  await expect(warning).toHaveCount(0);

  // Another account, whose paid time ended 8 days ago with its renewal unpaid: past its lock date.
  await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 38 * day, end: secondsNow() - 8 * day }, [{ start: secondsNow() - 8 * day, end: secondsNow() + 22 * day, paid: false }]);
  await page.reload();

  await expect(payPage(page)).toBeVisible();
  await expect(page.getByText("Code: lapsed")).toBeVisible();
});

test("journey 7: paying again from the lock cancels the old subscription at once, makes a new one, and opens the app as paid until a month from now", async ({ page }) => {
  const person = await signedIn(page);
  const old = await subscribedAs(page, { start: secondsNow() - 38 * day, end: secondsNow() - 8 * day }, [{ start: secondsNow() - 8 * day, end: secondsNow() + 22 * day, paid: false }]);
  await page.reload();
  await expect(payPage(page)).toBeVisible();

  await page.getByRole("link", { name: "Pay for the plan" }).click();
  await onCheckout(page, "Pay");

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${person.email}`);
  await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
  expect(await razorpay.subscription(old)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active", "cancelled"]);
  const shown = account("show", person.email);
  expect(shown).toContain("State:      paid");
  const until = Date.parse(`${/^Paid until: (\S+ \S+) UTC/m.exec(shown)?.[1]?.replace(" ", "T")}Z`) / 1000;
  expect(until).toBeGreaterThan(secondsNow() + 27 * day);
});

test("the three warnings: a failed charge, a plan that will not renew, and a renewal not yet confirmed, each computed from the record", async ({ page }) => {
  await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);
  await page.reload();
  await expect(page.getByText(/^Your payment failed\. Update your card before /)).toBeVisible();

  await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 32 * day, end: secondsNow() - 2 * day });
  await page.reload();
  await expect(page.getByText(`We can't confirm your renewal. Connect before ${dateOf(secondsNow() - 2 * day + 7 * day)} to keep working.`)).toBeVisible();

  // A plan that will not renew: a grant, which shows its end in its last 7 days.
  const granted = await signedIn(page);
  const end = new Date(Date.now() + 3 * day * 1000).toISOString().slice(0, 10);
  account("grant", granted.email, "--until", end, "--note", "pilot", "--yes");
  await page.reload();
  await expect(page.getByText(planEnds(Date.parse(`${end}T23:59:59Z`) / 1000))).toBeVisible();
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
  await onCheckout(page, "Pay");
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
  expect(new URL(page.url()).origin).not.toBe(razorpayPagesOrigin);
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

  // An account paid by a grant alone has only checkout to manage.
  await fromMenu(page, "Manage plan");
  await question.getByRole("button", { name: "Leave" }).click();
  await onCheckout(page, "Pay");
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

test("when Razorpay cannot be reached, a trip to pay comes back to a page that says so, and Back to the app returns", async ({ page }) => {
  await signedIn(page, 10);
  // Where the server sends the browser when Razorpay does not answer (server/billing.test.ts).
  await page.goto("/?refused=payment-unavailable");

  await expect(page.getByRole("heading", { name: "We can't reach our payment provider" })).toBeVisible();
  await expect(page.getByText("Nothing was charged. Try again shortly.")).toBeVisible();
  await expect(page.getByText("Code: payment-unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Back to the app" }).click();
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
});
