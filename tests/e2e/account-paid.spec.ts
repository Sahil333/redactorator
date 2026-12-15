import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { addDocuments, expectNotAdded, explorer, firstProject, janeRoe, markText, marks, messageText, messageWith, notifications, oneWordPdf, openApp, openPdf, projectFile, projectsPageShown, restorePasted, restoreResult, saved, setMode, showCleaned, twoPagePdf, watchForProjectsPage } from "./app";
import { account, accountButton, accountIdOf, dateOf, day, documentsUsed, madeEarlier, newIdentity, paymentSentences, razorpay, razorpayPagesOrigin, secondsNow, signedOut, signInAs, startedCheckout, subscribedAs, subscriptionsOf } from "./account";
import { failWrites, holdWrites } from "./fakes";

// Payment, coming back from it, the paid plan's warnings and the lock (docs/designs/accounts-and-offline.md,
// CUJs 6 and 9, Technical Plan, section 5; docs/designs/payments-razorpay.md, CUJs 1 to 4 and 7,
// Technical Plan, section 2), against the Razorpay stand-in. Every test here signs in its own
// account: the shared account is paid by a grant.
test.use(signedOut);

const limitReason = "Not added: you have used your 10 free documents.";
const payPage = (page: Page) => page.getByRole("heading", { name: "Your plan has lapsed" });
const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name });
const markCount = ["documents", "0", "marks", "length"];

/** Signs a new person in, as a free account that has used `used` documents, on its empty home; with its id. */
async function signedIn(page: Page, used = 0) {
  const person = newIdentity("email");
  await signInAs(page, person);
  if (used > 0) await documentsUsed(page, used);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  return { ...person, id };
}

/** The warning of a plan that will not renew, paid until `until` (S3): it names the last day paid, the day of a second before. */
const planEnds = (until: number) => `Your plan is paid until the end of ${dateOf(until - 1)}. You lose access to your projects 7 days after the plan ends.`;

const { wentThrough, notYetConfirmed, couldNotConfirm, didNotGoThrough, leftBeforePaying, rupeesOnly } = paymentSentences;

/** The account's paid-until, as `account show` prints it: seconds since 1970. */
function paidUntilOf(email: string): number {
  const at = /^Paid until: (\S+ \S+) UTC/m.exec(account("show", email))?.[1];
  if (at === undefined) throw new Error(`No paid-until for ${email}`);
  return Date.parse(`${at.replace(" ", "T")}Z`) / 1000;
}

/** Waits for the notice that the payment went through, then compares its words whole, with the paid-until the server now has. */
async function expectWentThrough(page: Page, email: string) {
  await expect(messageWith(page, "Your payment went through.")).toBeVisible();
  await expect(messageText(page, "Your payment went through.")).toHaveText(wentThrough(paidUntilOf(email)));
}

/** The lapsed account's pay page, its card. */
const payCard = (page: Page) => page.getByRole("region", { name: "Your plan has lapsed" });

/** Opens the account menu and picks `item`. */
async function fromMenu(page: Page, item: string) {
  await accountButton(page).click();
  await menuItem(page, item).click();
}

/** "Your plan", which the account menu's "Manage plan" opens. */
const yourPlan = (page: Page) => page.getByRole("dialog", { name: "Your plan" });

/** Opens "Your plan" and presses its "Pay for the plan". */
async function payForThePlan(page: Page) {
  await fromMenu(page, "Manage plan");
  await yourPlan(page).getByRole("link", { name: "Pay for the plan" }).click();
}

/** A grant to the end of the day 20 days from now: paid, ending in reach of the subscription that starts after it. */
function grantFor20Days(email: string) {
  account("grant", email, "--until", new Date(Date.now() + 20 * day * 1000).toISOString().slice(0, 10), "--note", "pilot", "--yes");
}

/** Runs a check-in now, as the browser coming back online does. */
const checkInNow = (page: Page) => page.evaluate(() => dispatchEvent(new Event("online")));

/**
 * On the stand-in's Hosted Checkout, reached through the hand-off page: checks what it was sent and
 * presses `button`. A subscription that starts when paid time ends is paid with its ₹5 authorisation.
 */
