import { Hono } from "hono";
import type Stripe from "stripe";
import { storedCustomer, syncCustomer } from "./billing";
import type { RecordKey } from "./config";
import type { Db } from "./db";
import { record } from "./events";
import { lockDate, paidUntil, remainingOf, stateOf } from "./plan";
import { issueRecord } from "./record";
import type { SignedIn, sessions } from "./session";

/** How long a check-in waits for Stripe before it answers from what the server has. */
const stripeWait = 5_000;

/** The state the account's events last recorded; an account starts free. */
function lastState(db: Db, accountId: string): string {
  const row = db
    .prepare<[string], { readonly state: string }>("select json_extract(detail, '$.to') as state from account_events where account_id = ? and kind = 'state' order by id desc limit 1")
    .get(accountId);
  return row?.state ?? "free";
}

/**
 * Between paid-until and the lock date a renewal may have been paid with its event missed, so the
 * check-in asks Stripe first, waiting at most 5 seconds. Outside that window it makes no call.
 */
async function syncInWindow(db: Db, stripe: Stripe, accountId: string, now: number): Promise<void> {
  const customer = storedCustomer(db, accountId);
  const until = paidUntil(db, accountId);
  if (customer === undefined || until === undefined || now <= until || now > lockDate(until)) return;
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, stripeWait)));
  await Promise.race([syncCustomer(db, stripe, customer, now).catch(() => undefined), waited]);
  clearTimeout(timer);
}

interface AccountSettings {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly recordKey: RecordKey;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/**
 * `GET /api/v1/account`, the check-in: the account's id, state and address; for a free account how
 * many documents it may still add; for a free or paid one its signed record. 401 with no good session.
 */
export function accountRoutes({ db, stripe, recordKey, session, now }: AccountSettings): Hono<SignedIn> {
  const routes = new Hono<SignedIn>();
  routes.get("/", session.requireAccount, async (c) => {
    const { id, email } = c.get("account");
    await syncInWindow(db, stripe, id, now());
    const state = stateOf(db, id, now());
    if (lastState(db, id) !== state) record(db, id, now(), "state", { to: state });
    if (state === "lapsed") return c.json({ id, state, email });
    const signed = await issueRecord(db, recordKey, id, state, now());
    return c.json(state === "free" ? { id, state, email, remaining: remainingOf(db, id), record: signed } : { id, state, email, record: signed });
  });
  return routes;
}
