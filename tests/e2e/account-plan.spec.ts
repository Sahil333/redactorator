import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import { messageText, messageWith, openApp } from "./app";
import { account, accountButton, accountIdOf, dateOf, day, newIdentity, paymentSentences, razorpay, razorpayPagesOrigin, secondsNow, signedOut, signInAs, subscribedAs, subscriptionsOf } from "./account";

// "Your plan" (docs/designs/payments-razorpay.md, CUJs 8 and 9, goal G8, Technical Plan, section 5),
// against the Razorpay stand-in: the plan's state, changing how one pays, cancelling, paying again,
// and the payments. Every sentence is checked word for word (S20 to S31, S33 and S34). Every test
// signs in its own account.
test.use(signedOut);

/** The last day paid for, as the app writes it: the day of a second before paid-until (Q13). */
const lastDay = (until: number) => dateOf(until - 1);
const lockDay = (until: number) => dateOf(until + 7 * day);

const sentences = {
  renews: (until: number) => `Your plan is paid until the end of ${lastDay(until)}, and then renews.`,
  ends: (until: number) => `Your plan is paid until the end of ${lastDay(until)}. You lose access to your projects 7 days after the plan ends.`,
  failed: (until: number) => `Your last payment failed. Change how you pay before ${lockDay(until)}.`,
  question: (until: number) => `Nothing more will be charged. You can use the app until the end of ${lastDay(until)}. Your projects lock 7 days after that, on ${lockDay(until)}, unless you pay again.`,
  cancelled: (until: number) => `Your plan is cancelled. It is paid until the end of ${lastDay(until)}.`,
  noServer: "We can't reach our server. Try again shortly.",
  noProvider: "We can't reach our payment provider. Your plan is unchanged. Try again shortly.",
  noPayments: "No payments yet.",
  row: (paidAt: number, from: number, until: number) => `${dateOf(paidAt)}: ₹1,299.00, for ${dateOf(from)} to ${lastDay(until)}`,
} as const;

/** Signs a new person in, on its empty home: its address and id. */
async function signedIn(page: Page) {
  const person = newIdentity("email");
  await signInAs(page, person);
  const id = await accountIdOf(page);
  await openApp(page, "/", { account: id });
  return { ...person, id };
}

/** Pays a subscription for the period from `start` to `until`, through the stand-in, and reloads the app as paid. */
async function paidFor(page: Page, start: number, until: number, renewals: Parameters<typeof subscribedAs>[2] = []) {
  const subscription = await subscribedAs(page, { start, end: until }, renewals);
  await page.reload();
  await expect(accountButton(page)).toBeVisible();
  return subscription;
}

const yourPlan = (page: Page) => page.getByRole("dialog", { name: "Your plan" });
const cancelQuestion = (page: Page) => page.getByRole("dialog", { name: "Cancel your plan?" });

/** Opens "Your plan" from the account menu, and waits for its payments to be read. */
async function openYourPlan(page: Page) {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Manage plan" }).click();
  await expect(yourPlan(page).getByRole("heading", { name: "Payments" }).or(yourPlan(page).getByRole("alert"))).toBeVisible();
}

/** The panel's sentence for the plan's state, which also describes the dialog. */
const stateIn = (page: Page) => yourPlan(page).locator("p").first();

/** The payments listed, as their words. */
const rowsIn = (page: Page) => yourPlan(page).getByRole("listitem");

/** The account's paid-until, as `account show` prints it: seconds since 1970. */
function paidUntilOf(email: string): number {
  const at = /^Paid until: (\S+ \S+) UTC/m.exec(account("show", email))?.[1];
  if (at === undefined) throw new Error(`No paid-until for ${email}`);
  return Date.parse(`${at.replace(" ", "T")}Z`) / 1000;
}

