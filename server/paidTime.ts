import type { Db } from "./db";
import { record } from "./events";
import { accountById } from "./identity";
import { grace, paidUntil, stateOf } from "./plan";
import { isFinal, isLive, isSubscriptionStatus, RazorpayRefused, RazorpayUnavailable, type Invoice, type RazorpayClient, type Subscription, type SubscriptionStatus } from "./razorpay";

// Paid time from Razorpay (docs/designs/payments-razorpay.md, Technical Plan, section 3). One
// function, `syncAccount`, reads the present state of every subscription the server made for an
// account and writes what it finds; nothing else writes paid time from Razorpay. Paid time comes
// only from invoices Razorpay says are paid and whose payment is not fully refunded, never from a
// subscription's own dates, which run ahead of payment (E13).

/** How long a new subscription's pay link lasts (E29). */
export const payLinkLife = 60 * 60;
/** How long Razorpay still read a subscription `created` after its pay link expired (E29). */
const expiryLag = 11 * 60;
/** How long a checkout can stay in progress; the 4 minutes are to spare. */
const checkoutWindow = payLinkLife + expiryLag + 4 * 60;

/** A subscription as the server stores it. */
export interface StoredSubscription {
  readonly id: string;
  readonly status: SubscriptionStatus;
  readonly expireBy: number | undefined;
  readonly createdAt: number;
  /** When it first charges, as Razorpay gave it when it was stored: later than now for one made to start when paid time ends (Q6). */
  readonly startAt: number | undefined;
}

/** The account's subscriptions as last read, newest first. */
export function storedSubscriptions(db: Db, accountId: string): readonly StoredSubscription[] {
  return db
    .prepare<[string], { readonly id: string; readonly status: string; readonly expire_by: number | null; readonly created_at: number; readonly start_at: number | null }>(
      "select id, status, expire_by, created_at, start_at from razorpay_subscriptions where account_id = ? order by created_at desc, rowid desc",
    )
    .all(accountId)
    .flatMap(({ id, status, expire_by, created_at, start_at }) =>
      isSubscriptionStatus(status) ? [{ id, status, expireBy: expire_by ?? undefined, createdAt: created_at, startAt: start_at ?? undefined }] : [],
    );
}

/**
 * The account's stored subscriptions not known to have ended, newest first: one with a status this
 * release does not know included, so the owner's commands read and cancel every one that might still charge.
 */
export const openSubscriptionIds = (db: Db, accountId: string): readonly string[] =>
  db
    .prepare<[string], { readonly id: string; readonly status: string }>("select id, status from razorpay_subscriptions where account_id = ? order by created_at desc, rowid desc")
    .all(accountId)
    .filter(({ status }) => !isSubscriptionStatus(status) || !isFinal(status))
    .map(({ id }) => id);

/** Every subscription stored for the account, a status this release does not know included, newest first. */
export const storedSubscriptionIds = (db: Db, accountId: string): readonly string[] =>
  db
    .prepare<[string], { readonly id: string }>("select id from razorpay_subscriptions where account_id = ? order by created_at desc, rowid desc")
    .all(accountId)
    .map(({ id }) => id);

/** The account a stored subscription belongs to; undefined for one the server does not have. */
export const accountOfSubscription = (db: Db, subscriptionId: string): string | undefined =>
  db.prepare<[string], { readonly account: string }>("select account_id as account from razorpay_subscriptions where id = ?").get(subscriptionId)?.account;

/** Stores a subscription for the account, made at `madeAt`, before the person is sent to pay it; storing it again changes nothing. */
export function storeSubscription(db: Db, accountId: string, subscription: Subscription, madeAt: number): void {
  db.prepare("insert or ignore into razorpay_subscriptions (id, account_id, plan_id, status, expire_by, created_at, start_at) values (?, ?, ?, ?, ?, ?, ?)").run(
    subscription.id,
    accountId,
    subscription.planId,
    subscription.status,
    subscription.expireBy ?? null,
    madeAt,
    subscription.startAt ?? null,
  );
}

/** Writes a subscription's status as read at `now`, with an event when it changed. */
function writeStatus(db: Db, accountId: string, subscriptionId: string, status: SubscriptionStatus, now: number): void {
  const before = db.prepare<[string], { readonly status: string }>("select status from razorpay_subscriptions where id = ?").get(subscriptionId)?.status;
  db.prepare("update razorpay_subscriptions set status = ?, read_at = ? where id = ?").run(status, now, subscriptionId);
  if (before !== undefined && before !== status) record(db, accountId, now, "subscription", { status });
}

