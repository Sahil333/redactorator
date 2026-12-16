import { spawnSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { razorpayClient } from "../../server/razorpay";
import { accountButton, dateOf, paymentSentences, signInHeading } from "../e2e/account";
import { messageText } from "../e2e/app";
import { show, shows, signInOnAuth0 } from "./auth0";
import { realDatabasePath, realSettings } from "./settings";
import { appUrl } from "./setup";

// Payment against the business's Razorpay account in Test Mode (docs/designs/payments-razorpay.md,
// Technical Plan, section 11, steps 1 to 7): the test user pays on Razorpay's real Hosted Checkout
// with the Indian test card and Razorpay's demo bank page, typing a made-up phone number and
// address, and comes back to the app; cancels in "Your plan"; is refunded by the test key's refund
// call; and pays again from the lock. No event reaches this machine (E32), so what the server knows
// comes from the return, the check-in and the owner's command. Each way back shows the app's notice,
// word for word (the design's S8, S11, S12 and S34). Each step logs the statuses and dates Razorpay
// reports, never an id. A read of Razorpay made only for the log never fails a run.

const { razorpay: settings, user } = realSettings();
const api = razorpayClient({ keyId: settings.keyId, keySecret: settings.keySecret, apiBase: undefined });

/** Razorpay's Indian test card (E37), and the made-up details its page asks for: a phone number it accepts and an address at example.com. */
const testCard = { number: "4718609108204366", expiry: "1230", cvv: "123", name: "Real Suite" };
const contact = { phone: "9000090000", email: "real-suite@example.com" };

const iso = (seconds: number | undefined) => (seconds === undefined ? "none" : new Date(seconds * 1000).toISOString());

/** The owner's `account` command on this run's database and Razorpay's Test Mode; its exit code and what it printed. */
function account(...args: string[]) {
  const run = spawnSync("node", ["server/.build/cli.mjs", ...args], {
    env: { ...process.env, DATABASE_PATH: realDatabasePath, RAZORPAY_KEY_ID: settings.keyId, RAZORPAY_KEY_SECRET: settings.keySecret },
    encoding: "utf8",
  });
  return { status: run.status, said: run.stdout };
}

/** The test user's subscriptions, newest first, as `account show` prints them. */
const subscriptions = () => [...show(user.email).matchAll(/^Razorpay: +(sub_\S+) (\S+)(?: as a duplicate)?,/gm)].map(([, id, status]) => ({ id: id ?? "", status: status ?? "" }));

/** `account show`'s paid-until for the test user, seconds since 1970. */
function paidUntil(): number | undefined {
  const at = /^Paid until: (\S+ \S+) UTC,/m.exec(show(user.email))?.[1];
  return at === undefined ? undefined : Date.parse(`${at.replace(" ", "T")}Z`) / 1000;
}

/** What Razorpay holds for the subscription, logged as statuses and dates; a read Razorpay does not answer is logged as such, and does not fail the run. */
async function logRazorpay(step: string, subscriptionId: string) {
  try {
    const [subscription, invoices] = await Promise.all([api.subscription(subscriptionId), api.invoicesOf(subscriptionId)]);
    console.log(`[${step}] subscription: ${subscription.status}`);
    for (const invoice of invoices) console.log(`  invoice: ${invoice.status}, paid ${iso(invoice.paidAt)}, period ${iso(invoice.billingStart)} to ${iso(invoice.billingEnd)}`);
  } catch (error) {
    console.log(`[${step}] Razorpay did not answer the log's read: ${error instanceof Error ? error.message.replace(/\b(sub|inv|pay)_[A-Za-z0-9]+/g, "$1_…") : "no message"}`);
  }
}

/** Goes from the app to Razorpay's Hosted Checkout through the hand-off page: the hand-off page's answer. */
async function toCheckout(page: Page, from: () => Promise<void>) {
  const handOff = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/billing/checkout");
  await from();
  const answer = await handOff;
  await page.waitForURL(/^https:\/\/api\.razorpay\.com\/v1\/checkout\/embedded/, { timeout: 30_000 });
  // Razorpay's page shows the amount the form sent; without it, "₹NaN" (E3).
  await expect(page.getByText("Amount payable is")).toBeVisible();
  await expect(page.getByText("₹NaN")).toHaveCount(0);
  // It asks for a phone number and an email address before anything else (E34).
  await page.locator('input[name="contact"]').fill(contact.phone);
  await page.locator('input[name="email"]').fill(contact.email);
  return answer;
}

const fromMenu = (page: Page, item: string) => async () => {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: item }).click();
};

