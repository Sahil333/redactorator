import type { Brand } from "../../engine/model/brand";
import { isRecord } from "../../engine/model/guards";

// The app's only calls to the server (docs/designs/accounts-and-offline.md, section 2). Each sends
// the session cookie, which the browser adds, and nothing else: no referrer either.

/** The documents a free account may add, ever: the server's allowance (server/plan.ts), which the app's sentences name. */
export const freeDocuments = 10;

/** The 7 days after paid-until before an account locks: the server's grace (server/plan.ts), from which the app works out the lock date it shows. */
export const grace = 7 * 24 * 60 * 60;

/**
 * Whether this build shows payment: only the builds the tests and developers use, and not when
 * VITE_PAYMENT is "off". Every release build hides it. The payment release changes this line.
 */
// `?.` because the browser tests load this file in Node, through app/errors.ts, where there is no `import.meta.env`.
export const paymentShown = ["e2e", "development"].includes(import.meta.env?.MODE) && import.meta.env.VITE_PAYMENT !== "off";

/** The time now in whole seconds since 1970, as the server and the record count time. */
export const secondsNow = (): number => Math.floor(Date.now() / 1000);

/** The server's id for an account: `acct-` and 20 lowercase base32 characters. */
export type AccountId = Brand<string, "AccountId">;

/**
 * Where the account is with the tour (docs/designs/walkthrough.md, section 5): its offer not yet
 * answered, answered, or the account menu's tour button hidden for good.
 */
const tourStates = ["new", "answered", "hidden"] as const;
export type TourState = (typeof tourStates)[number];

/**
 * The account as the check-in answers it: a free account with the documents it may still add, a
 * paid one, each with its signed record, or a lapsed one. `tour` is undefined from a server that
 * does not say.
 */
export type CheckedIn = {
  /** The server's id for the account, never its address. */
  readonly id: AccountId;
  readonly email: string;
  readonly tour: TourState | undefined;
} & ({ readonly state: "free"; readonly remaining: number; readonly record: string } | { readonly state: "paid"; readonly record: string } | { readonly state: "lapsed" });

/** The check-in's outcome: the account, no session, this copy of the app too old for the server, or no answer the app can use. */
export type CheckIn = CheckedIn | "signed-out" | "update" | "no-answer";

/** Where the browser goes to sign in with Google; the server sends it on to Google, through the provider, and back to the app. */
export const googleSignInAddress = "/api/v1/auth/google";

/**
 * Where the browser goes to pay: the server answers its hand-off page, which posts on to Razorpay's
 * Hosted Checkout, and Razorpay sends the browser back to the app with `?payment=`. An account
 * already paying is sent back to the app.
 */
export const checkoutAddress = "/api/v1/billing/checkout";

/** Opened in a new tab: the server sends it on to Razorpay's page for the live subscription, where the person changes how they pay; that page does not come back. */
export const paymentMethodAddress = "/api/v1/billing/payment-method";

/** Opened in a new tab: the server checks that the invoice is one of the account's payments and sends it on to Razorpay's page for it. */
export const invoiceAddress = (invoice: Invoice): string => `/api/v1/billing/invoice/${invoice}`;

/** What the app says when our server gives no answer it can use, on the sign-in card and in "Your plan". */
export const noServer = "We can't reach our server. Try again shortly.";

const limit = 10_000;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

// The id names the account's folders, so nothing but the server's own shape is taken.
export const isAccountId = (value: unknown): value is AccountId => typeof value === "string" && /^acct-[a-z2-7]{20}$/.test(value);

/**
 * Whatever the app does not recognise, such as a proxy's error page, a public network's login page
 * or a 404 during a release, is no answer, as are a failed request, one that takes over 10 seconds
 * and a status of 500 or above.
 */
function outcome(status: number, body: unknown): CheckIn {
  if (!isRecord(body)) return "no-answer";
  if (status === 401 && body.error === "signed-out") return "signed-out";
  if (status === 200 && body.update === true) return "update";
  return (status === 200 ? accountIn(body) : undefined) ?? "no-answer";
}