/** Whether a paid invoice of the subscription has bought paid time: a row for it, refunded or not. */
export const hasPaidInvoice = (db: Db, subscriptionId: string): boolean =>
  db.prepare<[string], { readonly n: number }>("select count(*) as n from entitlements where source = 'razorpay' and subscription = ?").get(subscriptionId)?.n !== 0;

/**
 * Whether a subscription can still charge: live by its status, or `created` with an invoice already
 * paid. Razorpay shows the first payment's invoice paid a few seconds before the subscription leaves
 * `created` (seen in Test Mode on 2026-12-15), and such a subscription is not one to pay again.
 */
const canCharge = (status: SubscriptionStatus, paid: boolean): boolean => isLive(status) || (status === "created" && paid);

const inCheckout = (db: Db, { id, createdAt }: StoredSubscription, now: number): boolean => createdAt > now - checkoutWindow && !hasPaidInvoice(db, id);

/**
 * Whether the subscription starts later and its first payment, the authorisation, is done: it is live,
 * and charges first at its `startAt`, when the paid time already bought ends (Q6). It has no invoice
 * until then (E63).
 */
export const startsLater = ({ status, startAt }: StoredSubscription, now: number): boolean => isLive(status) && startAt !== undefined && startAt > now;

/**
 * Whether the subscription, as stored, has not ended and has no paid invoice, whatever its age: a
 * payment whose return never came may have been taken on it. A sync that finds it paid, expired or
 * cancelled takes it out by itself. One that starts later has nothing to find until it starts; then
 * the paid time it follows has ended, and the check-in and the sweep read it as a renewal.
 */
export const unfinished = (db: Db, stored: StoredSubscription, now: number): boolean => !isFinal(stored.status) && !hasPaidInvoice(db, stored.id) && !startsLater(stored, now);

/** The account's subscriptions that can still charge, as last read, newest first. */
export const liveSubscriptionsOf = (db: Db, accountId: string): readonly StoredSubscription[] =>
  storedSubscriptions(db, accountId).filter(({ id, status }) => canCharge(status, hasPaidInvoice(db, id)));

const queues = new Map<string, Promise<void>>();

/**
 * Runs `task` after every task queued before it for the same account has ended, however it ended:
 * checkout, the return, the check-in's sync and an event's sync of one account never run at once,
 * so two tabs paying at the same moment get one subscription.
 */
export function inAccountQueue<T>(accountId: string, task: () => Promise<T>): Promise<T> {
  const running = (queues.get(accountId) ?? Promise.resolve()).then(task);
  const settled = running.then(
    () => undefined,
    () => undefined,
  );
  queues.set(accountId, settled);
  void settled.then(() => {
    if (queues.get(accountId) === settled) queues.delete(accountId);
  });
  return running;
}

/** One subscription as a sync read it. */
interface Read {
  readonly subscription: Subscription;
  readonly invoices: readonly Invoice[];
  /** The paid invoices whose payment is fully refunded. */
  readonly refunded: ReadonlySet<string>;
}

/** An account's rows as stored, by the invoice or grant they come from. */
interface StoredRow {
  readonly source: string;
  readonly reference: string;
  readonly paidUntil: number;
  readonly refunded: boolean;
}

const storedRows = (db: Db, accountId: string): readonly StoredRow[] =>
  db
    .prepare<[string], { readonly source: string; readonly reference: string; readonly paid_until: number; readonly refunded_at: number | null }>(
      "select source, reference, paid_until, refunded_at from entitlements where account_id = ?",
    )
    .all(accountId)
    .map(({ source, reference, paid_until, refunded_at }) => ({ source, reference, paidUntil: paid_until, refunded: refunded_at !== null }));

/** Where a fully refunded period ends: at its start. */
const refundedEnd = (invoice: Invoice): number | undefined => invoice.billingStart ?? invoice.paidAt ?? invoice.billingEnd;

