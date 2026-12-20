import type { CheckedIn, CheckIn } from "./client";
import { claimsIn, type KeptRecord, type PaidClaims, type RecordClaims } from "./record";

/**
 * The account the app runs for: free, with the documents it may still add, or paid, with its
 * record's dates. `goodUntil` is when the app may no longer run from its record, and `fromRecord`
 * says the server did not answer, so the app runs from the record kept in this browser.
 */
export type RunningAccount = {
  readonly id: CheckedIn["id"];
  readonly email: string;
  readonly goodUntil: number;
  readonly fromRecord: boolean;
  /** Where the account is with the tour, as the server last said; undefined while the app runs from its record. */
  readonly tour: CheckedIn["tour"];
} & ({ readonly state: "free"; readonly remaining: number } | ({ readonly state: "paid" } & PaidClaims));

/** Why the server sent the browser back to the app with `?refused=`: a sign-in it refused, or a trip to payment for which Razorpay did not answer. */
const refusals = ["sign-in-failed", "address-unproven", "payment-unavailable"] as const;
type Refusal = (typeof refusals)[number];

const isRefusal = (value: unknown): value is Refusal => refusals.some((refusal) => refusal === value);

/** What the gate shows: one of its pages, named by the code each page shows, or the app. */
export type Gate =
  | { readonly page: "signed-out" }
  | { readonly page: Refusal }
  | { readonly page: "lapsed"; readonly email: string }
  | { readonly page: "offline" }
  | { readonly page: "server-unreachable" }
  | { readonly page: "record-ended" }
  | { readonly page: "update" }
  | { readonly page: "app"; readonly account: RunningAccount };

export type AccountPage = Exclude<Gate, { readonly page: "app" }>;

/** The account a record's claims describe; undefined for a free record kept without its number left. */
function accountOf(claims: RecordClaims, email: string, remaining: number | undefined, fromRecord: boolean, tour: CheckedIn["tour"]): RunningAccount | undefined {
  const { sub: id, goodUntil } = claims;
  if (claims.state === "paid") {
    const { paidUntil, chargeFailed, willNotRenew } = claims;
    return { id, email, goodUntil, fromRecord, tour, state: "paid", paidUntil, chargeFailed, willNotRenew };
  }
  return remaining === undefined ? undefined : { id, email, goodUntil, fromRecord, tour, state: "free", remaining };
}

/** The account a check-in answered; undefined when its record is not a record of that account in that state. */
function answered(checkedIn: Exclude<CheckedIn, { readonly state: "lapsed" }>): RunningAccount | undefined {
  const claims = claimsIn(checkedIn.record);
  if (claims?.sub !== checkedIn.id || claims.state !== checkedIn.state) return undefined;
  return accountOf(claims, checkedIn.email, checkedIn.state === "free" ? checkedIn.remaining : undefined, false, checkedIn.tour);
}

/** The account a kept record describes, once its signature has checked. */
export const fromKept = (claims: RecordClaims, { email, remaining }: KeptRecord): RunningAccount | undefined => accountOf(claims, email, remaining, true, undefined);

/** What the gate knows besides the check-in: whether the browser reports a connection, the time in seconds since 1970, and the kept record's account if its signature checks. */
interface Fallback {
  readonly online: boolean;
  readonly now: number;
  readonly kept: RunningAccount | undefined;
}

/**
 * The gate after a check-in, while it shows `current` (docs/designs/accounts-and-offline.md,
 * Technical Plan, section 5). Online, the server's answer decides; one that retires this copy's
 * calls shows the update page. With no answer, a running app keeps running until its record's
 * good-until; before that the kept record opens the app, or the `record-ended` page once past its
 * good-until; with neither, the `offline` or `server-unreachable` page, by whether the browser
 * reports a connection.
 */
export function nextGate(current: Gate | undefined, checkIn: CheckIn, fallback: Fallback): Gate {
  // A refused sign-in's page stays until the person signs in, so they can read why.
  if (checkIn === "signed-out") return current !== undefined && isRefusal(current.page) && current.page !== "payment-unavailable" ? current : { page: "signed-out" };
  if (checkIn === "update") return { page: "update" };
  return (checkIn === "no-answer" ? undefined : withAnswer(current, checkIn)) ?? withNoAnswer(current, fallback);
}

/** The gate the server's answer decides; undefined for an answer whose record the app cannot use, which counts as none. */
function withAnswer(current: Gate | undefined, checkedIn: CheckedIn): Gate | undefined {
  // A trip to payment that failed is shown until the person goes back to the app.
  if (current?.page === "payment-unavailable") return current;
  if (checkedIn.state === "lapsed") return { page: "lapsed", email: checkedIn.email };
  const account = answered(checkedIn);
  return account === undefined ? undefined : { page: "app", account };
}

function withNoAnswer(current: Gate | undefined, { online, now, kept }: Fallback): Gate {
  const running = current?.page === "app" ? current.account : kept;
  if (running === undefined) return { page: online ? "server-unreachable" : "offline" };
  return now > running.goodUntil ? { page: "record-ended" } : { page: "app", account: running };
}

/**
 * `current` with the free account it runs the app for at `remaining` documents left, when the claim
 * was that account's; as it is otherwise, since a claim that ends after another account came in
 * says nothing of that one.
 */
export function withRemaining(current: Gate | undefined, of: RunningAccount["id"], remaining: number): Gate | undefined {
  if (current?.page !== "app" || current.account.state !== "free" || current.account.id !== of) return current;
  return { page: "app", account: { ...current.account, remaining } };
}

/** `current` with the account it runs the app for at the tour's `tour`; as it is with no app, or once the tour button is hidden for good. */
export function withTour(current: Gate | undefined, tour: Exclude<CheckedIn["tour"], undefined | "new">): Gate | undefined {
  if (current?.page !== "app" || current.account.tour === "hidden") return current;
  return { page: "app", account: { ...current.account, tour } };
}

/** Whether `next` replaces the app that `current` runs: a page, or the app for another account. */
export const replacesApp = (current: Gate | undefined, next: Gate): boolean =>
  current?.page === "app" && (next.page !== "app" || next.account.id !== current.account.id);

/** Whether two gates show the same thing, so the app need not render again. Each account is made by `accountOf`, so its fields come in one order. */
export function sameGate(a: Gate | undefined, b: Gate): boolean {
  if (a?.page !== b.page) return false;
  if (a.page === "app" && b.page === "app") return JSON.stringify(a.account) === JSON.stringify(b.account);
  if (a.page === "lapsed" && b.page === "lapsed") return a.email === b.email;
  return true;
}

/** The page for the refusal `search`, the address's query, names, if any. */
export function refusalIn(search: string): Gate | undefined {
  const refused = new URLSearchParams(search).get("refused");
  return isRefusal(refused) ? { page: refused } : undefined;
}
