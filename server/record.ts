import { SignJWT } from "jose";
import type { RecordKey } from "./config";
import type { Db } from "./db";
import { record as logEvent } from "./events";
import { lockDate, paidUntil } from "./plan";

// The signed record of an account's state (docs/designs/accounts-and-offline.md, Technical Plan,
// section 6), which the app checks without the server.

const day = 24 * 60 * 60;
/** However long the paid time, a browser checks in at least this often. */
const paidRecordLife = 38 * day;
const freeRecordLife = 7 * day;

interface PaymentRow {
  readonly charge_failed_at: number | null;
  readonly will_not_renew: number;
}

/** Whether the entitlement that ends last is a grant, which never renews. */
const latestIsGrant = (db: Db, accountId: string): boolean =>
  db.prepare<[string], { readonly source: string }>("select source from entitlements where account_id = ? order by paid_until desc, id desc limit 1").get(accountId)?.source === "grant";

/** The record's claims for a free or paid account at `now`, seconds since 1970. */
function claimsOf(db: Db, accountId: string, state: "free" | "paid", now: number) {
  const until = paidUntil(db, accountId);
  if (state === "free" || until === undefined) return { state: "free", good_until: now + freeRecordLife };
  const payment = db.prepare<[string], PaymentRow>("select charge_failed_at, will_not_renew from accounts where id = ?").get(accountId);
  return {
    state: "paid",
    good_until: Math.min(lockDate(until), now + paidRecordLife),
    paid_until: until,
    charge_failed: payment?.charge_failed_at !== null && payment?.charge_failed_at !== undefined,
    will_not_renew: latestIsGrant(db, accountId) || payment?.will_not_renew === 1,
  };
}

/**
 * The signed record of a `free` or `paid` account: a JWT signed with ECDSA P-256, its key's id in
 * the header, with no standard expiry, so the app compares `good_until` itself.
 */
export async function issueRecord(db: Db, key: RecordKey, accountId: string, state: "free" | "paid", now: number): Promise<string> {
  const claims = claimsOf(db, accountId, state, now);
  logEvent(db, accountId, now, "record", { state, good_until: claims.good_until });
  return new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: key.keyId }).setSubject(accountId).setIssuedAt(now).sign(key.privateKey);
}
