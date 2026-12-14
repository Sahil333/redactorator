import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountFor } from "./identity";
import { cancelAtOnce, hasPaidInvoice, inAccountQueue, liveSubscriptionsOf, storedSubscriptions, storeSubscription, syncAccount } from "./paidTime";
import { day, paidUntil, secondsNow, stateOf } from "./plan";
import { razorpayClient, RazorpayUnavailable, type RazorpayClient } from "./razorpay";
import { razorpayControls, startRazorpayStandIn } from "./standins/razorpay";

const planId = "plan_paid_time";
let standIn: Awaited<ReturnType<typeof startRazorpayStandIn>>;
let razorpay: RazorpayClient;
let controls: ReturnType<typeof razorpayControls>;
let db: Db;
let accountId: string;
const now = secondsNow();

beforeAll(async () => {
  standIn = await startRazorpayStandIn({ keyId: "rzp_test_paid", keySecret: "paid-time-secret", planId, port: 0 });
  razorpay = razorpayClient({ keyId: "rzp_test_paid", keySecret: "paid-time-secret", apiBase: new URL(standIn.base) });
  controls = razorpayControls(standIn.base);
});

afterAll(() => standIn.close());

beforeEach(() => {
  db = openDatabase(":memory:");
  const account = accountFor(db, { subject: "email|1", email: "payer@example.com", proven: true, method: "email" }, now);
  if (account === "unproven") throw new Error("not made");
  accountId = account.id;
});

/** A subscription made and stored for the account, as checkout makes it, not yet paid. */
async function made(): Promise<string> {
  const subscription = await razorpay.createSubscription({ planId, accountId, expireBy: now + 3600 });
  storeSubscription(db, accountId, subscription, now);
  return subscription.id;
}

/** A subscription made, stored and paid for the period from `start` to `end`. */
async function paidFor(start: number, end: number): Promise<string> {
  const id = await made();
  await controls.pay(id, { start, end });
  return id;
}

const sync = (at = now, options = {}) => syncAccount(db, razorpay, accountId, at, options);
const accountRow = () =>
  db.prepare<[string], { readonly charge_failed_at: number | null; readonly will_not_renew: number }>("select charge_failed_at, will_not_renew from accounts where id = ?").get(accountId);
const rowsOf = () => db.prepare<[string], Record<string, unknown>>("select source, paid_until, subscription, period_start, paid_at, amount, currency, refunded_at from entitlements where account_id = ? order by paid_until").all(accountId);
const eventsOf = (kind: string) => recent(db, accountId, 50).filter((event) => event.kind === kind);

test("G5: a paid invoice is an entitlement to its billing_end, with its period's start, when it was paid, its amount and currency, and its subscription; written once however often it is synced", async () => {
  const subscription = await paidFor(now, now + 30 * day);

  await sync();
  await sync();

  expect(rowsOf()).toEqual([{ source: "razorpay", paid_until: now + 30 * day, subscription, period_start: now, paid_at: expect.any(Number), amount: 129_900, currency: "INR", refunded_at: null }]);
  expect(eventsOf("payment")).toEqual([{ at: now, kind: "payment", detail: `{"until":${now + 30 * day}}` }]);
  expect(stateOf(db, accountId, now)).toBe("paid");
  expect(storedSubscriptions(db, accountId)).toEqual([{ id: subscription, status: "active", expireBy: now + 3600, createdAt: now }]);
  expect(eventsOf("subscription")).toEqual([{ at: now, kind: "subscription", detail: '{"status":"active"}' }]);
  expect(hasPaidInvoice(db, subscription)).toBe(true);
});

test("G5: a subscription not yet paid, whose first invoice is issued, buys nothing, and the account stays free", async () => {
  const subscription = await made();

  await sync();

  expect(rowsOf()).toEqual([]);
  expect(stateOf(db, accountId, now)).toBe("free");
  expect(hasPaidInvoice(db, subscription)).toBe(false);
  // A `created` subscription cannot charge, so the plan does not renew.
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 1 });
});

