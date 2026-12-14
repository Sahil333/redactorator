import type { Db } from "./db";
import type { AccountState } from "./plan";
import type { SubscriptionStatus } from "./razorpay";

/** How a person signed in: Google, an emailed code, or any other way the provider has. */
export type SignInMethod = "google" | "email" | "other";

declare const stripeEventType: unique symbol;
/** The type of an event Stripe sent, such as `invoice.paid`: a fixed word of Stripe's, checked to be one. */
export type StripeEventType = string & { readonly [stripeEventType]: true };

const isStripeEventType = (type: string): type is StripeEventType => /^[a-z_]+(\.[a-z_]+)+$/.test(type);

/** `type` as a Stripe event type, lowercase words joined by dots; "other" for anything else. */
export const stripeEventTypeOf = (type: string): StripeEventType | "other" => (isStripeEventType(type) ? type : "other");

declare const razorpayEventType: unique symbol;
/** The type of an event Razorpay sent, such as `invoice.paid`: a fixed word of Razorpay's, checked to be one. */
export type RazorpayEventType = string & { readonly [razorpayEventType]: true };

const isRazorpayEventType = (type: string): type is RazorpayEventType => /^[a-z_]+(\.[a-z_]+)+$/.test(type);

/** `type` as a Razorpay event type, lowercase words joined by dots; "other" for anything else. */
export const razorpayEventTypeOf = (type: string): RazorpayEventType | "other" => (isRazorpayEventType(type) ? type : "other");

/** Why the server cancelled a subscription: the person asked, the account lapsed, it was a second live one, or the owner's command. */
export type CancelledWhy = "by-person" | "lapsed" | "duplicate" | "owner";

/**
 * What one event says. Only numbers and fixed words, so neither an address, a note nor any other
 * free text can reach the log.
 */
type Detail = Readonly<Record<string, number | AccountState | SignInMethod | StripeEventType | RazorpayEventType | SubscriptionStatus | CancelledWhy | "invoice-without-period" | "other">>;

type EventKind =
  | "account-made"
  | "identity-linked"
  | "signed-in"
  | "grant"
  | "state"
  | "claim"
  | "uncount"
  | "record"
  | "stripe"
  | "razorpay"
  | "subscription"
  | "refund"
  | "cancelled"
  | "payment"
  | "end";

/** Writes one event of `accountId` at `at`, seconds since 1970. */
export function record(db: Db, accountId: string, at: number, kind: EventKind, detail: Detail = {}): void {
  db.prepare("insert into account_events (account_id, at, kind, detail) values (?, ?, ?, ?)").run(accountId, at, kind, JSON.stringify(detail));
}

/** One event as stored: its detail is the JSON text `record` wrote. */
interface StoredEvent {
  readonly at: number;
  readonly kind: string;
  readonly detail: string;
}

/** The latest `limit` events of `accountId`, newest first; with `withoutRecords`, leaving out the record issued at each check-in. */
export function recent(db: Db, accountId: string, limit: number, { withoutRecords = false } = {}): readonly StoredEvent[] {
  return db
    .prepare<[string, number, number], StoredEvent>("select at, kind, detail from account_events where account_id = ? and (? = 0 or kind <> 'record') order by id desc limit ?")
    .all(accountId, withoutRecords ? 1 : 0, limit);
}