/** Pays by the test card, through Razorpay's one-time code page, and chooses `outcome` on its demo bank page. */
async function payByCard(page: Page, outcome: "Success" | "Failure") {
  await page.locator('input[name="card[number]"]').pressSequentially(testCard.number, { delay: 30 });
  await page.locator('input[name="card[expiry]"]').pressSequentially(testCard.expiry, { delay: 30 });
  await page.locator('input[name="card[cvv]"]').pressSequentially(testCard.cvv, { delay: 30 });
  await page.locator('input[name="card[name]"]').pressSequentially(testCard.name, { delay: 30 });
  await page.locator("#pay-now").click();
  await page.getByText("Complete on bank's page").click({ timeout: 30_000 });
  await expect(page.getByText("This is just a demo bank page.")).toBeVisible({ timeout: 30_000 });
  await page.getByText(outcome, { exact: true }).click();
}

/** What the app says for each way back, word for word; the paid one once the test user's paid-until is known. */
const notices = {
  paid: () => paymentSentences.wentThrough(paidUntil() ?? 0),
  failed: () => paymentSentences.didNotGoThrough,
  cancelled: () => paymentSentences.leftBeforePaying,
};

/**
 * Waits until Razorpay has sent the browser back to the app with `?payment=<word>`, and the app has
 * said what happened in its notification area and taken the word out of the address. Started before
 * the press that leaves Razorpay's page, so the way back is not missed.
 */
async function backWith(page: Page, word: keyof typeof notices) {
  await page.waitForURL((url) => url.origin === appUrl && url.searchParams.get("payment") === word, { timeout: 60_000 });
  await expect(accountButton(page)).toBeVisible();
  const notice = notices[word]();
  await expect(messageText(page, notice)).toHaveText(notice);
  expect(new URL(page.url()).searchParams.has("payment")).toBe(false);
}

/** Step 1: the demo bank refuses: back as failed, still free, with the subscription stored and not paid. Its id. */
async function failedPayment(page: Page): Promise<string> {
  await toCheckout(page, fromMenu(page, "Upgrade"));
  await Promise.all([backWith(page, "failed"), payByCard(page, "Failure")]);
  expect(shows(user.email, /^State: +free$/m)).toBe(true);
  expect(subscriptions().map(({ status }) => status)).toEqual(["created"]);
  const made = subscriptions()[0]?.id ?? "";
  await logRazorpay("failed", made);
  return made;
}

/** Step 2: "Cancel Payment" on Razorpay's page, on the same subscription: back as cancelled (E7, checked for a subscription). */
async function cancelledPayment(page: Page, made: string) {
  await toCheckout(page, fromMenu(page, "Upgrade"));
  await Promise.all([backWith(page, "cancelled"), page.getByRole("button", { name: "Cancel Payment" }).click()]);
  // Compared as whether each is the first, so a failure prints no id.
  expect(subscriptions().map(({ id }) => id === made)).toEqual([true]);
}

