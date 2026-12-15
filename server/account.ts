import { Hono } from "hono";
import type { RecordKey } from "./config";
import type { Db } from "./db";
import { record } from "./events";
import { expiryLag, hasPaidInvoice, inAccountQueue, liveSubscriptionsOf, payLinkLife, storedSubscriptions, syncAccount } from "./paidTime";
import { lockDate, paidUntil, remainingOf, stateOf } from "./plan";
import type { RazorpayClient } from "./razorpay";
import { issueRecord } from "./record";
import type { SignedIn, sessions } from "./session";

/** How long a check-in waits for Razorpay before it answers from what the server has. */
const razorpayWaitMs = 5_000;
/** A checkout is in progress while a subscription with no paid invoice is younger than this; the 4 minutes are to spare. */
const checkoutWindow = payLinkLife + expiryLag + 4 * 60;

/** The state the account's events last recorded; an account starts free. */
function lastState(db: Db, accountId: string): string {
  const row = db
    .prepare<[string], { readonly state: string }>("select json_extract(detail, '$.to') as state from account_events where account_id = ? and kind = 'state' order by id desc limit 1")
    .get(accountId);
  return row?.state ?? "free";
}

/**
 * Whether the check-in syncs before it answers (docs/designs/payments-razorpay.md, section 3, "When it runs"):
 * while a checkout is in progress, so a payment whose return never came counts; and between
 * paid-until and the lock date with a live subscription, so a renewal whose event was missed counts.
 */
function syncDue(db: Db, accountId: string, now: number): boolean {
  if (storedSubscriptions(db, accountId).some(({ id, createdAt }) => createdAt > now - checkoutWindow && !hasPaidInvoice(db, id))) return true;
  const until = paidUntil(db, accountId);
  return until !== undefined && now > until && now <= lockDate(until) && liveSubscriptionsOf(db, accountId).length > 0;
}

/** Syncs when due, waiting for it no longer than `razorpayWaitMs`; a sync that takes longer goes on after the answer. */
async function syncWhenDue(db: Db, razorpay: RazorpayClient, accountId: string, now: number): Promise<void> {
  if (!syncDue(db, accountId, now)) return;
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, razorpayWaitMs)));
  await Promise.race([inAccountQueue(accountId, () => syncAccount(db, razorpay, accountId, now)).catch(() => undefined), waited]);
  clearTimeout(timer);
}

interface AccountSettings {
  readonly db: Db;
  readonly razorpay: RazorpayClient;
  readonly recordKey: RecordKey;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/**
 * `GET /api/v1/account`, the check-in: the account's id, state and address; for a free account how
 * many documents it may still add; for a free or paid one its signed record. 401 with no good session.
 */
export function accountRoutes({ db, razorpay, recordKey, session, now }: AccountSettings): Hono<SignedIn> {
  const routes = new Hono<SignedIn>();
  routes.get("/", session.requireAccount, async (c) => {
    const { id, email } = c.get("account");
    await syncWhenDue(db, razorpay, id, now());
    const state = stateOf(db, id, now());
    if (lastState(db, id) !== state) record(db, id, now(), "state", { to: state });
    if (state === "lapsed") {
      // A lapsed account never keeps a subscription that could charge: the sync that cancels it runs after the answer.
      if (liveSubscriptionsOf(db, id).length > 0) void inAccountQueue(id, () => syncAccount(db, razorpay, id, now())).catch(() => undefined);
      return c.json({ id, state, email });
    }
    const signed = await issueRecord(db, recordKey, id, state, now());
    return c.json(state === "free" ? { id, state, email, remaining: remainingOf(db, id), record: signed } : { id, state, email, record: signed });
  });
  return routes;
}
