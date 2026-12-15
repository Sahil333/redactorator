import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountFor } from "./identity";
import { cancelAtOnce, hasPaidInvoice, inAccountQueue, liveSubscriptionsOf, startSweeping, storedSubscriptions, storeSubscription, sweepAccounts, syncAccount } from "./paidTime";
import { day, paidUntil, secondsNow, stateOf } from "./plan";
import { razorpayClient, RazorpayRefused, RazorpayUnavailable, type RazorpayClient } from "./razorpay";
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
  logged = [];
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

/** The server's log, as the syncs of a test wrote it. */
let logged: string[] = [];
const log = (line: string) => void logged.push(line);
const sync = (at = now, options = {}) => syncAccount(db, razorpay, accountId, at, { log, ...options });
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

test("a paid invoice with no billing_end writes no row; it is normal in the seconds after paying, and reported once for the owner only when still missing 10 minutes after", async () => {
  const subscription = await paidFor(now, now + 30 * day);
  const paidAt = (await razorpay.invoicesOf(subscription)).find(({ status }) => status === "paid")?.paidAt ?? now;
  const withoutPeriod: RazorpayClient = {
    ...razorpay,
    invoicesOf: async (id) => (await razorpay.invoicesOf(id)).map((invoice) => ({ ...invoice, billingEnd: undefined })),
  };

  await syncAccount(db, withoutPeriod, accountId, paidAt + 5, { log });
  expect(eventsOf("razorpay")).toEqual([]);

  await syncAccount(db, withoutPeriod, accountId, paidAt + 10 * 60, { log });
  await syncAccount(db, withoutPeriod, accountId, paidAt + 20 * 60, { log });

  expect(hasPaidInvoice(db, subscription)).toBe(false);
  expect(eventsOf("razorpay")).toEqual([{ at: paidAt + 10 * 60, kind: "razorpay", detail: '{"type":"invoice-without-period"}' }]);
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

test("cancelAtOnce counts as done a cancel Razorpay refuses for a subscription still read `created` after its link expired, since it can no longer be paid; one with time left is not", async () => {
  const subscription = await made();
  const refusing: RazorpayClient = {
    ...razorpay,
    cancelSubscription: async () => {
      throw new RazorpayRefused(400, "Subscription is not cancellable in created status.");
    },
  };

  await expect(cancelAtOnce(db, refusing, accountId, subscription, now)).rejects.toBeInstanceOf(RazorpayRefused);
  await cancelAtOnce(db, refusing, accountId, subscription, now + 3601);

  expect(await controls.subscription(subscription)).toMatchObject({ invoices: ["cancelled"] });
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

/** Signs up another account and makes it the one the helpers above work on; its id. */
function another(email: string): string {
  const account = accountFor(db, { subject: `email|${email}`, email, proven: true, method: "email" }, now);
  if (account === "unproven") throw new Error("not made");
  accountId = account.id;
  return account.id;
}

/** Waits for every task queued for the account so far, the settling timer's sync among them. */
const queueDone = (id = accountId) => inAccountQueue(id, async () => undefined);

/** Runs `during` with `setTimeout` faked, time still passing on its own, so a test can bring the settling timer forward. */
async function withSettlingTimer(during: () => Promise<void>): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  try {
    await during();
  } finally {
    vi.useRealTimers();
  }
}

const sevenMinutes = 7 * 60 * 1000;

test("journey 5: a renewal whose charge is still settling is not a failure; 7 minutes later the server syncs again by itself, and paid-until moves to the new invoice's billing_end", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await withSettlingTimer(async () => {
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true, settlesIn: 3600 });

    await sync();
    // A second sync while it settles keeps the one timer the account has.
    await sync(now + 60);
    expect(paidUntil(db, accountId)).toBe(now - day);
    expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });

    await controls.settle(subscription);
    const reads = (await controls.calls()).length;
    await vi.advanceTimersByTimeAsync(sevenMinutes);
    await queueDone();

    expect(paidUntil(db, accountId)).toBe(now + 29 * day);
    expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });
    expect((await controls.calls()).slice(reads).filter((call) => call === `GET /v1/subscriptions/${subscription}`)).toHaveLength(1);
  });
});