async function onCheckout(page: Page, button: "Pay" | "Fail" | "Cancel Payment", payable = "₹1,299") {
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  await expect(page.getByRole("heading", { name: "LocalGuard AI" })).toBeVisible();
  await expect(page.getByText(`Amount payable is ${payable}`, { exact: true })).toBeVisible();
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
  // The reopened project's notification area says so; the address no longer holds the way back.
  await expectWentThrough(page, person.email);
  expect(new URL(page.url()).search).toBe("");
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

  // Read once: a reload does not say it again.
  await page.reload();
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/, /^two-pages\.pdf/]);
  await expect(messageWith(page, "Your payment went through.")).toHaveCount(0);
});

test("journey 2: coming back before Razorpay confirms the payment, the app opens as free saying so, checks in every 30 seconds, and turns paid by itself once the payment shows", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page, 10);
  await expect(page.getByText(rupeesOnly, { exact: true })).toBeVisible();
  const checkIns: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/account") checkIns.push(request.url());
  });
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.confirmed(paying?.id ?? "", false);
  await onCheckout(page, "Pay");

  await expect(messageText(page, notYetConfirmed)).toHaveText(notYetConfirmed);
  await expect(notifications(page)).toHaveAttribute("aria-live", "polite");
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  const before = checkIns.length;
  await page.clock.fastForward(30_000);
  await expect.poll(() => checkIns.length).toBe(before + 1);
  await expect(messageText(page, notYetConfirmed)).toBeVisible();

  await razorpay.confirmed(paying?.id ?? "", true);
  await page.clock.fastForward(30_000);

  await expectWentThrough(page, person.email);
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  expect(subscriptionsOf(person.email).map(({ id }) => id)).toEqual([paying?.id]);
});

test("journey 2, still not confirmed after 10 minutes: the notice says not to pay again, the check-ins stop, and a later confirmation still turns the app paid", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.confirmed(paying?.id ?? "", false);
  await onCheckout(page, "Pay");
  await expect(messageText(page, notYetConfirmed)).toBeVisible();
  const checkIns: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/account") checkIns.push(request.url());
  });

  await page.clock.fastForward(10 * 60_000);

  await expect(messageText(page, couldNotConfirm)).toHaveText(couldNotConfirm);
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  const checked = checkIns.length;
  await page.clock.fastForward(2 * 60_000);
  // A round trip to the page, so a check-in started by the jump would have been sent.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(checkIns).toHaveLength(checked);

  await razorpay.confirmed(paying?.id ?? "", true);
  await checkInNow(page);
  await expectWentThrough(page, person.email);
});

/** A free account that has used its 10 documents comes back from paying before Razorpay confirms it, and dismisses the notice that says so; its id, the subscription, and the check-ins sent from then on. */
async function dismissedWhileConfirming(page: Page) {
  await page.clock.install();
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.confirmed(paying?.id ?? "", false);
  await onCheckout(page, "Pay");
  await expect(messageText(page, notYetConfirmed)).toBeVisible();
  const checkIns: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/account") checkIns.push(request.url());
  });
  await messageWith(page, notYetConfirmed).getByRole("button", { name: "Dismiss" }).click();
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  return { email: person.email, subscription: paying?.id ?? "", checkIns };
}

test("a dismissed notice that the payment is still being confirmed does not stop the check-ins: once Razorpay confirms it, the app turns paid at the next one and says the payment went through", async ({ page }) => {
  const { email, subscription, checkIns } = await dismissedWhileConfirming(page);

  await page.clock.fastForward(30_000);
  await expect.poll(() => checkIns.length).toBe(1);
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  await razorpay.confirmed(subscription, true);
  await page.clock.fastForward(30_000);

  await expectWentThrough(page, email);
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  await messageWith(page, "Your payment went through.").getByRole("button", { name: "Dismiss" }).click();
  await expect(messageWith(page, "Your payment went through.")).toHaveCount(0);
  await page.clock.fastForward(60_000);
  await expect(messageWith(page, "Your payment went through.")).toHaveCount(0);
});