/** The paid-until the account will have once a sync's reads are written: the latest end of its rows, each paid invoice as this sync will leave it. */
function paidUntilAfter(rows: readonly StoredRow[], reads: readonly Read[]): number | undefined {
  const ends = new Map(rows.map((row) => [`${row.source} ${row.reference}`, row.paidUntil]));
  for (const { invoices, refunded } of reads) {
    for (const invoice of invoices) {
      if (invoice.status !== "paid" || invoice.billingEnd === undefined) continue;
      const key = `razorpay ${invoice.id}`;
      const until = ends.get(key) ?? invoice.billingEnd;
      ends.set(key, refunded.has(invoice.id) ? Math.min(until, refundedEnd(invoice) ?? until) : until);
    }
  }
  return ends.size === 0 ? undefined : Math.max(...ends.values());
}

const newestOf = (invoices: readonly Invoice[]): Invoice | undefined => invoices.reduce<Invoice | undefined>((newest, invoice) => (newest === undefined || invoice.createdAt > newest.createdAt ? invoice : newest), undefined);

const isUnpaid = (invoice: Invoice): boolean => invoice.status === "issued" || invoice.status === "partially_paid";

/** What the live subscriptions' latest charges show once paid-until has passed: whether one failed, and whether one is still settling. */
interface Charges {
  readonly failed: boolean;
  readonly settling: boolean;
}

/**
 * The live subscription's latest charge: failed when it is `pending` or `halted`, or when a payment of
 * its newest, unpaid invoice failed; settling while a payment of that invoice is still `created`.
 */
async function chargesOn(razorpay: RazorpayClient, { subscription, invoices }: Read): Promise<Charges> {
  const stopped = subscription.status === "pending" || subscription.status === "halted";
  const newest = newestOf(invoices);
  if (newest === undefined || !isUnpaid(newest) || newest.orderId === undefined) return { failed: stopped, settling: false };
  const payments = await razorpay.orderPayments(newest.orderId);
  return { failed: stopped || payments.some(({ status }) => status === "failed"), settling: payments.some(({ status }) => status === "created") };
}

/**
 * The paid invoices whose payment is fully refunded, of those whose refund can still matter: not
 * stored yet, or ended within the grace, or every one for a thorough sync. A refund leaves the invoice
 * paid, so only the payment shows it (E16); an older period cannot decide paid-until.
 */
async function refundedOf(razorpay: RazorpayClient, invoices: readonly Invoice[], stored: ReadonlyMap<string, StoredRow>, now: number, thorough: boolean): Promise<ReadonlySet<string>> {
  const refunded = new Set<string>();
  for (const { id, paymentId } of invoices.filter((invoice) => refundMatters(invoice, stored.get(invoice.id), now, thorough))) {
    if (paymentId !== undefined && (await razorpay.payment(paymentId)).fullyRefunded) refunded.add(id);
  }
  return refunded;
}

/** Whether a refund of the invoice could still change paid time: it is paid, not already found refunded, and new, recent or read thoroughly. */
function refundMatters({ status, billingEnd }: Invoice, row: StoredRow | undefined, now: number, thorough: boolean): boolean {
  if (status !== "paid" || row?.refunded === true) return false;
  return thorough || row === undefined || (billingEnd ?? now) > now - grace;
}

async function chargesOf(razorpay: RazorpayClient, live: readonly Read[]): Promise<Charges> {
  let charges: Charges = { failed: false, settling: false };
  for (const read of live) {
    const each = await chargesOn(razorpay, read);
    charges = { failed: charges.failed || each.failed, settling: charges.settling || each.settling };
  }
  return charges;
}

/** How long after a sync that found a renewal's charge still settling the account is synced again: a card renewal took about six minutes (E22). */
const settleDelay = 7 * 60;
/** How many times in a row the settling timer reads one account; after that the hourly sweep carries on (owner, 2026-12-15). */
const settlingReads = 3;
/** The accounts with a sync waiting for a charge to settle: one each. Lost on a restart, when the sweep, the check-in and the next event cover it. */
const settling = new Set<string>();

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const notSynced = (trigger: string, accountId: string, error: unknown): string => `${new Date().toISOString()} ${trigger}: ${accountId} not synced: ${messageOf(error)}`;

/**
 * Syncs the account again, in its queue, once its charge has had time to settle, at the time the sync
 * that found it gave plus the wait. `reads` is how many of the timer's own syncs led here; a run
 * stops after `settlingReads`, and any other trigger may start a new one.
 */
