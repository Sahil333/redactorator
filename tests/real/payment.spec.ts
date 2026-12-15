import { spawnSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { razorpayClient } from "../../server/razorpay";
import { accountButton, signInHeading } from "../e2e/account";
import { show, shows, signInOnAuth0 } from "./auth0";
import { realDatabasePath, realSettings } from "./settings";
import { appUrl } from "./setup";

// Payment against the business's Razorpay account in Test Mode (docs/designs/payments-razorpay.md,
// Technical Plan, section 11, steps 1 to 3, 6 and 7): the test user pays on Razorpay's real Hosted
// Checkout with the Indian test card and Razorpay's demo bank page, typing a made-up phone number
// and address, and comes back to the app. No event reaches this machine (E32), so what the server
// knows comes from the return, the check-in and the owner's command. Each way back shows the app's
// notice, word for word (the design's S8, S11 and S12). Each step logs the statuses and dates
// Razorpay reports, never an id. Steps 4 and 5 (cancelling in "Your plan", a refund) come with slice R4.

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
const subscriptions = () => [...show(user.email).matchAll(/^Razorpay: +(sub_\S+) (\S+),/gm)].map(([, id, status]) => ({ id: id ?? "", status: status ?? "" }));

/** `account show`'s paid-until for the test user, seconds since 1970. */
function paidUntil(): number | undefined {
  const at = /^Paid until: (\S+ \S+) UTC,/m.exec(show(user.email))?.[1];
  return at === undefined ? undefined : Date.parse(`${at.replace(" ", "T")}Z`) / 1000;
}

/** What Razorpay holds for the subscription, logged as statuses and dates. */
async function logRazorpay(step: string, subscriptionId: string) {
  const [subscription, invoices] = await Promise.all([api.subscription(subscriptionId), api.invoicesOf(subscriptionId)]);
  console.log(`[${step}] subscription: ${subscription.status}`);
  for (const invoice of invoices) console.log(`  invoice: ${invoice.status}, paid ${iso(invoice.paidAt)}, period ${iso(invoice.billingStart)} to ${iso(invoice.billingEnd)}`);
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

/** A date as the app writes it. */
const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** What the app says for each way back, word for word; the paid one once the test user's paid-until is known. */
const notices = {
  paid: () => `Your payment went through. Your plan is paid until the end of ${dateOf((paidUntil() ?? 0) - 1)}, and then renews.`,
  failed: () => "Your payment did not go through. Try again, or pay another way.",
  cancelled: () => "You left Razorpay's page before paying. Nothing was charged.",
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
  await expect(page.getByRole("list", { name: "Notifications" }).getByRole("listitem").filter({ hasText: notice }).locator("div").first()).toHaveText(notice);
  expect(new URL(page.url()).searchParams.has("payment")).toBe(false);
}

/** Step 1: the demo bank refuses: back as failed, still free, with the subscription stored and not paid. Its id. */
async function failedPayment(page: Page): Promise<string> {
  await toCheckout(page, fromMenu(page, "Upgrade"));
  const back = backWith(page, "failed");
  await payByCard(page, "Failure");
  await back;
  expect(shows(user.email, /^State: +free$/m)).toBe(true);
  expect(subscriptions().map(({ status }) => status)).toEqual(["created"]);
  const made = subscriptions()[0]?.id ?? "";
  await logRazorpay("failed", made);
  return made;
}

/** Step 2: "Cancel Payment" on Razorpay's page, on the same subscription: back as cancelled (E7, checked for a subscription). */
async function cancelledPayment(page: Page, made: string) {
  await toCheckout(page, fromMenu(page, "Upgrade"));
  const back = backWith(page, "cancelled");
  await page.getByRole("button", { name: "Cancel Payment" }).click();
  await back;
  // Compared as whether each is the first, so a failure prints no id.
  expect(subscriptions().map(({ id }) => id === made)).toEqual([true]);
}

/** Step 3: paid, on the same subscription again: back as paid at once, with no event, the hand-off page served with the real policy. */
async function paid(page: Page, made: string) {
  const handOff = await toCheckout(page, fromMenu(page, "Upgrade"));
  expect(handOff.headers()["content-security-policy"]).toContain("form-action https://api.razorpay.com;");
  const back = backWith(page, "paid");
  await payByCard(page, "Success");
  await back;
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

/** Step 6: the owner ends the account: lapsed; the pay page; paying again from it makes a new subscription and opens the app. The new one's id. */
async function endedAndPaidAgain(page: Page, made: string): Promise<string> {
  const ended = account("end", user.email);
  expect(ended.status).toBe(0);
  expect(/^.+: 1 subscriptions cancelled in Razorpay; 1 entitlements ended\./m.test(ended.said)).toBe(true);
  expect((await api.subscription(made)).status).toBe("cancelled");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your plan has lapsed" })).toBeVisible();
  await toCheckout(page, () => page.getByRole("link", { name: "Pay for the plan" }).click());
  const back = backWith(page, "paid");
  await payByUpi(page);
  await back;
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

test("the test user fails a payment, leaves one, and pays on Razorpay's Hosted Checkout, coming back each time with what happened; ended by the owner, they pay again from the lock; deleting the account cancels the subscription in Razorpay", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await page.goto("/");
  await signInOnAuth0(page, () => accountButton(page));

  const made = await failedPayment(page);
  await cancelledPayment(page, made);
  await paid(page, made);
  const again = await endedAndPaidAgain(page, made);
  await deleted(page, again);
});