test("a dismissed notice that the payment is still being confirmed, with nothing confirmed for 10 minutes: the check-ins stop then and nothing more is said", async ({ page }) => {
  const { checkIns } = await dismissedWhileConfirming(page);

  await page.clock.fastForward(10 * 60_000);
  await expect.poll(() => checkIns.length).toBeGreaterThan(0);
  await expect(messageWith(page, couldNotConfirm)).toHaveCount(0);
  await expect(messageWith(page, notYetConfirmed)).toHaveCount(0);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  const checked = checkIns.length;
  await page.clock.fastForward(2 * 60_000);
  // A round trip to the page, so a check-in started by the jump would have been sent.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

  expect(checkIns).toHaveLength(checked);
  await expect(notifications(page).getByRole("listitem")).toHaveCount(0);
});

test("once a payment has gone through, a later change to the account brings back neither the notice that it is being confirmed nor its check-ins", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await onCheckout(page, "Pay");
  await expectWentThrough(page, person.email);

  account("end", person.email);
  await checkInNow(page);
  await expect(payCard(page)).toBeVisible();
  const checkIns: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/account") checkIns.push(request.url());
  });
  await page.clock.fastForward(30_000);
  await page.clock.fastForward(30_000);
  // A round trip to the page, so a check-in started by the jumps would have been sent.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

  expect(checkIns).toEqual([]);
  await expect(payCard(page).getByRole("status")).toHaveCount(0);
  await expect(page.getByText(notYetConfirmed)).toHaveCount(0);
});

test("journey 3: after a failed payment the app opens as free with the failure, read out at once, and its Try again goes back to paying the same subscription", async ({ page }) => {
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await onCheckout(page, "Fail");

  const failure = messageWith(page, didNotGoThrough);
  await expect(failure.getByRole("alert")).toHaveText(didNotGoThrough);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  expect(account("show", person.email)).toContain("State:      free");
  const [made] = subscriptionsOf(person.email);
  await failure.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await onCheckout(page, "Pay");

  await expectWentThrough(page, person.email);
  await expect(messageWith(page, didNotGoThrough)).toHaveCount(0);
  expect(subscriptionsOf(person.email).map(({ id }) => id)).toEqual([made?.id]);
});

test("journey 4: after leaving Razorpay's page the app opens as before saying nothing was charged; the notice stays while a project opens, until it is dismissed", async ({ page }) => {
  await signedIn(page, 9);
  await fromMenu(page, "Upgrade");
  await onCheckout(page, "Cancel Payment");

  await expect(messageText(page, leftBeforePaying)).toHaveText(leftBeforePaying);
  await expect(page.getByText("1 free document left.")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  await openPdf(page, oneWordPdf);
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  await expect(messageText(page, leftBeforePaying)).toBeVisible();
  await messageWith(page, leftBeforePaying).getByRole("button", { name: "Dismiss" }).click();
  await expect(messageWith(page, leftBeforePaying)).toHaveCount(0);

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
  await expect(messageWith(page, leftBeforePaying)).toHaveCount(0);
});

test("a lapsed account reads what happened in the pay page's card: left, failed, and still being confirmed until the app opens as paid by itself", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 38 * day, end: secondsNow() - 8 * day }, [{ start: secondsNow() - 8 * day, end: secondsNow() + 22 * day, paid: false }]);
  await page.reload();
  await expect(payCard(page).getByText(rupeesOnly, { exact: true })).toBeVisible();
  const payForThePlan = () => payCard(page).getByRole("link", { name: "Pay for the plan" }).click();

  await payForThePlan();
  await onCheckout(page, "Cancel Payment");
  await expect(payCard(page).getByRole("status")).toHaveText(leftBeforePaying);
  expect(new URL(page.url()).search).toBe("");

  await payForThePlan();
  await onCheckout(page, "Fail");
  await expect(payCard(page).getByRole("alert")).toHaveText(didNotGoThrough);

  await payForThePlan();
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.confirmed(paying?.id ?? "", false);
  await onCheckout(page, "Pay");
  await expect(payCard(page).getByRole("status")).toHaveText(notYetConfirmed);
  await razorpay.confirmed(paying?.id ?? "", true);
  await page.clock.fastForward(30_000);

  await expectWentThrough(page, person.email);
  await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
});