function syncOnceSettled(db: Db, razorpay: RazorpayClient, accountId: string, now: number, { log, reads }: { readonly log: Log; readonly reads: number }): void {
  if (settling.has(accountId) || reads >= settlingReads) return;
  const timer = setTimeout(() => {
    settling.delete(accountId);
    void inAccountQueue(accountId, () => syncAccount(db, razorpay, accountId, now + settleDelay, { log, settlingRead: reads + 1 })).catch((error: unknown) => log(notSynced("settling", accountId, error)));
  }, settleDelay * 1000);
  // The owner's command syncs too, and its process does not wait for this.
  timer.unref();
  settling.add(accountId);
}

/** Where the server writes a line for the owner: its log, or the owner's terminal for a command. */
export type Log = (line: string) => void;

interface SyncOptions {
  /** Where the settling timer's sync writes that it failed. */
  readonly log: Log;
  /** Reads the refund of every paid invoice, not only those not yet stored or ended within the grace: for `account sync`. */
  readonly thorough?: boolean;
  /** Which of the settling timer's reads in a row this sync is; 0, for any other trigger, starts a new run. */
  readonly settlingRead?: number;
}

/**
 * Brings the account's paid time up to date with Razorpay, from Razorpay's present state, so calling
 * it twice, late or in any order gives the same result. It writes one entitlement per paid invoice,
 * ends a fully refunded period at its start, and sets whether the latest charge failed and whether the
 * plan renews. Then it makes the changes in Razorpay the rules ask for (`enforce`), and, while a
 * renewal's charge is still settling, syncs again once it has had time to. When Razorpay does not
 * answer the reads it writes nothing and throws; when it does not answer a change after the write,
 * it throws too. Either way a later trigger reads again.
 */
export async function syncAccount(db: Db, razorpay: RazorpayClient, accountId: string, now: number, { log, thorough = false, settlingRead = 0 }: SyncOptions): Promise<void> {
  const rows = storedRows(db, accountId);
  const stored = new Map(rows.filter(({ source }) => source === "razorpay").map((row) => [row.reference, row]));
  const reads: Read[] = [];
  for (const id of storedSubscriptionIds(db, accountId)) {
    const subscription = await razorpay.subscription(id);
    const invoices = await razorpay.invoicesOf(id);
    reads.push({ subscription, invoices, refunded: await refundedOf(razorpay, invoices, stored, now, thorough) });
  }
  const until = paidUntilAfter(rows, reads);
  const live = reads.filter(({ subscription, invoices }) => canCharge(subscription.status, invoices.some(({ status }) => status === "paid")));
  const charges = until !== undefined && now > until ? await chargesOf(razorpay, live) : { failed: false, settling: false };

  const written = db
    .transaction(() => {
      // The account may have been deleted while Razorpay answered.
      if (accountById(db, accountId) === undefined) return false;
      for (const read of reads) {
        writeStatus(db, accountId, read.subscription.id, read.subscription.status, now);
        writePaid(db, accountId, read, now);
      }
      writeRenewal(db, accountId, { failed: charges.failed, renews: live.length > 0 }, now);
      return true;
    })
    .immediate();
  if (!written) return;
  // Before `enforce`, whose call Razorpay may not answer: the charge is still to be read once settled.
  if (charges.settling) syncOnceSettled(db, razorpay, accountId, now, { log, reads: settlingRead });
  await enforce(db, razorpay, accountId, { reads, live }, now);
  db.prepare("update accounts set sweep_failing_since = null, sweep_failure = null where id = ?").run(accountId);
}

/**
 * What the rules ask of Razorpay once a sync is written (section 3), each cancel at once: a lapsed
 * account's live subscriptions are cancelled, so it can no longer be charged, but for one it is
 * paying now, whose first charge buys paid time; of several live ones, all but the earliest made;
 * and an ended subscription's unpaid invoices, so nothing is left that could be paid with no
 * subscription behind it. A duplicate whose cancel Razorpay refuses, as in the seconds after its
 * first payment, and a refused invoice cancel, as for one paid meanwhile, are left to the next sync;
 * a call Razorpay does not answer ends the sync, and the next tries again.
 */
