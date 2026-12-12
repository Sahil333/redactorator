import type { Brand } from "../../engine/model/brand";
import { isRecord } from "../../engine/model/guards";

// The app's only calls to the server (docs/designs/accounts-and-offline.md, section 2). Each sends
// the session cookie, which the browser adds, and nothing else: no referrer either.

const states = ["free", "paid", "lapsed"] as const;

export type AccountState = (typeof states)[number];

/** The server's id for an account: `acct-` and 20 lowercase base32 characters. */
export type AccountId = Brand<string, "AccountId">;

export interface CheckedIn {
  /** The server's id for the account, never its address. */
  readonly id: AccountId;
  readonly state: AccountState;
  readonly email: string;
}

/** The check-in's outcome: the account, no session, or no answer the app can use. */
export type CheckIn = CheckedIn | "signed-out" | "no-answer";

/** Where the browser goes to sign in; the server sends it on to the sign-in page and back to the app. */
export const signInAddress = "/api/v1/auth/start";

const limit = 10_000;

const isState = (value: unknown): value is AccountState => states.some((state) => state === value);

// The id names the account's folder from slice 3, so nothing but the server's own shape is taken.
export const isAccountId = (value: unknown): value is AccountId => typeof value === "string" && /^acct-[a-z2-7]{20}$/.test(value);

/**
 * Whatever the app does not recognise, such as a proxy's error page, a public network's login page
 * or a 404 during a release, is no answer, as are a failed request, one that takes over 10 seconds
 * and a status of 500 or above.
 */
function outcome(status: number, body: unknown): CheckIn {
  if (!isRecord(body)) return "no-answer";
  if (status === 401 && body.error === "signed-out") return "signed-out";
  if (status === 200 && isAccountId(body.id) && isState(body.state) && typeof body.email === "string") return { id: body.id, state: body.state, email: body.email };
  return "no-answer";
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

/** Signs out. With no answer, the sign-out is sent again before each check-in until the server answers. */
export async function signOut(): Promise<void> {
  localStorage.setItem(pendingSignOut, "1");
  if (await sendSignOut()) localStorage.removeItem(pendingSignOut);
}

/** A new sign-in replaces the session cookie, so a sign-out still waiting would only end the new session. */
export const forgetPendingSignOut = (): void => localStorage.removeItem(pendingSignOut);

export async function checkIn(): Promise<CheckIn> {
  if (localStorage.getItem(pendingSignOut) !== null) {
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