test("the settling timer reads an account at most 3 times in a row while its charge stays `created`, and another trigger may start a new run of 3", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await withSettlingTimer(async () => {
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true, settlesIn: 24 * 60 * 60 });
    const start = (await controls.calls()).length;
    const reads = async () => (await controls.calls()).slice(start).filter((call) => call === `GET /v1/subscriptions/${subscription}`).length;
    const sevenMinutesOn = async (times: number) => {
      for (let each = 0; each < times; each += 1) {
        await vi.advanceTimersByTimeAsync(sevenMinutes);
        await queueDone();
      }
    };

    await sync();
    await sevenMinutesOn(5);
    expect(await reads()).toBe(1 + 3);

    await sync(now + 60 * 60);
    await sevenMinutesOn(5);
    expect(await reads()).toBe(1 + 3 + 1 + 3);
    expect(paidUntil(db, accountId)).toBe(now - day);
  });
});

test("a sync of the settling timer that fails writes one line to the server's log", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await withSettlingTimer(async () => {
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true, settlesIn: 24 * 60 * 60 });
    await sync();
    await controls.tooMany(3, "0");

    await vi.advanceTimersByTimeAsync(sevenMinutes);
    await queueDone();

    expect(logged).toEqual([expect.stringMatching(new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\S+ settling: ${accountId} not synced: Razorpay answered 429 to GET /v1/subscriptions/${subscription}$`))]);
  });
});

test("a renewal's charge that settles as failed is marked failed by the sync 7 minutes later", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await withSettlingTimer(async () => {
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false, settlesIn: 3600 });
    await sync();
    expect(accountRow()?.charge_failed_at).toBeNull();

    await controls.settle(subscription);
    await vi.advanceTimersByTimeAsync(sevenMinutes);
    await queueDone();

    expect(accountRow()?.charge_failed_at).toBe(now + 7 * 60);
    expect(paidUntil(db, accountId)).toBe(now - day);
  });
});

test("journey 6: through the 7 days after a failed renewal the subscription is left live; from the lock date the sync cancels it at once, with its unpaid invoices, and the account is lapsed", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });
  const lock = now - day + 7 * day;

  await sync(lock);
  expect(stateOf(db, accountId, lock)).toBe("paid");
  expect(await controls.subscription(subscription)).toMatchObject({ status: "active", invoices: ["issued", "paid"] });

  await sync(lock + 1);
  expect(stateOf(db, accountId, lock + 1)).toBe("lapsed");
  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(storedSubscriptions(db, accountId)[0]?.status).toBe("cancelled");
  expect(liveSubscriptionsOf(db, accountId)).toEqual([]);
  expect(eventsOf("cancelled")).toEqual([{ at: lock + 1, kind: "cancelled", detail: '{"why":"lapsed"}' }]);

  // Nothing is left to cancel.
  await sync(lock + 60);
  expect(eventsOf("cancelled")).toHaveLength(1);
});

test("a renewal paid during the 7 days moves paid-until and clears the failure, and nothing is cancelled", async () => {
  const subscription = await paidFor(now - 30 * day, now - 5 * day);
  await controls.renew(subscription, { start: now - 5 * day, end: now + 25 * day, paid: false });
  await sync();
  expect(accountRow()?.charge_failed_at).toBe(now);

  // Razorpay's own retry, on the next day.
  await controls.renew(subscription, { start: now - 5 * day, end: now + 25 * day, paid: true });
  await sync(now + day);

  expect(paidUntil(db, accountId)).toBe(now + 25 * day);
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });
  expect(await controls.subscription(subscription)).toMatchObject({ status: "active" });
  expect(eventsOf("cancelled")).toEqual([]);
});

test("a payment that lands at the moment of the lapse cancel is written like any other at the next sync: paid to that period's end, with nothing live, so it will not renew", async () => {
  const subscription = await paidFor(now - 38 * day, now - 8 * day);
  await controls.renew(subscription, { start: now - 8 * day, end: now + 22 * day, paid: true, settlesIn: 3600 });
  // The charge settles while the server asks Razorpay to cancel.
  const landing: RazorpayClient = {
    ...razorpay,
    cancelSubscription: async (id) => {
      await controls.settle(id);
      return razorpay.cancelSubscription(id);
    },
  };

  await syncAccount(db, landing, accountId, now, { log });
  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["paid", "paid"] });
  expect(stateOf(db, accountId, now)).toBe("lapsed");

  await sync(now + 60);
  expect(paidUntil(db, accountId)).toBe(now + 22 * day);
  expect(stateOf(db, accountId, now + 60)).toBe("paid");
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 1 });
  expect(eventsOf("cancelled")).toHaveLength(1);
});

test("G6: of two live subscriptions the later made is cancelled at once as a duplicate, its paid time kept for the owner to refund, and the earliest renews", async () => {
  const first = await paidFor(now - 2 * day, now + 28 * day);
  const second = await paidFor(now, now + 30 * day);

  await sync();

  expect(await controls.subscription(second)).toMatchObject({ status: "cancelled", invoices: ["paid"] });
  expect(await controls.subscription(first)).toMatchObject({ status: "active" });
  expect(liveSubscriptionsOf(db, accountId).map(({ id }) => id)).toEqual([first]);
  expect(eventsOf("cancelled")).toEqual([{ at: now, kind: "cancelled", detail: '{"why":"duplicate"}' }]);
  expect(paidUntil(db, accountId)).toBe(now + 30 * day);
  expect(accountRow()?.will_not_renew).toBe(0);
});

test("a lapsed account paying again keeps the subscription it is paying while its checkout is in progress, even once Razorpay reads it live before its invoice is paid; past the checkout's 75 minutes it is cancelled", async () => {
  await liveFor(now - 38 * day, now - 30 * day);
  await sync();
  const paying = await made();
  await controls.setStatus(paying, "authenticated");

  await sync();
  expect(stateOf(db, accountId, now)).toBe("lapsed");
  expect(await controls.subscription(paying)).toMatchObject({ status: "authenticated", invoices: ["issued"] });

  await sync(now + 75 * 60 + 1);
  expect(await controls.subscription(paying)).toMatchObject({ status: "cancelled", invoices: ["cancelled"] });
});

test("a duplicate whose cancel Razorpay refuses, as in the seconds after its first payment, does not fail the sync; the next sync cancels it", async () => {
  await paidFor(now - 2 * day, now + 28 * day);
  const second = await paidFor(now, now + 30 * day);
  const busy: RazorpayClient = {
    ...razorpay,
    cancelSubscription: async () => {
      throw new RazorpayRefused(400, "Request failed because another subscription operation is in progress");
    },
  };

  await syncAccount(db, busy, accountId, now, { log });
  expect(await controls.subscription(second)).toMatchObject({ status: "active" });
  expect(paidUntil(db, accountId)).toBe(now + 30 * day);
  expect(eventsOf("cancelled")).toEqual([]);

  await sync(now + 60);
  expect(await controls.subscription(second)).toMatchObject({ status: "cancelled" });
  expect(eventsOf("cancelled")).toHaveLength(1);
});

test("an ended subscription's unpaid invoices are cancelled by the sync; one Razorpay does not answer for is cancelled at the next", async () => {
  const subscription = await made();
  // Razorpay expired it, or it was cancelled in the dashboard, with its invoice still issued.
  await controls.setStatus(subscription, "expired");
  let failing = true;
  const flaky: RazorpayClient = {
    ...razorpay,
    cancelInvoice: async (id) => {
      if (!failing) return razorpay.cancelInvoice(id);
      failing = false;
      throw new RazorpayUnavailable("no answer");
    },
  };

  await expect(syncAccount(db, flaky, accountId, now, { log })).rejects.toBeInstanceOf(RazorpayUnavailable);
  expect(await controls.subscription(subscription)).toMatchObject({ invoices: ["issued"] });
  expect(storedSubscriptions(db, accountId)[0]?.status).toBe("expired");

  await syncAccount(db, flaky, accountId, now + 60, { log });
  expect(await controls.subscription(subscription)).toMatchObject({ status: "expired", invoices: ["cancelled"] });
});

test("`pending` and `halted` neither lock nor unlock: before paid-until the account stays paid with no warning, after it they warn, a paid renewal still moves paid-until, and past the lock date it is lapsed", async () => {
  const subscription = await paidFor(now - 20 * day, now + 10 * day);
  await controls.setStatus(subscription, "halted");
  await sync();
  expect(stateOf(db, accountId, now)).toBe("paid");
  expect(accountRow()).toEqual({ charge_failed_at: null, will_not_renew: 0 });

  await controls.setStatus(subscription, "pending");
  await sync(now + 11 * day);
  expect(stateOf(db, accountId, now + 11 * day)).toBe("paid");
  expect(accountRow()?.charge_failed_at).toBe(now + 11 * day);

  await controls.renew(subscription, { start: now + 10 * day, end: now + 40 * day, paid: true });
  await sync(now + 12 * day);
  expect(paidUntil(db, accountId)).toBe(now + 40 * day);
  expect(accountRow()?.charge_failed_at).toBeNull();

  await sync(now + 47 * day + 1);
  expect(stateOf(db, accountId, now + 47 * day + 1)).toBe("lapsed");
  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled" });
});

test("a stored subscription Razorpay does not recognise fails the sync, writes nothing, and is not counted as ended", async () => {
  const subscription = await paidFor(now - 30 * day, now - day);
  await sync();
  db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000000', ?, ?, 'active', ?)").run(accountId, planId, now + 1);

  await expect(sync(now + 60)).rejects.toBeInstanceOf(RazorpayRefused);

  expect(storedSubscriptions(db, accountId).map(({ id, status }) => ({ id, status }))).toEqual([
    { id: "sub_Unknown0000000", status: "active" },
    { id: subscription, status: "active" },
  ]);
  expect(liveSubscriptionsOf(db, accountId)).toHaveLength(2);
});

/** A subscription paid for the period from `start` to `end`, which the server has read as live, as the return reads it, at the period's start. */
async function liveFor(start: number, end: number): Promise<string> {
  const id = await paidFor(start, end);
  await sync(start);
  return id;
}

/** The subscriptions the stand-in was asked to read since `from` calls, sorted. */
const readSince = async (from: number) =>
  (await controls.calls())
    .slice(from)
    .flatMap((call) => /^GET \/v1\/subscriptions\/(sub_\w+)$/.exec(call)?.[1] ?? [])
    .toSorted();

test("G7: the sweep syncs each account with a live subscription and no paid-until or one that has passed, or with a subscription not yet paid, and leaves the rest", async () => {
  const renewing = another("renewing@example.com");
  const renewed = await liveFor(now - 30 * day, now - day);
  await controls.renew(renewed, { start: now - day, end: now + 29 * day, paid: true });
  const lapsing = another("lapsing@example.com");
  const lapsed = await liveFor(now - 38 * day, now - 8 * day);
  another("authorised@example.com");
  const authorised = await made();
  await controls.setStatus(authorised, "authenticated");
  await sync();
  another("current@example.com");
  await liveFor(now - day, now + 29 * day);
  another("unpaid@example.com");
  const unpaid = await made();
  another("ended@example.com");
  const ended = await liveFor(now - 30 * day, now - day);
  await cancelAtOnce(db, razorpay, accountId, ended, now);
  const before = (await controls.calls()).length;

  await sweepAccounts(db, razorpay, now, log);

  expect(await readSince(before)).toEqual([authorised, lapsed, renewed, unpaid].toSorted());
  expect(logged).toEqual([]);
  expect(paidUntil(db, renewing)).toBe(now + 29 * day);
  expect(await controls.subscription(lapsed)).toMatchObject({ status: "cancelled" });
  expect(stateOf(db, lapsing, now)).toBe("lapsed");
});

test("the sweep reads each account with an unfinished subscription, whatever its age: one paid with no return and no event makes the account paid, one Razorpay has expired is read once and then left, and one whose read fails is logged at every pass", async () => {
  const closedTab = another("closed-tab@example.com");
  const paidUnseen = await made();
  // Paid on Razorpay's page, and the tab closed before Razorpay sent it back.
  await controls.pay(paidUnseen);
  const abandoning = another("abandoned@example.com");
  const abandoned = await made();
  await controls.setStatus(abandoned, "expired");
  const unknown = another("unknown-checkout@example.com");
  db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000000', ?, ?, 'created', ?)").run(unknown, planId, now);
  // Hours after the checkouts, when the check-in would no longer find them.
  const later = now + 3 * 60 * 60;
  const before = (await controls.calls()).length;

  await sweepAccounts(db, razorpay, later, log);

  expect(await readSince(before)).toEqual([abandoned, paidUnseen, "sub_Unknown0000000"].toSorted());
  expect(stateOf(db, closedTab, later)).toBe("paid");
  expect(storedSubscriptions(db, abandoning)).toMatchObject([{ status: "expired" }]);
  expect(logged).toEqual([expect.stringMatching(new RegExp(`^\\S+ sweep: ${unknown} not synced: Razorpay refused \\(400\\): The id provided does not exist$`))]);

  const next = (await controls.calls()).length;
  await sweepAccounts(db, razorpay, later + 60 * 60, log);
  expect(await readSince(next)).toEqual(["sub_Unknown0000000"]);
  expect(logged).toHaveLength(2);
});

test("an unfinished subscription the sweep finds paid, on an account that has meanwhile paid through another, has its period written like any other, and the later made is cancelled as a duplicate", async () => {
  const abandoned = await made();
  const paidAgain = await liveFor(now, now + 30 * day);
  await controls.pay(abandoned, { start: now - 60, end: now + 30 * day - 60 });

  await sweepAccounts(db, razorpay, now + 2 * 60 * 60, log);

  expect(rowsOf().map(({ subscription }) => subscription)).toEqual([abandoned, paidAgain]);
  expect(await controls.subscription(abandoned)).toMatchObject({ status: "active" });
  expect(await controls.subscription(paidAgain)).toMatchObject({ status: "cancelled", invoices: ["paid"] });
  expect(eventsOf("cancelled")).toEqual([{ at: now + 2 * 60 * 60, kind: "cancelled", detail: '{"why":"duplicate"}' }]);
  expect(paidUntil(db, accountId)).toBe(now + 30 * day);
});

/** Two accounts whose renewal is paid in Razorpay and not yet read by the server; their ids. */
async function renewedUnread(): Promise<readonly string[]> {
  const ids = [];
  for (const email of ["first@example.com", "second@example.com"]) {
    ids.push(another(email));
    const subscription = await liveFor(now - 30 * day, now - day);
    await controls.renew(subscription, { start: now - day, end: now + 29 * day, paid: true });
  }
  return ids;
}

test("G7: an account whose stored subscription Razorpay does not recognise fails its sync at every pass, logged each time, and the sweep goes on to the others", async () => {
  const unknown = another("unknown@example.com");
  db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000000', ?, ?, 'active', ?)").run(unknown, planId, now);
  const others = await renewedUnread();

  await sweepAccounts(db, razorpay, now, log);
  await sweepAccounts(db, razorpay, now + 60, log);

  expect(others.map((id) => paidUntil(db, id))).toEqual([now + 29 * day, now + 29 * day]);
  expect(logged).toHaveLength(2);
  for (const line of logged) expect(line).toMatch(new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\S+ sweep: ${unknown} not synced: Razorpay refused \\(400\\): The id provided does not exist$`));
  expect(storedSubscriptions(db, unknown)).toMatchObject([{ id: "sub_Unknown0000000", status: "active" }]);
});

