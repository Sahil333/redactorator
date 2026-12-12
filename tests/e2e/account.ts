// Accounts in the browser tests (docs/designs/accounts-and-offline.md, Technical Plan, section 11).
// Every test starts signed in as the shared account, which the global setup (setup.ts) signs in
// through the sign-in stand-in and gives a grant, so existing tests run as a paid account. A test
// that needs its own account starts signed out and signs in with `signInAs`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { signingInAs, type StandInIdentity } from "../../server/standins/oidc";

/** The test server's files, under `.test-data/`, which the server's start command empties first. */
const folder = ".test-data/e2e";
export const databasePath = `${folder}/accounts.sqlite`;
export const signedInState = `${folder}/signed-in.json`;
export const sharedAccountIdFile = `${folder}/shared-account-id`;

export const standIn = { clientId: "e2e-client", clientSecret: "e2e-client-secret", port: 4174 } as const;
const standInOrigin = `http://127.0.0.1:${standIn.port}`;
export const sessionSecret = "e2e-session-secret-for-the-tests-only";

/** The test server's settings for sign-in, beside its address and folders in playwright.config.ts. */
export const accountSettings = {
  DATABASE_PATH: databasePath,
  OIDC_ISSUER: `${standInOrigin}/`,
  OIDC_CLIENT_ID: standIn.clientId,
  OIDC_CLIENT_SECRET: standIn.clientSecret,
  OIDC_ALLOW_HTTP: "1",
  SESSION_SECRET: sessionSecret,
};

export const sharedAccount: StandInIdentity = { subject: "email|shared-test-account", email: "shared-test-account@example.com", verified: true };

/**
 * The shared account's id, which names its subfolder of the browser's storage and of a picked
 * folder. The global setup asks the server for it and writes it to `sharedAccountIdFile`, since
 * each run starts with an empty database and so a new id.
 */
export const sharedAccountId = (): string => readFileSync(sharedAccountIdFile, "utf8");

/** The id of the account `page` is signed in as, from the server's check-in. */
export async function accountIdOf(page: Page): Promise<string> {
  const answer: unknown = await (await page.request.get("/api/v1/account")).json();
  const id: unknown = typeof answer === "object" && answer !== null ? Reflect.get(answer, "id") : undefined;
  if (typeof id !== "string") throw new Error("The page is not signed in");
  return id;
}

/** For a test file whose tests start signed out. */
export const signedOut = { storageState: { cookies: [], origins: [] } };

/** A way of signing in that no other test uses: an address and subject with a random part. */
export function newIdentity(kind: "google" | "email" | "password", verified = true): StandInIdentity {
  const id = crypto.randomUUID();
  const prefix = { google: "google-oauth2", email: "email", password: "auth0" }[kind];
  return { subject: `${prefix}|${id}`, email: `person-${id}@example.com`, verified };
}

const signInRoute = "**/api/v1/auth/start";

/**
 * Has the next sign-in this page starts report `identity`: the server's redirect to the stand-in
 * gains the identity on the way. Playwright routes the first request of a redirect only, so it is
 * the server's answer that changes, not the request to the stand-in.
 */
export async function signingInNextAs(page: Page, identity: StandInIdentity): Promise<void> {
  await page.route(signInRoute, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    await route.fulfill({ response, headers: { ...response.headers(), location: signingInAs(response.headers().location ?? "", identity) } });
  });
}

/** Signs `identity` in through the stand-in, from the server's sign-in route, and lands on the page the server sends the browser back to. */
export async function signInAs(page: Page, identity: StandInIdentity): Promise<void> {
  await signingInNextAs(page, identity);
  await page.goto("/api/v1/auth/start");
  await page.unroute(signInRoute);
}

/** The account menu's button, which shows the signed-in address. */
export const accountButton = (page: Page) => page.getByRole("button", { name: /^Account: / });

/** Signs out through the account menu. */
export async function signOut(page: Page): Promise<void> {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
}

/** Runs the owner's `account` command, built by the server's start command, on the test server's database. */
export function account(...args: readonly string[]): string {
  return execFileSync("node", ["server/.build/cli.mjs", ...args], { env: { ...process.env, DATABASE_PATH: databasePath }, encoding: "utf8" });
}

/** How many documents the server has counted for the account at `email`, as `account show` prints it. */
export function countedFor(email: string): number {
  const counted = /^Counted: +(\d+) documents$/m.exec(account("show", email))?.[1];
  if (counted === undefined) throw new Error(`No account has the address ${email}`);
  return Number(counted);
}

/** Has the server count `n` documents for the account the page is signed in as, through the app's own claim, as adds made before would have. */
export async function documentsUsed(page: Page, n: number): Promise<void> {
  const ids = Array.from({ length: n }, () => crypto.randomUUID());
  const answer = await page.request.post("/api/v1/documents/claim", { data: { ids, allOrNothing: false }, headers: { Origin: new URL(page.url()).origin } });
  expect(answer.status()).toBe(200);
}

/** Makes the page's check-ins fail, as a server that does not answer, while the page itself still loads. */
export async function noAnswer(page: Page): Promise<void> {
  await page.route("**/api/v1/account", (route) => route.abort("connectionrefused"));
}