test("a lapsed account still not confirmed after 10 minutes reads so on the pay page", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 38 * day, end: secondsNow() - 8 * day }, [{ start: secondsNow() - 8 * day, end: secondsNow() + 22 * day, paid: false }]);
  await page.reload();
  await payCard(page).getByRole("link", { name: "Pay for the plan" }).click();
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.confirmed(paying?.id ?? "", false);
  await onCheckout(page, "Pay");
  await expect(payCard(page).getByRole("status")).toHaveText(notYetConfirmed);

  await page.clock.fastForward(10 * 60_000);

  await expect(payCard(page).getByRole("status")).toHaveText(couldNotConfirm);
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

test("paid while Razorpay still reads the subscription `created`, as it does for a few seconds: the app opens as paid, and Your plan offers the subscription's page, not a second payment", async ({ page }) => {
  const person = await signedIn(page, 10);
  await fromMenu(page, "Upgrade");
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  const [paying] = subscriptionsOf(person.email);
  await razorpay.settling(paying?.id ?? "", 2);
  await onCheckout(page, "Pay");

  await expect(page.getByText(/free documents/)).toHaveCount(0);
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["created"]);
  await fromMenu(page, "Manage plan");

  const [razorpayTab] = await Promise.all([page.context().waitForEvent("page"), yourPlan(page).getByRole("link", { name: "Change how you pay" }).click()]);
  await expect(razorpayTab.getByRole("heading", { name: "Stand-in subscription" })).toBeVisible();
  await expect(yourPlan(page).getByRole("link", { name: "Pay for the plan" })).toHaveCount(0);
  expect(subscriptionsOf(person.email)).toHaveLength(1);
});