async function enforce(db: Db, razorpay: RazorpayClient, accountId: string, { reads, live }: { readonly reads: readonly Read[]; readonly live: readonly Read[] }, now: number): Promise<void> {
  const lapsed = stateOf(db, accountId, now) === "lapsed";
  const paying = new Set(storedSubscriptions(db, accountId).flatMap((stored) => (inCheckout(db, stored, now) ? [stored.id] : [])));
  // Newest first, as stored: the last is the earliest made.
  for (const { subscription } of lapsed ? live.filter(({ subscription: { id } }) => !paying.has(id)) : live.slice(0, -1)) {
    try {
      await cancelAtOnce(db, razorpay, accountId, subscription.id, now);
    } catch (error) {
      if (lapsed || !(error instanceof RazorpayRefused)) throw error;
      continue;
    }
    // Any payment it took is the owner's to refund: `account show` marks it.
    if (!lapsed) db.prepare("update razorpay_subscriptions set duplicate = 1 where id = ?").run(subscription.id);
    record(db, accountId, now, "cancelled", { why: lapsed ? "lapsed" : "duplicate" });
  }
  for (const { subscription, invoices } of reads) if (isFinal(subscription.status)) await cancelUnpaid(razorpay, invoices);
}

/** Cancels the invoices not yet paid; one Razorpay refuses, as one paid meanwhile, is left. */
async function cancelUnpaid(razorpay: RazorpayClient, invoices: readonly Invoice[]): Promise<void> {
  for (const invoice of invoices.filter(isUnpaid)) {
    await razorpay.cancelInvoice(invoice.id).catch((error: unknown) => {
      if (!(error instanceof RazorpayRefused)) throw error;
    });
  }
}

/** Whether the latest charge failed, kept from when it was first found, and whether the plan renews: the account's flags the record carries. */
function writeRenewal(db: Db, accountId: string, { failed, renews }: { readonly failed: boolean; readonly renews: boolean }, now: number): void {
  db.prepare("update accounts set charge_failed_at = case when ? then coalesce(charge_failed_at, ?) end, will_not_renew = ? where id = ?").run(failed ? 1 : 0, now, renews ? 0 : 1, accountId);
}

/** An entitlement for each paid invoice of one subscription, and the end of each fully refunded period. */
function writePaid(db: Db, accountId: string, { subscription, invoices, refunded }: Read, now: number): void {
  const paid = invoices.filter(({ status }) => status === "paid");
  // In Razorpay's samples but not its field tables (E12), and missing for a few seconds after a first
  // payment (E62): the owner sees it in `account show` once it is still missing well after the payment.
  const periodLost = paid.some(({ billingEnd, paidAt, createdAt }) => billingEnd === undefined && (paidAt ?? createdAt) <= now - periodLag);
  if (periodLost && !hasEvent(db, accountId, "invoice-without-period")) record(db, accountId, now, "razorpay", { type: "invoice-without-period" });
  for (const invoice of paid) {
    if (invoice.billingEnd !== undefined) writeInvoice(db, accountId, subscription.id, { ...invoice, billingEnd: invoice.billingEnd }, refunded.has(invoice.id), now);
  }
}