test("G5: a renewal whose charge failed moves the subscription's own dates and issues an invoice with dates, and neither moves paid-until; the failure is marked once paid-until has passed", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });

  await sync(now - 2 * day);
  expect(paidUntil(db, accountId)).toBe(now - day);
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });

  await sync();
  expect(paidUntil(db, accountId)).toBe(now - day);
  expect(accountRow()).toEqual({ charge_failed_at: now, will_not_renew: 0 });
  // A later sync keeps when it was first seen.
  await sync(now + 60);
  expect(accountRow()?.charge_failed_at).toBe(now);
});

test("a paid renewal moves paid-until a period and clears a failed charge", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });
  await sync();
  expect(accountRow()?.charge_failed_at).toBe(now);

  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true });
  await sync(now + 60);

  expect(paidUntil(db, accountId)).toBe(now + 29 * day);
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });
  expect(eventsOf("payment")).toHaveLength(2);
});

test("G5: a full refund ends its period at its start, and the account, having had paid time, does not become free; a partial refund keeps the period", async () => {
  const subscription = await paidFor(now - 3 * day, now + 27 * day);
  await sync();

  await controls.refund(subscription, false);
  await sync(now + 60);
  expect(paidUntil(db, accountId)).toBe(now + 27 * day);

  await controls.refund(subscription, true);
  await sync(now + 120);
  expect(paidUntil(db, accountId)).toBe(now - 3 * day);
  expect(rowsOf()).toMatchObject([{ paid_until: now - 3 * day, refunded_at: now + 120 }]);
  expect(eventsOf("refund")).toEqual([{ at: now + 120, kind: "refund", detail: `{"until":${now - 3 * day}}` }]);
  // Paid until its 7 days after the period's start end, then lapsed: never free again.
  expect(stateOf(db, accountId, now)).toBe("paid");
  expect(stateOf(db, accountId, now + 5 * day)).toBe("lapsed");

  // The refunded row is never read again, nor ended twice.
  await sync(now + 180);
  expect(eventsOf("refund")).toHaveLength(1);
});

test("G5: a refund found on a first sync writes the row and ends it at once", async () => {
  const subscription = await paidFor(now - 10 * day, now + 20 * day);
  await controls.refund(subscription);

  await sync();

  expect(paidUntil(db, accountId)).toBe(now - 10 * day);
  expect(eventsOf("payment")).toHaveLength(1);
  expect(eventsOf("refund")).toHaveLength(1);
});

test("an older period's refund is read only by a thorough sync, as `account sync` runs it", async () => {
  const subscription = await paidFor(now - 60 * day, now - 30 * day);
  await sync();
  await controls.refund(subscription);

  await sync();
  expect(paidUntil(db, accountId)).toBe(now - 30 * day);

  await sync(now, { thorough: true });
  expect(paidUntil(db, accountId)).toBe(now - 60 * day);
});

test("G5: syncing late, or twice in another order of events, gives the same result as syncing at each step", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await sync();
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });
  await sync();
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true });
  await sync();
  const stepByStep = { rows: rowsOf(), account: accountRow(), until: paidUntil(db, accountId) };

  // Another account, the same payments, synced only once at the end.
  const other = accountFor(db, { subject: "email|2", email: "late@example.com", proven: true, method: "email" }, now);
  if (other === "unproven") throw new Error("not made");
  accountId = other.id;
  const late = await paidFor(now - 30 * day, now - day);
  await controls.renew(late, { start: now - day, end: now + 29 * day, paid: false });
  await controls.renew(late, { start: now - day, end: now + 29 * day, paid: true });
  await sync();
  await sync();

  expect({ until: paidUntil(db, accountId), account: accountRow() }).toEqual({ until: stepByStep.until, account: stepByStep.account });
  // Each row as it would be on any account: its subscription and the second it was paid differ.
  const comparable = (rows: readonly Record<string, unknown>[]) => rows.map(({ subscription: _subscription, paid_at: _paidAt, ...row }) => row);
  expect(comparable(rowsOf())).toEqual(comparable(stepByStep.rows));
});

test("G5: a 429 is retried as designed and the sync still writes", async () => {
  await paidFor(now, now + 30 * day);
  await controls.tooMany(2, "0");

  await sync();

  expect(paidUntil(db, accountId)).toBe(now + 30 * day);
});