test("upgrading from the account menu goes to checkout; once paid, the menu's Manage plan opens Your plan in the app, which leaves nothing", async ({ page }) => {
  await signedIn(page, 10);
  await expect(page.getByText("You have used your 10 free documents. Upgrade")).toBeVisible();
  await accountButton(page).click();
  await expect(page.getByRole("menu")).toContainText("Free plan");
  await menuItem(page, "Upgrade").click();
  await onCheckout(page, "Pay");
  await expect(page.getByText(/free documents/)).toHaveCount(0);
  // The app takes the way back's word out of the address once it has read it.
  await expect.poll(() => new URL(page.url()).search).toBe("");
  const appAddress = page.url();

  await fromMenu(page, "Manage plan");

  await expect(yourPlan(page).getByRole("heading", { name: "Your plan" })).toBeVisible();
  expect(page.url()).toBe(appAddress);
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

  const warning = page.getByText(`Your payment failed. Change how you pay before ${dateOf(secondsNow() - day + 7 * day)}`, { exact: true });
  await expect(warning).toBeVisible();
  const [razorpayTab] = await Promise.all([page.context().waitForEvent("page"), warning.getByRole("link", { name: "Change how you pay" }).click()]);
  await expect(razorpayTab.getByRole("heading", { name: "Stand-in subscription" })).toBeVisible();
  await razorpayTab.close();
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

test("journey 6 at the lock date: the next check-in shows the pay page, and after answering the server cancels the subscription and its unpaid invoices, so nothing more can be charged", async ({ page }) => {
  const person = await signedIn(page);
  // Paid time that ended 7 days less 20 seconds ago, its renewal failed: the account lapses 20 seconds from now.
  const until = secondsNow() - 7 * day + 20;
  const subscription = await subscribedAs(page, { start: until - 30 * day, end: until }, [{ start: until, end: until + 30 * day, paid: false }]);
  await page.reload();
  await expect(page.getByText(`Your payment failed. Change how you pay before ${dateOf(until + 7 * day)}`, { exact: true })).toBeVisible();
  expect(await razorpay.subscription(subscription)).toMatchObject({ status: "active", invoices: ["issued", "paid"] });

  await expect.poll(() => account("show", person.email), { timeout: 30_000 }).toContain("State:      lapsed");
  await checkInNow(page);

  await expect(payPage(page)).toBeVisible();
  await expect.poll(() => razorpay.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(subscriptionsOf(person.email)).toEqual([{ id: subscription, status: "cancelled" }]);
  expect(account("show", person.email)).toContain('cancelled  {"why":"lapsed"}');
});

test("journey 5: while a renewal's charge settles nothing is shown as failed; once Razorpay settles it, paid-until moves to the new invoice's end and the warning goes at the next check-in", async ({ page }) => {
  const person = await signedIn(page);
  const until = secondsNow() - 3 * day;
  const subscription = await subscribedAs(page, { start: until - 30 * day, end: until });
  await razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: true, settlesIn: 60 * 60 });
  await page.reload();

  const notConfirmed = page.getByText(`We can't confirm your renewal. Connect before ${dateOf(until + 7 * day)} to keep working.`, { exact: true });
  await expect(notConfirmed).toBeVisible();
  await checkInNow(page);
  await expect(notConfirmed).toBeVisible();
  await expect(page.getByText(/^Your payment failed/)).toHaveCount(0);
  expect(account("show", person.email)).toContain("Renewal:    no failed charge; renews");

  await razorpay.settle(subscription);
  await checkInNow(page);

  await expect(notConfirmed).toHaveCount(0);
  expect(paidUntilOf(person.email)).toBe(until + 30 * day);
});

test("the renewal warning shows only from 2 days after paid-until, with the browser's clock moved; a failed payment's warning shows at once", async ({ page }) => {
  await page.clock.install();
  await signedIn(page);
  const until = secondsNow() - 60 * 60;
  await subscribedAs(page, { start: until - 30 * day, end: until });
  await page.reload();
  await expect(accountButton(page)).toBeVisible();
  const notConfirmed = page.getByText(`We can't confirm your renewal. Connect before ${dateOf(until + 7 * day)} to keep working.`, { exact: true });
  await expect(page.getByLabel("Choose PDFs")).toBeEnabled();
  await expect(notConfirmed).toHaveCount(0);

  // Two minutes short of 2 days after paid-until, then past it.
  await page.clock.fastForward((until + 2 * day - 120 - secondsNow()) * 1000);
  await expect(notConfirmed).toHaveCount(0);
  await page.clock.fastForward(3 * 60 * 1000);
  await expect(notConfirmed).toBeVisible();

  await signedIn(page);
  const failed = secondsNow() - 60 * 60;
  await subscribedAs(page, { start: failed - 30 * day, end: failed }, [{ start: failed, end: failed + 30 * day, paid: false }]);
  await page.reload();
  await expect(page.getByText(`Your payment failed. Change how you pay before ${dateOf(failed + 7 * day)}`, { exact: true })).toBeVisible();
});

test("a payment whose return never came and whose event was missed is found at the next check-in, however long ago the checkout was made", async ({ page }) => {
  const person = await signedIn(page);
  const subscription = await startedCheckout(page);
  // Paid on Razorpay's page, and the tab closed before Razorpay sent it back; no event is sent.
  await razorpay.pay(subscription);
  // Two hours ago, past the 75 minutes after which the check-in used to stop looking.
  madeEarlier(subscription, 2 * 60 * 60);
  await expect(page.getByText("10 free documents left.")).toBeVisible();

  await checkInNow(page);

  await expect(page.getByText(/free documents/)).toHaveCount(0);
  expect(account("show", person.email)).toContain("State:      paid");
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
  expect(account("show", person.email)).toContain("State:      paid");
  expect(paidUntilOf(person.email)).toBeGreaterThan(secondsNow() + 27 * day);
});

test("a failed charge's link opens Razorpay's page for the live subscription in a new tab, with no referrer, and leaves the app's tab as it was; a payment made there clears the warning at the next check-in", async ({ page }) => {
  await signedIn(page);
  const subscription = await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);
  await razorpay.methodPays(subscription);
  await page.reload();
  const warning = page.getByText(`Your payment failed. Change how you pay before ${dateOf(secondsNow() - day + 7 * day)}`, { exact: true });
  const change = warning.getByRole("link", { name: "Change how you pay" });
  await expect(change).toHaveAttribute("target", "_blank");
  await expect(change).toHaveAttribute("rel", "noopener noreferrer");
  await expect(change).toHaveAccessibleDescription("Opens in a new tab");
  const appAddress = page.url();

  const [razorpayTab] = await Promise.all([page.context().waitForEvent("page"), change.click()]);
  await expect(razorpayTab.getByText("Your subscription is active")).toBeVisible();
  expect(razorpayTab.url()).toBe(`${razorpayPagesOrigin}/subscriptions/${subscription}`);
  expect(await razorpayTab.evaluate(() => document.referrer)).toBe("");
  await razorpayTab.getByRole("button", { name: "Update Payment Method" }).click();
  await expect(razorpayTab.getByText("Your payment method is updated.")).toBeVisible();

  expect(page.url()).toBe(appAddress);
  await expect(warning).toBeVisible();
  await checkInNow(page);
  await expect(warning).toHaveCount(0);
  expect(await razorpay.subscription(subscription)).toMatchObject({ methodUpdates: 1, invoices: ["paid", "paid"] });
});