test("journey 8: Your plan says the plan renews, and Change how you pay opens Razorpay's page for the subscription in a new tab, with no referrer, leaving the app as it was", async ({ page }) => {
  await signedIn(page);
  const until = secondsNow() + 20 * day;
  const subscription = await paidFor(page, until - 30 * day, until);

  await openYourPlan(page);

  await expect(stateIn(page)).toHaveText(sentences.renews(until));
  await expect(yourPlan(page)).toHaveAccessibleDescription(sentences.renews(until));
  await expect(yourPlan(page).getByRole("link", { name: "Pay for the plan" })).toHaveCount(0);
  const change = yourPlan(page).getByRole("link", { name: "Change how you pay" });
  await expect(change).toHaveAttribute("target", "_blank");
  await expect(change).toHaveAttribute("rel", "noopener noreferrer");
  await expect(change).toHaveAccessibleDescription("Opens in a new tab");
  const appAddress = page.url();

  const [razorpayTab] = await Promise.all([page.context().waitForEvent("page"), change.click()]);

  await expect(razorpayTab.getByRole("button", { name: "Update Payment Method" })).toBeVisible();
  expect(razorpayTab.url()).toBe(`${razorpayPagesOrigin}/subscriptions/${subscription}`);
  expect(await razorpayTab.evaluate(() => document.referrer)).toBe("");
  expect(page.url()).toBe(appAddress);
  await expect(yourPlan(page)).toBeVisible();
});

test("journey 9: cancelling asks first, cancels at once in Razorpay with the unpaid invoices, keeps paid time, says so, and Your plan then offers Pay for the plan; the plan's end shows with the browser's clock moved", async ({ page }) => {
  await page.clock.install();
  const person = await signedIn(page);
  const until = secondsNow() + 20 * day;
  const subscription = await paidFor(page, until - 30 * day, until);
  // The next period's invoice, issued with its dates before it is charged (E13).
  await razorpay.issue(subscription, { start: until, end: until + 30 * day });
  await openYourPlan(page);
  const cancel = yourPlan(page).getByRole("button", { name: "Cancel plan" });

  // "Keep plan" changes nothing, and gives focus back.
  await cancel.click();
  await expect(cancelQuestion(page).getByRole("paragraph")).toHaveText(sentences.question(until));
  await expect(cancelQuestion(page).getByRole("button", { name: "Keep plan" })).toBeFocused();
  await cancelQuestion(page).getByRole("button", { name: "Keep plan" }).click();
  await expect(cancelQuestion(page)).toHaveCount(0);
  await expect(cancel).toBeFocused();
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active"]);

  await cancel.click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();

  await expect(yourPlan(page)).toHaveCount(0);
  await expect(messageText(page, "Your plan is cancelled.")).toHaveText(sentences.cancelled(until));
  await expect(accountButton(page)).toBeFocused();
  expect(await razorpay.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["cancelled"]);
  expect(paidUntilOf(person.email)).toBe(until);

  await openYourPlan(page);
  await expect(stateIn(page)).toHaveText(sentences.ends(until));
  await expect(yourPlan(page).getByRole("link", { name: "Pay for the plan" })).toBeVisible();
  await expect(yourPlan(page).getByText(paymentSentences.rupeesOnly)).toBeVisible();
  await expect(yourPlan(page).getByRole("link", { name: "Change how you pay" })).toHaveCount(0);
  await expect(yourPlan(page).getByRole("button", { name: "Cancel plan" })).toHaveCount(0);
  await yourPlan(page).getByRole("button", { name: "Close" }).click();

  // From 7 days before paid-until, the plan's end shows beside where files are added (S3).
  const ends = page.getByText(sentences.ends(until), { exact: true });
  await expect(ends).toHaveCount(0);
  await page.clock.fastForward((until - 7 * day - secondsNow() + 60) * 1000);
  await expect(ends).toBeVisible();
});

test("a cancel Razorpay does not answer says so in Your plan, and the plan is unchanged", async ({ page }) => {
  const person = await signedIn(page);
  const until = secondsNow() + 20 * day;
  const subscription = await paidFor(page, until - 30 * day, until);
  await openYourPlan(page);
  await razorpay.tooMany(3, "0");

  await yourPlan(page).getByRole("button", { name: "Cancel plan" }).click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();

  await expect(yourPlan(page).getByRole("alert")).toHaveText(sentences.noProvider);
  await expect(stateIn(page)).toHaveText(sentences.renews(until));
  await expect(messageWith(page, "Your plan is cancelled.")).toHaveCount(0);
  expect(await razorpay.subscription(subscription)).toMatchObject({ status: "active" });
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active"]);
});

