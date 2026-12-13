import { spawnSync } from "node:child_process";
import { expect, test, type Browser, type BrowserContext, type Frame, type Page } from "@playwright/test";
import Stripe from "stripe";
import { accountButton, signInHeading } from "../e2e/account";
import { show, shows, signInOnAuth0 } from "./auth0";
import { realDatabasePath, realSettings } from "./settings";
import { appUrl } from "./setup";

// Payment against the owner's Stripe sandbox in test mode (docs/designs/accounts-and-offline.md,
// entry 79): the test user pays on Stripe's real Checkout page with Stripe's published test card
// numbers, and the test moves the run's test clock through a renewal, a failed renewal and the end
// of the retries. Stripe's own tool forwards its events to the server's webhook. The server keeps
// real time while the clock runs ahead, so what the app shows at the clock's time is seen in a
// browser whose clock is set to it. After Stripe cancels, the server voids the unpaid invoice, and the
// portal offers nothing to pay. Last, the owner's `account delete` deletes the customer in Stripe,
// which cancels its subscription. Each step logs the dates and statuses Stripe reports, never an id.

const { stripe: settings } = realSettings();
const stripe = new Stripe(settings.secretKey);
const day = 24 * 60 * 60;
const hour = 60 * 60;

/** Stripe's published test cards: one that pays, and one that attaches and then fails every charge. */
const paysCard = "4242424242424242";
const failingPaymentMethod = "pm_card_chargeCustomerFail";

const clockId = () => {
  const id = process.env.REAL_STRIPE_TEST_CLOCK;
  if (id === undefined) throw new Error("No test clock: the real suite's setup makes one");
  return id;
};

const iso = (seconds: number | null | undefined) => (seconds === null || seconds === undefined ? "none" : new Date(seconds * 1000).toISOString());

/** The test clock's time, seconds since 1970. */
const clockTime = async () => (await stripe.testHelpers.testClocks.retrieve(clockId())).frozen_time;

/** Moves the clock to `time` and waits until Stripe has done what falls due on the way. */
async function advanceTo(time: number) {
  await stripe.testHelpers.testClocks.advance(clockId(), { frozen_time: time });
  await expect.poll(async () => (await stripe.testHelpers.testClocks.retrieve(clockId())).status, { timeout: 180_000, intervals: [2_000] }).toBe("ready");
}

/** `account show`'s paid-until and lock date for the test user, seconds since 1970. */
function paidTime(email: string) {
  const match = /^Paid until: (\S+ \S+) UTC, locks (\S+ \S+) UTC$/m.exec(show(email));
  if (match === null) return undefined;
  const at = (text: string | undefined) => Date.parse(`${(text ?? "").replace(" ", "T")}Z`) / 1000;
  return { until: at(match[1]), lock: at(match[2]) };
}

/** The test user's paid-until, seconds since 1970; 0 when `account show` gives none. */
const paidUntil = (email: string): number => paidTime(email)?.until ?? 0;

const customerOf = (email: string) => {
  const customer = /^Stripe: +(cus_\S+)$/m.exec(show(email))?.[1];
  if (customer === undefined) throw new Error("The test user has no Stripe customer");
  return customer;
};

/** The owner's `account` command, on this run's database and Stripe's test mode; its exit code and what it printed. */
function account(...args: string[]) {
  const run = spawnSync("node", ["server/.build/cli.mjs", ...args], {
    env: { ...process.env, DATABASE_PATH: realDatabasePath, STRIPE_SECRET_KEY: settings.secretKey },
    encoding: "utf8",
  });
  return { status: run.status, said: run.stdout };
}

/** What Stripe holds for the customer, logged as dates and statuses for the design's open question on a failed renewal. */
async function logStripe(step: string, customer: string) {
  const [subscriptions, invoices] = await Promise.all([stripe.subscriptions.list({ customer, status: "all" }), stripe.invoices.list({ customer, limit: 5 })]);
  console.log(`[${step}] clock ${iso(await clockTime())}`);
  for (const s of subscriptions.data) console.log(`  subscription: ${s.status}, cancel at period end ${s.cancel_at_period_end}, cancelled ${iso(s.canceled_at)}, ended ${iso(s.ended_at)}`);
  for (const invoice of invoices.data) {
    const period = invoice.lines.data.find((line) => line.parent?.type === "subscription_item_details")?.period;
    console.log(
      `  invoice: ${invoice.status}, created ${iso(invoice.created)}, attempts ${invoice.attempt_count}, next attempt ${iso(invoice.next_payment_attempt)}, period ${iso(period?.start)} to ${iso(period?.end)}`,
    );
  }
}