test("the three warnings: a failed charge, a plan that will not renew, and a renewal not yet confirmed, each computed from the record", async ({ page }) => {
  await signedIn(page);
  await subscribedAs(page, { start: secondsNow() - 31 * day, end: secondsNow() - day }, [{ start: secondsNow() - day, end: secondsNow() + 29 * day, paid: false }]);
  await page.reload();
  await expect(page.getByText(/^Your payment failed\. Change how you pay before /)).toBeVisible();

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

test("when the open project cannot be saved, Pay for the plan does not leave: the project stays open and usable, and says it is not saved", async ({ page }) => {
  const person = await signedIn(page);
  grantFor20Days(person.email);
  await page.reload();
  await openPdf(page, oneWordPdf);
  await saved(page);
  await failWrites(page);
  await markText(page, 1, janeRoe, "Person");
  await expect(page.getByRole("banner").getByText("Not saved")).toBeVisible();

  await payForThePlan(page);
  await yourPlan(page).getByRole("button", { name: "Close" }).click();

  // The project is neither held inert nor left: Undo works on it.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(notifications(page)).toContainText("Your latest changes could not be saved.");
  expect(new URL(page.url()).origin).not.toBe(razorpayPagesOrigin);
});

test("with a restore tab open, Pay for the plan and Sign out ask first, since a restore's results are not saved", async ({ page }) => {
  const person = await signedIn(page);
  grantFor20Days(person.email);
  await page.reload();
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await restorePasted(page, "PERSON_1");
  await expect(restoreResult(page)).toBeVisible();
  const question = page.getByRole("dialog", { name: "Leave without your restored results?" });

  await payForThePlan(page);
  await expect(question).toContainText("Restored results are kept only while this page is open. Download any you need first.");
  await question.getByRole("button", { name: "Cancel" }).click();
  await yourPlan(page).getByRole("button", { name: "Close" }).click();
  await expect(restoreResult(page)).toBeVisible();
  await fromMenu(page, "Sign out");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(accountButton(page)).toBeVisible();

  // An account paid by a grant alone pays for a plan that starts when the grant ends.
  await payForThePlan(page);
  await question.getByRole("button", { name: "Leave" }).click();
  await onCheckout(page, "Pay", "₹5");
  await expect(explorer(page).getByRole("button")).toHaveText([/^one-word\.pdf/]);
  await expect(restoreResult(page)).toHaveCount(0);
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["authenticated"]);
});

test("a restore question left open goes with the app when another account takes its place", async ({ page, context }) => {
  const person = await signedIn(page);
  grantFor20Days(person.email);
  await page.reload();
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await setMode(page, "Pseudonymise");
  await restorePasted(page, "PERSON_1");
  await payForThePlan(page);
  const question = page.getByRole("dialog", { name: "Leave without your restored results?" });
  await expect(question).toBeVisible();
  const other = newIdentity("email");
  const second = await context.newPage();
  await signInAs(second, other);
  await expect(accountButton(second)).toHaveAccessibleName(`Account: ${other.email}`);

  await checkInNow(page);

  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${other.email}`);
  await expect(question).toHaveCount(0);
  await expect(yourPlan(page)).toHaveCount(0);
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