/** The account a check-in's answer holds; a free account's with the documents it may still add. */
function accountIn(body: Readonly<Record<string, unknown>>): CheckedIn | undefined {
  const { id, email, record } = body;
  if (!isAccountId(id) || typeof email !== "string") return undefined;
  const tour = tourStates.find((state) => state === body.tour);
  if (body.state === "lapsed") return { id, email, tour, state: "lapsed" };
  if (typeof record !== "string") return undefined;
  if (body.state === "free") return isCount(body.remaining) ? { id, email, tour, state: "free", remaining: body.remaining, record } : undefined;
  return body.state === "paid" ? { id, email, tour, state: "paid", record } : undefined;
}

// A sign-out the server has not yet answered, so the session cookie is still in the browser. A view
// flag in the browser's storage, never anything about a document.
const pendingSignOut = "account-sign-out-pending";

/** Asks the server to clear the session cookie; true once it has. */
async function sendSignOut(): Promise<boolean> {
  try {
    const response = await fetch("/api/v1/auth/signout", { method: "POST", signal: AbortSignal.timeout(limit), referrerPolicy: "no-referrer" });
    return response.status === 204;
  } catch {
    return false;
  }
}

/** Signs out; true when the server answered. With no answer, the sign-out is sent again before each check-in until the server answers. */
export async function signOut(): Promise<boolean> {
  localStorage.setItem(pendingSignOut, "1");
  const answered = await sendSignOut();
  if (answered) localStorage.removeItem(pendingSignOut);
  return answered;
}

/** Whether a sign-out is still waiting for the server's answer. */
export const signOutPending = (): boolean => localStorage.getItem(pendingSignOut) !== null;

/** A new sign-in replaces the session cookie, so a sign-out still waiting would only end the new session. */
export const forgetPendingSignOut = (): void => localStorage.removeItem(pendingSignOut);

export async function checkIn(): Promise<CheckIn> {
  if (signOutPending()) {
    if (!(await sendSignOut())) return "signed-out";
    localStorage.removeItem(pendingSignOut);
  }
  try {
    // The limit covers reading the body too.
    const response = await fetch("/api/v1/account", { signal: AbortSignal.timeout(limit), cache: "no-store", referrerPolicy: "no-referrer" });
    const body: unknown = await response.json();
    return outcome(response.status, body);
  } catch {
    return "no-answer";
  }
}

/**
 * Records the account's answer to the tour's offer, or that it hid the tour button. Nothing is
 * tried again: with no answer the next check-in still says where the account is.
 */
export async function sendTour(tour: Exclude<TourState, "new">): Promise<void> {
  try {
    await fetch("/api/v1/account/tour", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tour }),
      signal: AbortSignal.timeout(limit),
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
  } catch {
    // No answer changes nothing on the server.
  }
}

/** What the server granted of a claim, and how many documents the account may still add. */
export interface Granted {
  readonly granted: readonly string[];
  readonly remaining: number;
}

export const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

/**
 * Asks the server to count the document ids `ids` for a free account. "turned-away" when the
 * server answers 401 or 403, as for a session that ended or an account that lapsed; every other
 * answer but a granted claim, including a failed request and one that takes over 10 seconds, is no
 * answer.
 */
export async function claim(ids: readonly string[], allOrNothing: boolean): Promise<Granted | "turned-away" | "no-answer"> {
  try {
    const response = await fetch("/api/v1/documents/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, allOrNothing }),
      signal: AbortSignal.timeout(limit),
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (response.status === 401 || response.status === 403) return "turned-away";
    const body: unknown = await response.json();
    return response.status === 200 && isRecord(body) && isStrings(body.granted) && isCount(body.remaining) ? { granted: body.granted, remaining: body.remaining } : "no-answer";
  } catch {
    return "no-answer";
  }
}

const codeSentRefusals = ["bad-address", "too-many-codes", "provider-unreachable"] as const;
const codeSignInRefusals = ["bad-request", "wrong-code", "code-expired", "too-many-codes", "provider-unreachable", "sign-in-failed"] as const;

/** What asking for an emailed code came to: sent, or why not, as the server words it; "no-answer" when our server gave none. */
export type CodeSent = "sent" | (typeof codeSentRefusals)[number] | "no-answer";

/** What offering an emailed code came to: signed in, or why not, as the server words it; "no-answer" when our server gave none. */
export type CodeSignIn = "signed-in" | (typeof codeSignInRefusals)[number] | "no-answer";

/**
 * Sends `body` to the sign-in call at `path`: "done" for its `204`, the server's fixed word among
 * `refusals`, or "no-answer" for a failed request, one that takes over 10 seconds, or an answer
 * the app does not recognise.
 */
async function signInCall<Refusal extends string>(path: string, body: object, refusals: readonly Refusal[]): Promise<Refusal | "done" | "no-answer"> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(limit),
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (response.status === 204) return "done";
    const answer: unknown = await response.json();
    return refusals.find((refusal) => isRecord(answer) && answer.error === refusal) ?? "no-answer";
  } catch {
    return "no-answer";
  }
}