test("paying again after a cancel, before paid-until: the new subscription starts at paid-until, Razorpay's page takes only ₹5, and the app says the plan is paid and renews", async ({ page }) => {
  const person = await signedIn(page);
  const until = secondsNow() + 20 * day;
  const old = await paidFor(page, until - 30 * day, until);
  await openYourPlan(page);
  await yourPlan(page).getByRole("button", { name: "Cancel plan" }).click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();
  await expect(messageWith(page, "Your plan is cancelled.")).toBeVisible();
  await openYourPlan(page);

  await yourPlan(page).getByRole("link", { name: "Pay for the plan" }).click();
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  await expect(page.getByText("Amount payable is ₹5")).toBeVisible();
  await page.getByRole("button", { name: "Pay", exact: true }).click();

  await expect(messageText(page, "Your payment went through.")).toHaveText(paymentSentences.wentThrough(until));
  const [again, cancelled] = subscriptionsOf(person.email);
  expect(again?.id).not.toBe(old);
  expect([again?.status, cancelled?.status]).toEqual(["authenticated", "cancelled"]);
  expect(await razorpay.subscription(again?.id ?? "")).toMatchObject({ status: "authenticated", invoices: [], authorised: true });
  expect(paidUntilOf(person.email)).toBe(until);
  await openYourPlan(page);
  await expect(stateIn(page)).toHaveText(sentences.renews(until));
  await expect(yourPlan(page).getByRole("button", { name: "Cancel plan" })).toBeVisible();
  await expect(rowsIn(page)).toHaveCount(1);
});

test("paying again after a cancel once the account has locked: the pay page takes the plan's whole amount, and the app opens as paid until a month from now", async ({ page }) => {
  const person = await signedIn(page);
  const until = secondsNow() + 20 * day;
  await paidFor(page, until - 30 * day, until);
  await openYourPlan(page);
  await yourPlan(page).getByRole("button", { name: "Cancel plan" }).click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();
  await expect(messageWith(page, "Your plan is cancelled.")).toBeVisible();
  // Past the lock date, as the owner's `end` makes it.
  account("end", person.email);
  await page.reload();

  await page.getByRole("link", { name: "Pay for the plan" }).click();
  await page.waitForURL((url) => url.origin === razorpayPagesOrigin);
  await expect(page.getByText("Amount payable is ₹1,299")).toBeVisible();
  await page.getByRole("button", { name: "Pay", exact: true }).click();

  await expect(messageWith(page, "Your payment went through.")).toBeVisible();
  expect(paidUntilOf(person.email)).toBeGreaterThan(secondsNow() + 27 * day);
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active", "cancelled"]);
});

test("the payments, newest first, each with the day paid, the amount, the period and its invoice; a refunded one says so; Invoice opens Razorpay's page for it in a new tab, only for its own account", async ({ page, context }) => {
  const person = await signedIn(page);
  const start = secondsNow() - 31 * day;
  const subscription = await subscribedAs(page, { start, end: start + 30 * day }, [{ start: start + 30 * day, end: start + 60 * day, paid: true }]);
  await razorpay.refund(subscription);
  account("sync", person.email);
  await page.reload();
  const [renewal, first] = await razorpay.invoices(subscription);

  await openYourPlan(page);

  // Both were paid today, in the stand-in's time.
  await expect(rowsIn(page)).toHaveText([`${sentences.row(secondsNow(), start + 30 * day, start + 60 * day)} Refunded Invoice`, `${sentences.row(secondsNow(), start, start + 30 * day)} Invoice`]);
  const invoice = rowsIn(page).nth(1).getByRole("link", { name: "Invoice" });
  await expect(invoice).toHaveAttribute("target", "_blank");
  await expect(invoice).toHaveAttribute("rel", "noopener noreferrer");
  await expect(invoice).toHaveAccessibleDescription("Opens in a new tab");

  const [invoiceTab] = await Promise.all([context.waitForEvent("page"), invoice.click()]);
  await expect(invoiceTab.getByText(`Invoice ID: ${first}`)).toBeVisible();
  expect(invoiceTab.url()).toBe(`${razorpayPagesOrigin}/invoices/${first}`);
  expect(await invoiceTab.evaluate(() => document.referrer)).toBe("");

  // Another account is sent back to the app.
  await invoiceTab.close();
  await signInAs(page, newIdentity("email"));
  const elsewhere = await page.request.get(`/api/v1/billing/invoice/${renewal}`, { maxRedirects: 0 });
  expect([elsewhere.status(), elsewhere.headers().location]).toEqual([302, "/"]);
});