test("G7: when Razorpay does not answer for one account the sweep logs it and syncs the rest; the next pass syncs it", async () => {
  const accounts = await renewedUnread();
  // The first account the pass syncs gets no answer, whichever it is.
  await controls.tooMany(3, "0");

  await sweepAccounts(db, razorpay, now, log);

  expect(logged).toHaveLength(1);
  expect(logged[0]).toMatch(/ sweep: acct-[a-z2-7]{20} not synced: Razorpay answered 429 to GET \/v1\/subscriptions\/sub_\w+$/);
  expect(accounts.map((id) => paidUntil(db, id)).filter((until) => until === now + 29 * day)).toHaveLength(1);

  await sweepAccounts(db, razorpay, now + 60, log);

  expect(accounts.map((id) => paidUntil(db, id))).toEqual([now + 29 * day, now + 29 * day]);
  expect(logged).toHaveLength(1);
});

test("G7: the sweep runs once at start and then hourly, never two passes at once, and stops when asked, a running pass after the account it is syncing", async () => {
  const first = another("held-first@example.com");
  await liveFor(now - 30 * day, now - day);
  const other = another("held-second@example.com");
  await liveFor(now - 30 * day, now - day);
  let release = () => {};
  let held = Promise.resolve();
  const holding: RazorpayClient = {
    ...razorpay,
    subscription: async (id) => {
      await held;
      return razorpay.subscription(id);
    },
  };
  const hour = 60 * 60 * 1000;
  /** The subscriptions read since `from` calls, once every pass that will read has read: a pass reads each of the two accounts once. */
  const readOnceQuiet = async (from: number, expected: number) => {
    await vi.waitFor(async () => expect(await readSince(from)).toHaveLength(expected));
    await queueDone(first);
    await queueDone(other);
    // Long enough for a pass that should not have run, or should have stopped, to read too.
    await new Promise((resolve) => setTimeout(resolve, 200));
    return readSince(from);
  };
  const start = (await controls.calls()).length;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const stop = startSweeping(db, holding, () => now, () => {});
    // A pass at start, with no hour gone by.
    expect(await readOnceQuiet(start, 2)).toHaveLength(2);

    // The hour's pass is held on its first account while the next hour comes: no other pass starts.
    held = new Promise<void>((resolve) => (release = resolve));
    const hourOn = (await controls.calls()).length;
    vi.advanceTimersByTime(hour);
    vi.advanceTimersByTime(hour);
    release();
    expect(await readOnceQuiet(hourOn, 2)).toHaveLength(2);

    // Stopped while the third pass is held on its first account: that account is synced, the other is not, and no pass starts again.
    held = new Promise<void>((resolve) => (release = resolve));
    const stopping = (await controls.calls()).length;
    vi.advanceTimersByTime(hour);
    stop();
    release();
    expect(await readOnceQuiet(stopping, 1)).toHaveLength(1);

    vi.advanceTimersByTime(3 * hour);
    expect(await readOnceQuiet(stopping, 1)).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