/** Has the server email a sign-in code to `email`; the server keeps the address in a cookie of its own for the code that follows. */
export async function sendCode(email: string): Promise<CodeSent> {
  const outcome = await signInCall("/api/v1/auth/code", { email }, codeSentRefusals);
  return outcome === "done" ? "sent" : outcome;
}

/** Signs in with the code emailed to the address this browser asked for. */
export async function signInWithCode(code: string): Promise<CodeSignIn> {
  const outcome = await signInCall("/api/v1/auth/code/sign-in", { code }, codeSignInRefusals);
  return outcome === "done" ? "signed-in" : outcome;
}

/** A Razorpay invoice's id, which names the invoice's address: `inv_` and letters or digits only. */
type Invoice = Brand<string, "Invoice">;

const isInvoice = (value: unknown): value is Invoice => typeof value === "string" && /^inv_[A-Za-z0-9]+$/.test(value);

/** One payment of "Your plan": when an invoice was paid, in seconds since 1970, and the amount, in the currency's smallest unit. */
export interface PlanPayment {
  readonly paidAt: number;
  readonly amount: number;
  readonly currency: string;
  readonly refunded: boolean;
  readonly invoice: Invoice;
}

/** What "Your plan" shows besides the record: whether a subscription can still charge, and the payments, newest first. */
export interface Plan {
  readonly live: boolean;
  readonly payments: readonly PlanPayment[];
}

function paymentIn(value: unknown): PlanPayment | undefined {
  if (!isRecord(value)) return undefined;
  const { paidAt, amount, currency, refunded, invoice } = value;
  if (!isCount(paidAt) || !isCount(amount) || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) || typeof refunded !== "boolean" || !isInvoice(invoice)) return undefined;
  return { paidAt, amount, currency, refunded, invoice };
}

function planIn(body: unknown): Plan | undefined {
  if (!isRecord(body) || (body.subscription !== "live" && body.subscription !== "none") || !Array.isArray(body.payments)) return undefined;
  const payments = body.payments.map(paymentIn);
  return payments.every((payment) => payment !== undefined) ? { live: body.subscription === "live", payments } : undefined;
}

/**
 * Reads "Your plan" from the server, which answers from its own rows. "turned-away" when it answers
 * 401 or 403, as for a session that ended or an account that lapsed; anything else it cannot use,
 * a failed request and one that takes over 10 seconds, is no answer.
 */
export async function plan(): Promise<Plan | "turned-away" | "no-answer"> {
  try {
    const response = await fetch("/api/v1/billing/plan", { signal: AbortSignal.timeout(limit), cache: "no-store", referrerPolicy: "no-referrer" });
    if (response.status === 401 || response.status === 403) return "turned-away";
    return (response.status === 200 ? planIn(await response.json()) : undefined) ?? "no-answer";
  } catch {
    return "no-answer";
  }
}

/** The server reads Razorpay and cancels in it before it answers, each call within 10 seconds of its own. */
const cancelLimit = 30_000;

/**
 * Cancels the plan at once: "cancelled" for the server's 204, also when nothing was live;
 * "payment-unavailable" when Razorpay did not answer and nothing changed; "turned-away" for a 401 or
 * 403; and no answer for anything else. It carries the session cookie and the `Origin` the browser
 * adds, and no body.
 */
export async function cancelPlan(): Promise<"cancelled" | "payment-unavailable" | "turned-away" | "no-answer"> {
  try {
    const response = await fetch("/api/v1/billing/cancel", { method: "POST", signal: AbortSignal.timeout(cancelLimit), cache: "no-store", referrerPolicy: "no-referrer" });
    if (response.status === 204) return "cancelled";
    if (response.status === 401 || response.status === 403) return "turned-away";
    const body: unknown = await response.json();
    return response.status === 502 && isRecord(body) && body.error === "payment-unavailable" ? "payment-unavailable" : "no-answer";
  } catch {
    return "no-answer";
  }
}
