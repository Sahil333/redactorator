import type { Db } from "./db";

export type AccountState = "free" | "paid" | "lapsed";

/** The time now, in whole seconds since 1970, as every time the server stores. */
export const secondsNow = (): number => Math.floor(Date.now() / 1000);

const day = 24 * 60 * 60;
const grace = 7 * day;

/** The end of the account's paid time: the latest end of its entitlements, or undefined for an account that never had any. */
export function paidUntil(db: Db, accountId: string): number | undefined {
  const row = db.prepare<[string], { readonly until: number | null }>("select max(paid_until) as until from entitlements where account_id = ?").get(accountId);
  return row?.until ?? undefined;
}

/** The lock date: 7 days after the paid time ends. */
export const lockDate = (until: number): number => until + grace;

/** The account's state at `now`, seconds since 1970. An account that has had paid time never becomes free again. */
export function stateOf(db: Db, accountId: string, now: number): AccountState {
  const until = paidUntil(db, accountId);
  if (until === undefined) return "free";
  return now <= lockDate(until) ? "paid" : "lapsed";
}