/** One paid invoice's entitlement, to its `billing_end`, written once; a full refund ends it at its period's start. */
function writeInvoice(db: Db, accountId: string, subscriptionId: string, invoice: Invoice & { readonly billingEnd: number }, refunded: boolean, now: number): void {
  const { id, billingStart, billingEnd, paidAt, amountPaid, currency } = invoice;
  const inserted = db
    .prepare(
      "insert or ignore into entitlements (account_id, source, reference, paid_until, created_at, subscription, period_start, period_end, paid_at, amount, currency) values (?, 'razorpay', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(accountId, id, billingEnd, now, subscriptionId, billingStart ?? null, billingEnd, paidAt ?? null, amountPaid, currency);
  if (inserted.changes > 0) record(db, accountId, now, "payment", { until: billingEnd });
  if (!refunded) return;
  const end = Math.min(refundedEnd(invoice) ?? billingEnd, billingEnd);
  const ended = db.prepare("update entitlements set paid_until = min(paid_until, ?), refunded_at = ? where source = 'razorpay' and reference = ? and refunded_at is null").run(end, now, id);
  if (ended.changes > 0) record(db, accountId, now, "refund", { until: end });
}

/** How long after its payment an invoice may read paid without its period before the owner is told: Razorpay took about 3 seconds after a first payment (E62). */
const periodLag = 10 * 60;

const hasEvent = (db: Db, accountId: string, type: string): boolean =>
  db.prepare<[string, string], { readonly n: number }>("select count(*) as n from account_events where account_id = ? and kind = 'razorpay' and json_extract(detail, '$.type') = ?").get(accountId, type)?.n !== 0;

/** A subscription never paid whose pay link has expired: Razorpay refuses its payment (E29). */
const expiredLink = ({ status, expireBy }: Subscription, now: number): boolean => status === "created" && expireBy !== undefined && expireBy < now;

/**
 * Cancels the subscription at once in Razorpay, then its unpaid invoices, so nothing is left that
 * could be paid with no subscription behind it, and writes its status. A cancel refused because the
 * subscription has already ended, or because its pay link has expired while Razorpay still reads it
 * `created` (E29), counts as done; an invoice cancel refused, as for one paid meanwhile, is left.
 * Throws when Razorpay does not answer, or refuses a subscription that might still charge. The
 * subscription's status as it is left.
 */
export async function cancelAtOnce(db: Db, razorpay: RazorpayClient, accountId: string, subscriptionId: string, now: number): Promise<SubscriptionStatus> {
  let status: SubscriptionStatus;
  try {
    status = (await razorpay.cancelSubscription(subscriptionId)).status;
  } catch (error) {
    if (!(error instanceof RazorpayRefused)) throw error;
    const read = await razorpay.subscription(subscriptionId);
    status = read.status;
    if (!isFinal(status) && !expiredLink(read, now)) throw error;
  }
  await cancelUnpaid(razorpay, await razorpay.invoicesOf(subscriptionId));
  writeStatus(db, accountId, subscriptionId, status, now);
  return status;
}

/**
 * "Cancel plan" in "Your plan" (section 5), in the account's queue: brings the account up to date,
 * then cancels each live subscription at once with its unpaid invoices, so nothing more is charged.
 * Paid time is kept: it comes from the paid invoices, which a cancel does not touch. With nothing
 * live left, the plan no longer renews and no failed charge is left to warn of, which the record says
 * from the next check-in. Throws when Razorpay does not answer before anything is cancelled, or when
 * a live subscription is left; a second call finds nothing live and changes nothing.
 */
export async function cancelPlan(db: Db, razorpay: RazorpayClient, accountId: string, now: number, log: Log): Promise<void> {
  await syncAccount(db, razorpay, accountId, now, { log });
  let failure: RazorpayUnavailable | RazorpayRefused | undefined;
  for (const { id } of liveSubscriptionsOf(db, accountId)) {
    const status = await cancelAtOnce(db, razorpay, accountId, id, now).catch((error: unknown) => {
      failure ??= error instanceof RazorpayRefused ? error : new RazorpayUnavailable(messageOf(error));
      return undefined;
    });
    if (status !== undefined && isFinal(status)) record(db, accountId, now, "cancelled", { why: "by-person" });
  }
  if (liveSubscriptionsOf(db, accountId).length > 0) throw failure ?? new RazorpayUnavailable("A live subscription was not cancelled");
  // With nothing live there is no charge to fail and nothing to renew, as the sync would find.
  writeRenewal(db, accountId, { failed: false, renews: false }, now);
}

/**
 * The accounts the sweep syncs at `now`: each with a subscription stored as live and either no
 * paid-until or one that has passed, which is every account in its renewal window, in its 7 days, or
 * lapsed with a subscription not yet cancelled; and each with an unfinished subscription, so a payment
 * whose return and event never came is found. An account with only live subscriptions before its
 * paid-until, or only ended ones, is not read.
 */
const sweptAccounts = (db: Db, now: number): readonly string[] =>
  db
    .prepare<[], { readonly id: string }>("select distinct account_id as id from razorpay_subscriptions order by account_id")
    .all()
    .map(({ id }) => id)
    .filter((id) => {
      const until = paidUntil(db, id);
      const renewing = (until === undefined || now > until) && liveSubscriptionsOf(db, id).length > 0;
      return renewing || storedSubscriptions(db, id).some((stored) => unfinished(db, stored, now));
    });

/**
 * One pass of the hourly sweep (section 4): syncs each account of `sweptAccounts`, one at a time,
 * in its queue, so a renewal whose event was missed is found and a lapsed account's subscriptions are
 * cancelled within the hour. An account whose sync fails, as when Razorpay does not answer or does
 * not recognise a stored subscription, is logged and left for the next pass, and the rest are synced.
 * A pass ends early, after the account it is syncing, once `stop` is aborted.
 */
export async function sweepAccounts(db: Db, razorpay: RazorpayClient, now: number, log: Log, stop?: AbortSignal): Promise<void> {
  for (const accountId of sweptAccounts(db, now)) {
    if (stop?.aborted === true) return;
    try {
      await inAccountQueue(accountId, () => syncAccount(db, razorpay, accountId, now, { log }));
    } catch (error) {
      log(notSynced("sweep", accountId, error));
      sweepFailed(db, accountId, now, error);
    }
  }
}

/** The most of a failure's message an account keeps. */
const longestFailure = 300;

/**
 * Keeps, for `account show`, that the sweep could not sync the account (owner, 2026-12-15): since
 * when, from the first pass of a run of failures, and the last pass's reason, with one event a run.
 * A sync that succeeds, whatever started it, clears both.
 */
function sweepFailed(db: Db, accountId: string, now: number, error: unknown): void {
  db.transaction(() => {
    const failing = db.prepare<[string], { readonly since: number | null }>("select sweep_failing_since as since from accounts where id = ?").get(accountId);
    if (failing === undefined) return;
    db.prepare("update accounts set sweep_failing_since = coalesce(sweep_failing_since, ?), sweep_failure = ? where id = ?").run(now, messageOf(error).slice(0, longestFailure), accountId);
    if (failing.since === null) record(db, accountId, now, "sweep-failing");
  })();
}

/** What `findLostSubscriptions` found: how many subscriptions the plan has, those it stored again by account, and how many name no account the server has. */
interface Found {
  readonly listed: number;
  readonly storedAgain: ReadonlyMap<string, readonly string[]>;
  readonly strangers: number;
}

/**
 * Finds again the subscriptions a restored database lost, for `account sync --all` (section 9):
 * lists every subscription of the plan in Razorpay, which cannot list them by customer or note
 * (E15), and stores each the server does not have for the account its `notes.account` names, with
 * the time Razorpay made it, so the earliest made stays the one the duplicate rule keeps. One whose
 * note names no account the server has, as one of a deleted account or one the server did not make,
 * is counted and left alone. Throws when Razorpay does not answer the list.
 */
export async function findLostSubscriptions(db: Db, razorpay: RazorpayClient, planId: string): Promise<Found> {
  // A subscription made while the list is read can push one onto the next page twice.
  const listed = new Map((await razorpay.subscriptionsOfPlan(planId)).map((subscription) => [subscription.id, subscription]));
  const storedAgain = new Map<string, string[]>();
  let strangers = 0;
  // Oldest first, so that of two made in the same second the earlier keeps the earlier row: Razorpay lists the newest first.
  for (const subscription of [...listed.values()].toReversed().toSorted((a, b) => a.createdAt - b.createdAt)) {
    const owner = subscription.account;
    const stored = db.transaction(() => {
      if (accountOfSubscription(db, subscription.id) !== undefined) return "kept";
      if (owner === undefined || accountById(db, owner) === undefined) return "stranger";
      storeSubscription(db, owner, subscription, subscription.createdAt);
      return "stored";
    })();
    if (stored === "stranger") strangers += 1;
    if (stored === "stored" && owner !== undefined) storedAgain.set(owner, [...(storedAgain.get(owner) ?? []), subscription.id]);
  }
  return { listed: listed.size, storedAgain, strangers };
}

const sweepEveryMs = 60 * 60 * 1000;

/**
 * Starts the sweep: a pass now and one an hour after each start, never two at once, so an hour that
 * comes while a pass is still running is skipped. The answer stops it: no pass starts after, and one
 * running ends after the account it is syncing.
 */
export function startSweeping(db: Db, razorpay: RazorpayClient, now: () => number, log: Log): () => void {
  const stopping = new AbortController();
  let running = false;
  const pass = () => {
    if (running) return;
    running = true;
    void sweepAccounts(db, razorpay, now(), log, stopping.signal)
      .catch((error: unknown) => log(`${new Date().toISOString()} sweep: stopped: ${messageOf(error)}`))
      .finally(() => {
        running = false;
      });
  };
  pass();
  const every = setInterval(pass, sweepEveryMs);
  return () => {
    clearInterval(every);
    stopping.abort();
  };
}
