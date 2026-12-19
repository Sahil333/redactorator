import { Hono } from "hono";
import type { RecordKey } from "./config";
import type { Db } from "./db";
import { record } from "./events";
import { inAccountQueue, liveSubscriptionsOf, notSynced, storedSubscriptions, syncAccount, unfinished, type Log } from "./paidTime";
import { lockDate, paidUntil, remainingOf, stateOf } from "./plan";
import type { RazorpayClient } from "./razorpay";
import { issueOpenRecord, issueRecord } from "./record";
import { requireOwnOrigin, type SignedIn, type sessions } from "./session";

/** How long a check-in waits for Razorpay before it answers from what the server has. */
const razorpayWaitMs = 5_000;

/** The state the account's events last recorded; an account starts free. */
function lastState(db: Db, accountId: string): string {
  const row = db
    .prepare<[string], { readonly state: string }>("select json_extract(detail, '$.to') as state from account_events where account_id = ? and kind = 'state' order by id desc limit 1")
    .get(accountId);
  return row?.state ?? "free";
}

/**
 * Whether the check-in syncs before it answers (docs/designs/payments-razorpay.md, section 3, "When it runs"):
 * while a subscription is unfinished, so a payment whose return never came counts, however long ago it
 * was made; and between paid-until and the lock date with a live subscription, so a renewal whose
 * event was missed counts.
 */
function syncDue(db: Db, accountId: string, now: number): boolean {
  if (storedSubscriptions(db, accountId).some((stored) => unfinished(db, stored, now))) return true;
  const until = paidUntil(db, accountId);
  return until !== undefined && now > until && now <= lockDate(until) && liveSubscriptionsOf(db, accountId).length > 0;
}

/** Syncs when due, waiting for it no longer than `razorpayWaitMs`; a sync that takes longer goes on after the answer, and one that fails is logged. */
async function syncWhenDue(db: Db, razorpay: RazorpayClient, accountId: string, now: number, log: Log): Promise<void> {
  if (!syncDue(db, accountId, now)) return;
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, razorpayWaitMs)));
  await Promise.race([inAccountQueue(accountId, () => syncAccount(db, razorpay, accountId, now, { log })).catch((error: unknown) => log(notSynced("check-in", accountId, error))), waited]);
  clearTimeout(timer);
}

/** Where the account is with the tour (docs/designs/walkthrough.md, section 5): its offer not yet answered, answered, or the menu's tour button hidden for good. */
const tourStates = ["new", "answered", "hidden"] as const;
type TourState = (typeof tourStates)[number];

const isTourState = (value: unknown): value is TourState => tourStates.some((state) => state === value);

function tourOf(db: Db, accountId: string): TourState {
  const tour = db.prepare<[string], { readonly tour: unknown }>("select tour from accounts where id = ?").get(accountId)?.tour;
  return isTourState(tour) ? tour : "new";
}

/** The body of the tour's call: exactly `tour`, "answered" or "hidden"; undefined for anything else. */
function tourIn(body: unknown): Exclude<TourState, "new"> | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const tour: unknown = Reflect.get(body, "tour");
  return Object.keys(body).length === 1 && (tour === "answered" || tour === "hidden") ? tour : undefined;
}

interface AccountSettings {
  readonly db: Db;
  /** Undefined when payment is off. */
  readonly razorpay: RazorpayClient | undefined;
  readonly recordKey: RecordKey;
  readonly session: ReturnType<typeof sessions>;
  readonly publicUrl: string;
  readonly now: () => number;
  /** The server's log, for a sync that fails and for the settling timer a sync starts. */
  readonly log: Log;
}

/**
 * `GET /api/v1/account`, the check-in: the account's id, state, address and where it is with the
 * tour; for a free account how many documents it may still add; for a free or paid one its signed
 * record. 401 with no good session. With payment off every account is answered paid with the open
 * record, its stored state neither read nor logged (docs/designs/sign-up-only.md, section 2).
 * `POST /api/v1/account/tour` records the account's answer to the tour's offer, or that it hid the
 * tour button; a hidden button stays hidden.
 */
export function accountRoutes({ db, razorpay, recordKey, session, publicUrl, now, log }: AccountSettings): Hono<SignedIn> {
  const routes = new Hono<SignedIn>();
  routes.get("/", session.requireAccount, async (c) => {
    const { id, email } = c.get("account");
    const tour = tourOf(db, id);
    if (razorpay === undefined) return c.json({ id, state: "paid", email, tour, record: await issueOpenRecord(db, recordKey, id, now()) });
    await syncWhenDue(db, razorpay, id, now(), log);
    const state = stateOf(db, id, now());
    if (lastState(db, id) !== state) record(db, id, now(), "state", { to: state });
    if (state === "lapsed") {
      // A lapsed account never keeps a subscription that could charge: the sync that cancels it runs after the answer.
      // One with no paid invoice was synced before the answer.
      if (liveSubscriptionsOf(db, id).some((live) => !unfinished(db, live, now())))
        void inAccountQueue(id, () => syncAccount(db, razorpay, id, now(), { log })).catch((error: unknown) => log(notSynced("check-in", id, error)));
      return c.json({ id, state, email, tour });
    }
    const signed = await issueRecord(db, recordKey, id, state, now());
    return c.json(state === "free" ? { id, state, email, tour, remaining: remainingOf(db, id), record: signed } : { id, state, email, tour, record: signed });
  });
  routes.post("/tour", requireOwnOrigin(publicUrl), session.requireAccount, async (c) => {
    const tour = tourIn(await c.req.json().catch(() => undefined));
    if (tour === undefined) return c.json({ error: "bad-request" }, 400);
    db.prepare("update accounts set tour = ? where id = ? and tour != 'hidden'").run(tour, c.get("account").id);
    return c.body(null, 204);
  });
  return routes;
}