test("when Razorpay does not answer, the sync writes nothing and says so", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  await controls.tooMany(3, "0");

  await expect(sync()).rejects.toBeInstanceOf(RazorpayUnavailable);

  expect(rowsOf()).toEqual([]);
  expect(storedSubscriptions(db, accountId)[0]?.status).toBe("created");
  await sync();
  expect(hasPaidInvoice(db, subscription)).toBe(true);
});

test("a paid invoice with no billing_end writes no row, and is reported once for the owner", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  const withoutPeriod: RazorpayClient = {
    ...razorpay,
    invoicesOf: async (id) => (await razorpay.invoicesOf(id)).map((invoice) => ({ ...invoice, billingEnd: undefined })),
  };

  await syncAccount(db, withoutPeriod, accountId, now);
  await syncAccount(db, withoutPeriod, accountId, now);

  expect(hasPaidInvoice(db, subscription)).toBe(false);
  expect(eventsOf("razorpay")).toEqual([{ at: now, kind: "razorpay", detail: '{"type":"invoice-without-period"}' }]);
});

test("will_not_renew is 0 while a subscription is live and 1 once none is; paid time stays after a cancel", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  await sync();
  expect(accountRow()?.will_not_renew).toBe(0);

  await cancelAtOnce(db, razorpay, accountId, subscription, now);
  await sync();

  expect(accountRow()?.will_not_renew).toBe(1);
  expect(paidUntil(db, accountId)).toBe(now + 30 * day);
});

test("a subscription Razorpay still reads `created` once its first invoice is paid, as it does for a few seconds, counts as live", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  await controls.setStatus(subscription, "created");

  await sync();

  expect(accountRow()?.will_not_renew).toBe(0);
  expect(liveSubscriptionsOf(db, accountId).map(({ id }) => id)).toEqual([subscription]);
});

test("cancelAtOnce cancels the subscription and its unpaid invoices, writes its status, and counts a subscription already ended as cancelled", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });

  await cancelAtOnce(db, razorpay, accountId, subscription, now);

  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(storedSubscriptions(db, accountId)[0]?.status).toBe("cancelled");
  await cancelAtOnce(db, razorpay, accountId, subscription, now);
  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled" });
});

test("cancelAtOnce cancels a subscription not yet paid, so its link cannot be paid", async () => {
  const subscription = await made();

  await cancelAtOnce(db, razorpay, accountId, subscription, now);

  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled"] });
  await expect(controls.pay(subscription)).rejects.toThrow();
});

test("G12: a subscription keeps its plan, and a row its currency", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  await sync();

  expect(db.prepare("select plan_id from razorpay_subscriptions where id = ?").get(subscription)).toEqual({ plan_id: planId });
  expect(rowsOf()).toMatchObject([{ currency: "INR", amount: 129_900 }]);
});

test("the account's queue runs its tasks one after another, whether the one before succeeded or failed, and other accounts' at once", async () => {
  const order: string[] = [];
  const step = (name: string, ms: number, fails = false) => async () => {
    order.push(`${name} starts`);
    await new Promise((resolve) => setTimeout(resolve, ms));
    order.push(`${name} ends`);
    if (fails) throw new Error(name);
    return name;
  };

  const first = inAccountQueue("acct-a", step("first", 30, true));
  const second = inAccountQueue("acct-a", step("second", 1));
  const other = inAccountQueue("acct-b", step("other", 1));

  await expect(first).rejects.toThrow("first");
  expect(await second).toBe("second");
  expect(await other).toBe("other");
  expect(order).toEqual(["first starts", "other starts", "other ends", "first ends", "second starts", "second ends"]);
});

test("two syncs queued at once give the result of the later read", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });

  const earlier = inAccountQueue(accountId, () => sync());
  const later = inAccountQueue(accountId, async () => {
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true });
    await sync(now + 1);
  });
  await Promise.all([earlier, later]);

  expect(paidUntil(db, accountId)).toBe(now + 29 * day);
  expect(accountRow()?.charge_failed_at).toBeNull();
});