test("a grant with no subscription: Your plan shows its end, Pay for the plan with what one pays in, and no payments yet", async ({ page }) => {
  const person = await signedIn(page);
  const end = new Date(Date.now() + 40 * day * 1000).toISOString().slice(0, 10);
  const until = Date.parse(`${end}T23:59:59Z`) / 1000;
  account("grant", person.email, "--until", end, "--note", "pilot", "--yes");
  await page.reload();

  await openYourPlan(page);

  await expect(stateIn(page)).toHaveText(`Your plan is paid until the end of ${dateOf(until)}. You lose access to your projects 7 days after the plan ends.`);
  await expect(yourPlan(page).getByRole("link", { name: "Pay for the plan" })).toBeVisible();
  await expect(yourPlan(page).getByText(paymentSentences.rupeesOnly)).toBeVisible();
  await expect(yourPlan(page).getByText(sentences.noPayments, { exact: true })).toBeVisible();
  await expect(rowsIn(page)).toHaveCount(0);
});

test("a failed charge: Your plan says the last payment failed, with the lock date, and offers Change how you pay and Cancel plan", async ({ page }) => {
  await signedIn(page);
  const until = secondsNow() - day;
  await paidFor(page, until - 30 * day, until, [{ start: until, end: until + 30 * day, paid: false }]);

  await openYourPlan(page);

  await expect(stateIn(page)).toHaveText(sentences.failed(until));
  await expect(yourPlan(page).getByRole("link", { name: "Change how you pay" })).toBeVisible();
  await expect(yourPlan(page).getByRole("button", { name: "Cancel plan" })).toBeVisible();
  await expect(rowsIn(page)).toHaveCount(1);
});

test("with our server not answering, Your plan says so in place of the actions and payments, and still closes", async ({ page }) => {
  await signedIn(page);
  const until = secondsNow() + 20 * day;
  await paidFor(page, until - 30 * day, until);
  await page.route("**/api/v1/billing/plan", (route) => route.abort("connectionrefused"));

  await openYourPlan(page);

  await expect(yourPlan(page).getByRole("alert")).toHaveText(sentences.noServer);
  await expect(stateIn(page)).toHaveText(sentences.renews(until));
  await expect(yourPlan(page).getByRole("heading", { name: "Payments" })).toHaveCount(0);
  await expect(yourPlan(page).getByRole("button", { name: "Cancel plan" })).toHaveCount(0);
  await yourPlan(page).getByRole("button", { name: "Close" }).click();
  await expect(yourPlan(page)).toHaveCount(0);
});

test("a cancel our server does not answer says so in Your plan; a session that ended while it was open goes to the sign-in page", async ({ page }) => {
  const person = await signedIn(page);
  const until = secondsNow() + 20 * day;
  await paidFor(page, until - 30 * day, until);
  await openYourPlan(page);
  await page.route("**/api/v1/billing/cancel", (route) => route.abort("connectionrefused"));

  await yourPlan(page).getByRole("button", { name: "Cancel plan" }).click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();

  await expect(yourPlan(page).getByRole("alert")).toHaveText(sentences.noServer);
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active"]);

  // The session ends while the panel is open: the cancel is turned away, and the gate checks in.
  await page.unroute("**/api/v1/billing/cancel");
  await page.context().clearCookies();
  await yourPlan(page).getByRole("button", { name: "Cancel plan" }).click();
  await cancelQuestion(page).getByRole("button", { name: "Cancel plan" }).click();

  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  expect(subscriptionsOf(person.email).map(({ status }) => status)).toEqual(["active"]);
});

test("by keyboard alone: Your plan opens from the menu, keeps focus inside, closes with Escape, and gives focus back to the account button; it shows no key hints", async ({ page }) => {
  await signedIn(page);
  const until = secondsNow() + 20 * day;
  await paidFor(page, until - 30 * day, until);
  await accountButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Manage plan" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(yourPlan(page).getByRole("heading", { name: "Payments" })).toBeVisible();

  const close = yourPlan(page).getByRole("button", { name: "Close" });
  await expect(close).toBeFocused();
  const visited: string[] = [];
  for (let presses = 0; presses < 4; presses += 1) {
    await page.keyboard.press("Tab");
    visited.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""));
  }
  expect(visited).toEqual(["Change how you pay", "Cancel plan", "Invoice", "Close"]);
  await page.keyboard.press("Shift+Tab");
  await expect(yourPlan(page).getByRole("link", { name: "Invoice" })).toBeFocused();
  await expect(yourPlan(page)).not.toContainText(/Esc|press|key/i);

  await page.keyboard.press("Escape");

  await expect(yourPlan(page)).toHaveCount(0);
  await expect(accountButton(page)).toBeFocused();
});