/** Step 3: paid, on the same subscription again: back as paid at once, with no event, the hand-off page served with the real policy. */
async function paid(page: Page, made: string) {
  const handOff = await toCheckout(page, fromMenu(page, "Upgrade"));
  expect(handOff.headers()["content-security-policy"]).toContain("form-action https://api.razorpay.com;");
  await Promise.all([backWith(page, "paid"), payByCard(page, "Success")]);
  expect(shows(user.email, /^State: +paid$/m)).toBe(true);
  expect(subscriptions().map(({ id }) => id === made)).toEqual([true]);
  await logRazorpay("paid", made);
  // Razorpay shows the subscription `created`, then `authenticated`, for a few seconds after the invoice reads paid (E57); the owner's sync reads it again.
  await expect.poll(() => (account("sync", user.email).status === 0 ? subscriptions()[0]?.status : "no answer"), { timeout: 120_000, intervals: [5_000] }).toBe("active");
  const paidInvoice = (await api.invoicesOf(made)).find(({ status }) => status === "paid");
  expect(paidInvoice?.billingEnd).toBeDefined();
  expect(paidUntil()).toBe(paidInvoice?.billingEnd);
}

/**
 * Pays by UPI, as the design asks. Hosted Checkout refused UPI from a local page at 127.0.0.1 for a
 * website it did not have registered, and took it from the suite's page at localhost (E60); should it
 * refuse, the run says so and pays by card.
 */
async function payByUpi(page: Page) {
  await page.getByText("UPI", { exact: true }).click();
  await page.locator('input[name="vpa"]').fill("success@razorpay");
  await page.locator("#pay-now").click();
  const refused = page.getByText("Payment blocked as website does not match registered website(s)");
  const way = await Promise.race([
    refused.waitFor({ timeout: 60_000 }).then(() => "refused" as const),
    page.waitForURL((url) => url.origin === appUrl, { timeout: 60_000 }).then(() => "back" as const),
  ]);
  if (way === "back") {
    console.log("[pay again] paid by UPI");
    return;
  }
  console.log("[pay again] Razorpay refused UPI: Payment blocked as website does not match registered website(s). Paying by card instead.");
  await page.getByText("Credit/Debit Card").first().click();
  await payByCard(page, "Success");
}

/**
 * Step 4: cancelling in "Your plan": it asks first, the app says the plan is cancelled and paid until
 * the end of the last day paid, the panel offers Resubscribe, whose "i" says when a new plan would
 * start and that Razorpay takes ₹5, the subscription reads cancelled with the test key, paid-until is
 * unchanged, and with the browser's clock moved to the plan's last 7 days the app says when it ends.
 */
