import type { AccountId, AccountState, CheckedIn, CheckIn } from "./client";

/** The account the app runs for: free or paid. */
export interface RunningAccount {
  readonly id: AccountId;
  readonly email: string;
  readonly state: Exclude<AccountState, "lapsed">;
}

/** Why the server refused a sign-in, as it names it in the address it sends the browser back to. */
const refusals = ["sign-in-failed", "address-unproven"] as const;
type Refusal = (typeof refusals)[number];

export const isRefusal = (value: unknown): value is Refusal => refusals.some((refusal) => refusal === value);

/** What the gate shows: one of its pages, named by the code each page shows, or the app. */
export type Gate =
  | { readonly page: "signed-out" }
  | { readonly page: Refusal }
  | { readonly page: "lapsed"; readonly email: string }
  | { readonly page: "offline" }
  | { readonly page: "server-unreachable" }
  | { readonly page: "app"; readonly account: RunningAccount };

export type AccountPage = Exclude<Gate, { readonly page: "app" }>;

function forAccount({ id, state, email }: CheckedIn): Gate {
  return state === "lapsed" ? { page: "lapsed", email } : { page: "app", account: { id, email, state } };
}

/**
 * The gate after a check-in, while it shows `current`. A check-in with no answer changes nothing
 * once the app runs; before that it shows `offline` or `server-unreachable`, by whether the
 * browser reports a connection.
 */
export function nextGate(current: Gate | undefined, checkIn: CheckIn, online: boolean): Gate {
  // A refused sign-in's page stays until the person signs in, so they can read why.
  if (checkIn === "signed-out") return current !== undefined && isRefusal(current.page) ? current : { page: "signed-out" };
  if (checkIn !== "no-answer") return forAccount(checkIn);
  if (current?.page === "app") return current;
  return { page: online ? "server-unreachable" : "offline" };
}

/** Whether `next` replaces the app that `current` runs: a page, or the app for another account. */
export const replacesApp = (current: Gate | undefined, next: Gate): boolean =>
  current?.page === "app" && (next.page !== "app" || next.account.id !== current.account.id);

/** Whether two gates show the same thing, so the app need not render again. */
export function sameGate(a: Gate | undefined, b: Gate): boolean {
  if (a?.page !== b.page) return false;
  if (a.page === "app" && b.page === "app") return a.account.id === b.account.id && a.account.email === b.account.email && a.account.state === b.account.state;
  if (a.page === "lapsed" && b.page === "lapsed") return a.email === b.email;
  return true;
}

/** The page for the refusal `search`, the address's query, names, if any. */
export function refusalIn(search: string): Gate | undefined {
  const refused = new URLSearchParams(search).get("refused");
  return isRefusal(refused) ? { page: refused } : undefined;
}