/** The frame of Stripe's Checkout page that holds its payment form, with the card's fields showing. */
async function checkoutForm(page: Page): Promise<Frame> {
  let form: Frame | undefined;
  // Stripe's page adds and removes frames as it loads, and one that goes while it is looked at is not the form.
  const holdsForm = async (frame: Frame) => (await frame.getByRole("group", { name: "Payment method" }).count().catch(() => 0)) > 0;
  await expect
    .poll(
      async () => {
        for (const frame of page.frames()) if (await holdsForm(frame)) form = frame;
        return form !== undefined;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  if (form === undefined) throw new Error("Stripe's Checkout page shows no payment form");
  // When it offers more than one way to pay, the card's fields show once Card is chosen.
  const cardNumber = form.getByRole("textbox", { name: "Card number" });
  const card = form.getByRole("button", { name: "Card", exact: true });
  // Either shows, or both when Card is already chosen.
  await expect(cardNumber.or(card).first()).toBeVisible();
  if (!(await cardNumber.isVisible())) await card.click();
  return form;
}

/** Pays on Stripe's hosted Checkout page with `card`, and waits to be back in the app. */
async function payOnCheckout(page: Page, card: string) {
  await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//, { timeout: 30_000 });
  const form = await checkoutForm(page);
  const email = form.getByRole("textbox", { name: "Email" });
  if (await email.isEditable()) await email.fill("real-suite@example.com");
  await form.getByRole("textbox", { name: "Card number" }).fill(card);
  await form.getByRole("textbox", { name: "Expiration (MM/YY)" }).fill("12 / 34");
  await form.getByRole("textbox", { name: "Security code" }).fill("123");
  await form.getByRole("textbox", { name: "Name on card" }).fill("Real Suite");
  // A United States address asks for a ZIP code, in a field that shows once the country is chosen.
  await form.getByRole("combobox", { name: "Country" }).selectOption("United States");
  const zip = form.getByRole("textbox", { name: "ZIP code" });
  await zip.fill("10001");
  // Stripe checks a field when it loses focus, and a press that comes before that check ends is let go.
  await zip.press("Tab");
  // The button may sit in the form's frame or in the page around it.
  const inForm = form.getByRole("button", { name: /^Subscribe$/ });
  const subscribe = ((await inForm.count()) > 0 ? inForm : page.getByRole("button", { name: /^Subscribe$/ })).first();
  await subscribe.click();
  const back = (timeout: number) => page.waitForURL((url) => url.origin === appUrl, { timeout });
  // Once more if nothing came of the first press; Checkout takes no second payment while one is under way,
  // and a page already on its way back has no button left to press.
  if (!(await back(20_000).then(() => true, () => false))) {
    await subscribe.click({ timeout: 5_000 }).catch(() => undefined);
    await back(60_000);
  }
  await expect(accountButton(page)).toBeVisible();
}

/** A tab of its own whose clock reads `time`, signed in as `context` is, on the app: what the app shows then. */
async function appAt(browser: Browser, context: BrowserContext, time: number): Promise<{ readonly page: Page; readonly close: () => Promise<void> }> {
  const at = await browser.newContext({ baseURL: appUrl, serviceWorkers: "block", storageState: await context.storageState() });
  const page = await at.newPage();
  await page.clock.install({ time: time * 1000 });
  await page.goto("/");
  await expect(accountButton(page)).toBeVisible();
  return { page, close: () => at.close() };
}

test("the test user pays on Stripe's Checkout page and returns paid; renewals, a failed card, the end of the retries, paying again and cancelling in the portal each show in the app; deleting the account deletes the customer in Stripe", async ({ page, context, browser }) => {
  test.setTimeout(20 * 60_000);
  const { user } = realSettings();
  await page.goto("/");
  await signInOnAuth0(page, () => accountButton(page));

  // 1. Checkout, for a customer made on the test clock.
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Upgrade" }).click();
  await payOnCheckout(page, paysCard);
  const paid = paidTime(user.email);
  expect(shows(user.email, /^State: +paid$/m)).toBe(true);
  expect(paid).toBeDefined();
  const customer = customerOf(user.email);
  expect(await stripe.customers.retrieve(customer)).toMatchObject({ test_clock: clockId() });
  await logStripe("paid", customer);

  // 2. The webhook arrives after the return and changes nothing further.
  await expect.poll(() => shows(user.email, / stripe +\{"type":"/), { timeout: 60_000 }).toBe(true);
  expect(paidTime(user.email)).toEqual(paid);

  // 3. Past the renewal, paid-until moves by one period.
  const first = paidUntil(user.email);
  await advanceTo(first + 2 * hour);
  await expect.poll(() => paidUntil(user.email), { timeout: 120_000 }).toBeGreaterThan(first + 27 * day);
  const second = paidUntil(user.email);
  await logStripe("renewed", customer);

  // 4. A card that fails: past the next renewal paid-until stays, and the app warns of the failed payment.
  const failing = await stripe.paymentMethods.attach(failingPaymentMethod, { customer });
  await stripe.customers.update(customer, { invoice_settings: { default_payment_method: failing.id } });
  for (const subscription of (await stripe.subscriptions.list({ customer })).data) await stripe.subscriptions.update(subscription.id, { default_payment_method: failing.id });
  await advanceTo(second + 2 * hour);
  await expect.poll(() => shows(user.email, /^Renewal: +charge failed /m), { timeout: 120_000 }).toBe(true);
  expect(paidUntil(user.email)).toBe(second);
  await logStripe("failed renewal", customer);
  const failedAt = await appAt(browser, context, await clockTime());
  await expect(failedAt.page.getByText(/^Your payment failed\. Update your card before /)).toBeVisible();
  await failedAt.close();

  // 5. Past the end of the retries, Stripe cancels the subscription; its lock date has passed by the clock.
  await advanceTo(second + 4 * day);
  await advanceTo(second + 9 * day);
  await expect.poll(async () => (await stripe.subscriptions.list({ customer, status: "all" })).data.map(({ status }) => status), { timeout: 120_000 }).toEqual(["canceled"]);
  await expect.poll(() => shows(user.email, /^Renewal: .*; will not renew$/m), { timeout: 60_000 }).toBe(true);
  expect(paidTime(user.email)?.lock).toBeLessThan(await clockTime());
  // The server voids the cancelled subscription's unpaid invoice, so Stripe's portal offers nothing to pay late.
  const unpaid = async () => (await stripe.invoices.list({ customer, limit: 10 })).data.filter(({ status }) => status === "open" || status === "uncollectible").length;
  // While the clock advanced, Stripe refused the void the cancellation's own event asked for, and a later
  // event may not come; the way back from Stripe syncs, as a person returning from the portal would.
  await page.goto("/api/v1/billing/return");
  await expect(accountButton(page)).toBeVisible();
  await expect.poll(unpaid, { timeout: 60_000 }).toBe(0);
  expect((await stripe.invoices.list({ customer, limit: 10 })).data.map(({ status }) => status)).toContain("void");
  await logStripe("retries ended", customer);
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Manage plan" }).click();
  await page.waitForURL(/^https:\/\/billing\.stripe\.com\//, { timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: "Customer portal navigation" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Outstanding invoices" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Pay now/ })).toHaveCount(0);
  await page.getByRole("link", { name: /^Return to / }).click();
  await page.waitForURL((url) => url.origin === appUrl, { timeout: 60_000 });

  // 6. With no live subscription, paying again goes to Checkout and starts a new one.
  await page.goto("/api/v1/billing/checkout");
  await payOnCheckout(page, paysCard);
  const third = paidUntil(user.email);
  expect(third).toBeGreaterThan(second);
  expect(shows(user.email, /^Renewal: +no failed charge; renews$/m)).toBe(true);

  // 7. Cancelling in Stripe's portal: the plan ends at its period's end, and the app says so in its last 7 days.
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Manage plan" }).click();
  await page.waitForURL(/^https:\/\/billing\.stripe\.com\//, { timeout: 30_000 });
  // The portal opens on an overview; cancelling starts from the plan, and Stripe asks to confirm with a button of the same name.
  await page.getByRole("region", { name: "Active plans" }).getByRole("link").first().click();
  const cancel = () => page.getByRole("button", { name: /^Cancel (subscription|plan)$/i }).or(page.getByRole("link", { name: /^Cancel (subscription|plan)$/i }));
  await cancel().first().click();
  await page.getByRole("button", { name: /^Cancel (subscription|plan)$/i }).last().click();
  await expect
    .poll(async () => (await stripe.subscriptions.list({ customer })).data.map(({ cancel_at_period_end, cancel_at }) => cancel_at_period_end || cancel_at !== null), { timeout: 60_000 })
    .toEqual([true]);
  await page.getByRole("link", { name: /^Return to / }).click();
  await page.waitForURL((url) => url.origin === appUrl, { timeout: 60_000 });
  await expect.poll(() => shows(user.email, /; will not renew$/m), { timeout: 60_000 }).toBe(true);
  await logStripe("cancelled in the portal", customer);
  const ending = await appAt(browser, context, third - 3 * day);
  await expect(ending.page.getByText(/^Your plan ends on .+\. You lose access to your projects 7 days after the plan ends\.$/)).toBeVisible();
  await ending.close();

  // 8. The owner deletes the account: Stripe deletes the customer, which cancels its subscription set to end, and the server keeps nothing.
  const deleted = account("delete", user.email, "--yes");
  // What it printed holds the test user's address, so only whether it says each thing is asserted.
  expect(deleted.status).toBe(0);
  expect(/is deleted, which cancelled 1 live subscriptions\.$/m.test(deleted.said)).toBe(true);
  expect(/^Now delete its users in Auth0's dashboard, under User Management, Users: auth0\|/m.test(deleted.said)).toBe(true);
  expect(await stripe.customers.retrieve(customer)).toMatchObject({ deleted: true });
  // Stripe lists the cancelled subscriptions of a deleted customer: the one its retries ended, and the one the delete did.
  expect((await stripe.subscriptions.list({ customer, status: "canceled" })).data).toHaveLength(2);
  const gone = account("show", user.email);
  expect(gone.status).toBe(1);
  expect(gone.said.startsWith("No account has the address ")).toBe(true);
  // Its reference does not say what deleting it again answers; the first run of this step found it missing, as the stand-in answers.
  await expect(stripe.customers.del(customer)).rejects.toMatchObject({ statusCode: 404, code: "resource_missing" });
  // The deleted account's session cookie is refused: the app shows the sign-in page.
  await page.goto("/");
  await expect(signInHeading(page)).toBeVisible();
});