async function cancelled(page: Page, made: string) {
  const until = paidUntil() ?? 0;
  await fromMenu(page, "Manage plan")();
  const panel = page.getByRole("dialog", { name: "Your plan" });
  await expect(panel.getByText(`Your plan is paid until the end of ${dateOf(until - 1)}, and then renews.`, { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Cancel plan" }).click();
  const question = page.getByRole("dialog", { name: "Cancel your plan?" });
  await expect(question.getByRole("paragraph")).toHaveText(
    `Nothing more will be charged. You can use the app until the end of ${dateOf(until - 1)}. Your projects lock 7 days after that, on ${dateOf(until + 7 * 24 * 60 * 60)}, unless you pay again.`,
  );
  await question.getByRole("button", { name: "Cancel plan" }).click();
  const notice = `Your plan is cancelled. It is paid until the end of ${dateOf(until - 1)}.`;
  await expect(messageText(page, "Your plan is cancelled.")).toHaveText(notice);
  // The panel stays open, offering Resubscribe, whose "i" says when the new plan would start and that Razorpay takes ₹5.
  const lastDay = new Date((until - 1) * 1000);
  lastDay.setDate(lastDay.getDate() + 1);
  await expect(panel.getByRole("link", { name: "Resubscribe", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: `Your new plan starts on ${dateOf(lastDay.getTime() / 1000)}. Razorpay takes ₹5 now to confirm how you pay, and returns it.`, exact: true })).toBeVisible();
  expect((await api.subscription(made)).status).toBe("cancelled");
  expect(paidUntil()).toBe(until);
  expect(subscriptions().map(({ status }) => status)).toEqual(["cancelled"]);
  await logRazorpay("cancelled", made);

  // The same app, in a tab whose clock is 3 days before paid-until.
  const later = await page.context().newPage();
  await later.clock.install({ time: new Date((until - 3 * 24 * 60 * 60) * 1000) });
  await later.goto("/");
  await expect(later.getByText(`Your plan is paid until the end of ${dateOf(until - 1)}. You lose access to your projects 7 days after the plan ends.`, { exact: true })).toBeVisible();
  await later.close();
}

/** Step 5: the owner refunds the payment with the test key's refund call and runs `account sync`: the period's paid time ends at its start. */
async function refunded(made: string) {
  const paidInvoice = (await api.invoicesOf(made)).find(({ status }) => status === "paid");
  expect(paidInvoice?.paymentId).toBeDefined();
  const refund = await fetch(`https://api.razorpay.com/v1/payments/${paidInvoice?.paymentId ?? ""}/refund`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${settings.keyId}:${settings.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: "{}",
  });
  expect(refund.ok).toBe(true);
  await refund.body?.cancel();
  // Razorpay's refund is `pending` for a moment before the payment reads fully refunded.
  await expect.poll(() => (account("sync", user.email).status === 0 ? paidUntil() : "no answer"), { timeout: 120_000, intervals: [5_000] }).toBe(paidInvoice?.billingStart);
  expect(shows(user.email, /^Payment: .+ refunded/m)).toBe(true);
  await logRazorpay("refunded", made);
}

/** Step 6: the owner ends the account: lapsed; the pay page; paying again from it makes a new subscription and opens the app. The new one's id. */
async function endedAndPaidAgain(page: Page, made: string): Promise<string> {
  const ended = account("end", user.email);
  expect(ended.status).toBe(0);
  // The plan was cancelled in step 4, so nothing is left to cancel.
  expect(/^.+: 0 subscriptions cancelled in Razorpay; 1 entitlements ended\./m.test(ended.said)).toBe(true);
  expect((await api.subscription(made)).status).toBe("cancelled");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  await toCheckout(page, () => page.getByRole("link", { name: "Pay for the plan" }).click());
  await Promise.all([backWith(page, "paid"), payByUpi(page)]);
  expect(shows(user.email, /^State: +paid$/m)).toBe(true);
  const [again, old] = subscriptions();
  expect(again?.id === made).toBe(false);
  expect(old?.status).toBe("cancelled");
  await logRazorpay("paid again", again?.id ?? "");
  return again?.id ?? "";
}

/** Step 7: the owner deletes the account: the subscription is cancelled in Razorpay, the server keeps nothing, the session is refused. */
async function deleted(page: Page, again: string) {
  const removed = account("delete", user.email, "--yes");
  // What it printed holds the test user's address and the subscriptions' ids, so only whether it says each thing is asserted.
  expect(removed.status).toBe(0);
  expect(/ 1 subscriptions cancelled in Razorpay\.$/m.test(removed.said)).toBe(true);
  expect(/^Razorpay keeps the phone number and email address given on its payment page, on these subscriptions and their payments: sub_\w+, sub_\w+\. /m.test(removed.said)).toBe(true);
  await expect.poll(async () => (await api.subscription(again)).status, { timeout: 30_000 }).toBe("cancelled");
  const gone = account("show", user.email);
  expect(gone.status).toBe(1);
  expect(gone.said.startsWith("No account has the address ")).toBe(true);
  await page.goto("/");
  await expect(signInHeading(page)).toBeVisible();
}

test("the test user fails a payment, leaves one, and pays on Razorpay's Hosted Checkout, coming back each time with what happened; cancels in Your plan and is refunded; ended by the owner, they pay again from the lock; deleting the account cancels the subscription in Razorpay", async ({ page }) => {
  test.setTimeout(12 * 60_000);
  await page.goto("/");
  await signInOnAuth0(page, () => accountButton(page));

  const made = await failedPayment(page);
  await cancelledPayment(page, made);
  await paid(page, made);
  await cancelled(page, made);
  await refunded(made);
  const again = await endedAndPaidAgain(page, made);
  await deleted(page, again);
});
