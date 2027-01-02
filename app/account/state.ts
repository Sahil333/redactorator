import type { CheckedIn, CheckIn, TourState } from "./client";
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

/**
 * A person using the app in a browser where nobody has signed in, with the documents they may still
 * add (docs/designs/try-before-sign-in.md, section 3). `id` names the folder their projects are kept in.
 */
export interface Visitor {
  readonly state: "visitor";
  readonly id: "visitor";
  readonly remaining: number;
  /** Where the visitor is with the tour, as the browser keeps it (app/account/tourKept.ts). */
  readonly tour: TourState;
}

/** Whom the app runs for. */
export type User = RunningAccount | Visitor;

/** Why the server sent the browser back to the app with `?refused=`: a sign-in it refused, or a trip to payment for which Razorpay did not answer. */
const refusals = ["sign-in-failed", "address-unproven", "payment-unavailable"] as const;
type Refusal = (typeof refusals)[number];

const isRefusal = (value: unknown): value is Refusal => refusals.some((refusal) => refusal === value);

/** The refusals of a sign-in. */
export type SignInRefusal = Exclude<Refusal, "payment-unavailable">;

/** What the gate shows: one of its pages, named by the code each page shows, or the app. */
export type Gate =
  | { readonly page: "signed-out" }
  | { readonly page: Refusal }
  | { readonly page: "lapsed"; readonly email: string }
  | { readonly page: "offline" }
  | { readonly page: "server-unreachable" }
  | { readonly page: "record-ended" }
  | { readonly page: "update" }
  /** With why a visitor's sign-in with Google failed, until they close the dialog that says it. */
  | { readonly page: "app"; readonly user: User; readonly refusal?: SignInRefusal };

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

/**
 * What the gate knows besides the check-in: whether the browser reports a connection, the time in
 * seconds since 1970, the kept record's account if its signature checks, and how many documents a
 * visitor may still add here: undefined where someone has signed in, and "unknown" when the browser's
 * storage cannot be read; and where a visitor here is with the tour.
 */
interface Fallback {
  readonly online: boolean;
  readonly now: number;
  readonly kept: RunningAccount | undefined;
  readonly visitor: number | undefined | "unknown";
  readonly visitorsTour: TourState;
}

/**
 * The gate after a check-in, while it shows `current` (docs/designs/accounts-and-offline.md,
 * Technical Plan, section 5). Online, the server's answer decides; one that retires this copy's
 * calls shows the update page. With no answer, a running app keeps running until its record's
 * good-until; before that the kept record opens the app, or the `record-ended` page once past its
 * good-until; with neither, the `offline` or `server-unreachable` page, by whether the browser
 * reports a connection. Where nobody has signed in, the visitor's app shows with no session and with
 * no answer (docs/designs/try-before-sign-in.md, section 2).
 */
export function nextGate(current: Gate | undefined, checkIn: CheckIn, fallback: Fallback): Gate {
  if (checkIn === "update") return { page: "update" };
  const answered = typeof checkIn === "string" ? undefined : withAnswer(current, checkIn);
  if (answered !== undefined) return answered;
  const visiting = visitorsGate(current, checkIn, fallback);
  if (visiting !== undefined) return visiting;
  // A refused sign-in's page stays until the person signs in, so they can read why.
  if (checkIn === "signed-out") return { page: refusedSignIn(current) ?? "signed-out" };
  return withNoAnswer(current, fallback);
}

/** Why the sign-in failed that `current` shows the page of, or a visitor's dialog, if either. */
function refusedSignIn(current: Gate | undefined): SignInRefusal | undefined {
  if (current?.page === "app") return current.refusal;
  return current?.page === "sign-in-failed" || current?.page === "address-unproven" ? current.page : undefined;
}

/**
 * The visitor's app, once the server answered with no account it can use; undefined where a page or
 * an account's app shows. A visitor's app that runs stays open while nothing says that somebody has
 * signed in on this browser: with no answer, or when the storage cannot be read.
 */
function visitorsGate(current: Gate | undefined, checkIn: CheckIn, { visitor, visitorsTour }: Fallback): Gate | undefined {
  if (current?.page === "app" && current.user.state !== "visitor") return undefined;
  if (current?.page === "app" && (visitor === "unknown" || checkIn !== "signed-out")) return current;
  if (typeof visitor !== "number") return undefined;
  const refusal = refusedSignIn(current);
  return { page: "app", user: { state: "visitor", id: "visitor", remaining: visitor, tour: visitorsTour }, ...(refusal !== undefined && { refusal }) };
}

/** The gate the server's answer decides; undefined for an answer whose record the app cannot use, which counts as none. */
function withAnswer(current: Gate | undefined, checkedIn: CheckedIn): Gate | undefined {
  // A trip to payment that failed is shown until the person goes back to the app.
  if (current?.page === "payment-unavailable") return current;
  if (checkedIn.state === "lapsed") return { page: "lapsed", email: checkedIn.email };
  const user = answered(checkedIn);
  return user === undefined ? undefined : { page: "app", user };
}

function withNoAnswer(current: Gate | undefined, { online, now, kept }: Fallback): Gate {
  const running = current?.page === "app" && current.user.state !== "visitor" ? current.user : kept;
  if (running === undefined) return { page: online ? "server-unreachable" : "offline" };
  return now > running.goodUntil ? { page: "record-ended" } : { page: "app", user: running };
}

/**
 * `current` with the free account or visitor it runs the app for at `remaining` documents left, when the claim
 * was theirs; as it is otherwise, since a claim that ends after another account came in
 * says nothing of that one.
 */
export function withRemaining(current: Gate | undefined, of: User["id"], remaining: number): Gate | undefined {
  if (current?.page !== "app" || current.user.state === "paid" || current.user.id !== of) return current;
  return { ...current, user: { ...current.user, remaining } };
}

/** `current` with the user it runs the app for at the tour's `tour`; as it is with no app, or once the tour button is hidden for good. */
export function withTour(current: Gate | undefined, tour: Exclude<TourState, "new">): Gate | undefined {
  if (current?.page !== "app" || current.user.tour === "hidden") return current;
  return { ...current, user: { ...current.user, tour } };
}

/** Whether `next` replaces the app that `current` runs: a page, or the app for somebody else. */
export const replacesApp = (current: Gate | undefined, next: Gate): boolean =>
  current?.page === "app" && (next.page !== "app" || next.user.id !== current.user.id);

/** Whether two gates show the same thing, so the app need not render again. Each account is made by `accountOf`, so its fields come in one order. */
export function sameGate(a: Gate | undefined, b: Gate): boolean {
  if (a?.page !== b.page) return false;
  if (a.page === "app" && b.page === "app") return a.refusal === b.refusal && JSON.stringify(a.user) === JSON.stringify(b.user);
  if (a.page === "lapsed" && b.page === "lapsed") return a.email === b.email;
  return true;
}

/** The page for the refusal `search`, the address's query, names, if any. */
export function refusalIn(search: string): Gate | undefined {
  const refused = new URLSearchParams(search).get("refused");
  return isRefusal(refused) ? { page: refused } : undefined;
}
