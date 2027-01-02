// Accounts in the browser tests (docs/designs/accounts-and-offline.md, Technical Plan, section 11).
// Every test starts signed in as the shared account, which the global setup (setup.ts) signs in
// through the sign-in stand-in and gives a grant, so existing tests run as a paid account. A test
// that needs its own account starts signed out and signs in with `signInAs`. The payment-off
// browser run (playwright.signup.config.ts) starts its server with `signupSettings` and signs nobody in.
import { execFileSync } from "node:child_process";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Page, type Route } from "@playwright/test";
import Database from "better-sqlite3";
import { SignJWT, type JWTPayload } from "jose";
import { codeControls, signingInAs, type StandInIdentity } from "../../server/standins/oidc";
import { razorpayControls } from "../../server/standins/razorpay";
import { testRecordKeyId } from "./recordKeys";

/** The test server's files, under `.test-data/`, which the server's start command empties first. */
const folder = ".test-data/e2e";
export const databasePath = `${folder}/accounts.sqlite`;
export const signedInState = `${folder}/signed-in.json`;
export const sharedAccountIdFile = `${folder}/shared-account-id`;

// The stand-ins' ports, 4174 and 4175 unless E2E_SIGN_IN_PORT and E2E_RAZORPAY_PORT name others, for a
// run while another checkout holds them, as E2E_PORT does for the app's.
export const standIn = { clientId: "e2e-client", clientSecret: "e2e-client-secret", port: Number(process.env.E2E_SIGN_IN_PORT ?? "4174") } as const;
const standInOrigin = `http://127.0.0.1:${standIn.port}`;
export const sessionSecret = "e2e-session-secret-for-the-tests-only";

/** The Razorpay stand-in, on a port of its own beside the app's and the sign-in stand-in's. */
export const razorpayStandIn = { port: Number(process.env.E2E_RAZORPAY_PORT ?? "4175"), keyId: "rzp_test_e2e", keySecret: "e2e-key-secret", webhookSecret: "e2e-webhook-secret", planId: "plan_e2e" } as const;
const razorpayApi = `http://127.0.0.1:${razorpayStandIn.port}`;
/**
 * Where the stand-in's pages are, Hosted Checkout among them: `localhost`, another site than the
 * app's `127.0.0.1`, so Razorpay's post back carries no session cookie, as in production.
 */
export const razorpayPagesOrigin = `http://localhost:${razorpayStandIn.port}`;

/** The record's test private key, whose public half the test build takes (tests/e2e/recordKeys.ts). */
export const recordPrivateKey = "tests/e2e/keys/record-test.private.pem";

/** The test server's settings for sign-in, payment and the record, beside its address and folders in playwright.config.ts. */
export const accountSettings = {
  DATABASE_PATH: databasePath,
  OIDC_ISSUER: `${standInOrigin}/`,
  OIDC_CLIENT_ID: standIn.clientId,
  OIDC_CLIENT_SECRET: standIn.clientSecret,
  OIDC_ALLOW_HTTP: "1",
  SESSION_SECRET: sessionSecret,
  RECORD_PRIVATE_KEY: recordPrivateKey,
  RECORD_KEY_ID: testRecordKeyId,
  RAZORPAY_KEY_ID: razorpayStandIn.keyId,
  RAZORPAY_KEY_SECRET: razorpayStandIn.keySecret,
  RAZORPAY_WEBHOOK_SECRET: razorpayStandIn.webhookSecret,
  RAZORPAY_PLAN_ID: razorpayStandIn.planId,
  RAZORPAY_API_BASE: razorpayApi,
  RAZORPAY_CHECKOUT_URL: `${razorpayPagesOrigin}/v1/checkout/embedded`,
};

/**
 * The payment-off server's settings (docs/designs/sign-up-only.md): `accountSettings` with payment
 * off. The Razorpay settings are empty, not left out, so one in a developer's own shell cannot stop
 * the server.
 */
export const signupSettings = {
  ...accountSettings,
  PAYMENT: "off",
  RAZORPAY_KEY_ID: "",
  RAZORPAY_KEY_SECRET: "",
  RAZORPAY_WEBHOOK_SECRET: "",
  RAZORPAY_PLAN_ID: "",
  RAZORPAY_API_BASE: "",
  RAZORPAY_CHECKOUT_URL: "",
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

// Auth0's own page, which no page of the app links to, and Google through it.
const signInRoute = /\/api\/v1\/auth\/(start|google)$/;

const checkIns = "**/api/v1/account";

/**
 * Has the account that next signs in on `page` answer the tour's offer through the server before
 * the app first asks about it, so the projects page shows with no offer, as it did before the tour
 * (docs/designs/walkthrough.md, section 9). The answer goes as the app's own check-in is about to
 * leave, once a session is there to send it with; the check-in itself goes on unchanged.
 */
async function answeringTourOffer(page: Page): Promise<void> {
  const answer = async (route: Route) => {
    const answered = await page.request.post("/api/v1/account/tour", { data: { tour: "answered" }, headers: { Origin: new URL(route.request().url()).origin } });
    if (answered.status() === 204) await page.unroute(checkIns, answer);
    await route.fallback();
  };
  await page.route(checkIns, answer);
}

/** How a test signs in: by default as an account that has answered the tour's offer; with `offer`, as one that has not. */
interface SignInOptions {
  readonly offer?: boolean;
}

/**
 * Has the next sign-in this page starts report `identity`: the server's redirect to the stand-in
 * gains the identity on the way. Playwright routes the first request of a redirect only, so it is
 * the server's answer that changes, not the request to the stand-in. The stand-in refuses a
 * Google sign-in for an identity that is not Google's. The account answers the tour's offer unless
 * `offer` says otherwise.
 */
export async function signingInNextAs(page: Page, identity: StandInIdentity, { offer = false }: SignInOptions = {}): Promise<void> {
  if (!offer) await answeringTourOffer(page);
  await page.route(signInRoute, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    await route.fulfill({ response, headers: { ...response.headers(), location: signingInAs(response.headers().location ?? "", identity) } });
  });
}

/** Signs `identity` in through the stand-in, from the server's sign-in route, and lands on the page the server sends the browser back to. */
export async function signInAs(page: Page, identity: StandInIdentity, options: SignInOptions = {}): Promise<void> {
  await signingInNextAs(page, identity, options);
  await page.goto("/api/v1/auth/start");
  await page.unroute(signInRoute);
}

/**
 * Makes the browser one where somebody has signed in, as a folder named like an account's in
 * Chrome's private storage tells the app (docs/designs/try-before-sign-in.md, section 2), so a
 * signed-out test gets the sign-in page and not the visitor's app. It is made from a static file's
 * address, so that no script of the app runs first.
 */
export async function signedInBefore(page: Page): Promise<void> {
  await page.goto("/favicon.svg");
  await page.evaluate(async () => void (await (await navigator.storage.getDirectory()).getDirectoryHandle(`acct-${"a".repeat(20)}`, { create: true })));
}

/** The sign-in page's heading. */
export const signInHeading = (page: Page) => page.getByRole("heading", { name: "Sign in", exact: true });

/** The sign-in stand-in's controls for the emailed code: the code it "sent", and its answers. */
export const codes = codeControls(`${standInOrigin}/`);

/** Asks for a code at `email` on the sign-in card, and lands on its second step. */
export async function askForCode(page: Page, email: string): Promise<void> {
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

/** Signs in with an emailed code at `email` on the sign-in card, typing the code the stand-in sent, and waits for the app, or for `shows`. */
export async function signInWithCode(page: Page, email: string, shows = accountButton(page)): Promise<void> {
  await answeringTourOffer(page);
  await askForCode(page, email);
  await typeSentCode(page, email);
  await expect(shows).toBeVisible();
}

/** Types the code the stand-in sent to `email` on the sign-in card's second step, and presses "Sign in". */
export async function typeSentCode(page: Page, email: string): Promise<void> {
  await page.getByLabel("Code").fill((await codes.sent(email)).code);
  await signInCard(page).getByRole("button", { name: "Sign in", exact: true }).click();
}

/** The sign-in card, on the sign-in page or in the visitor's dialog, whichever step it shows. */
const signInCard = (page: Page) => page.getByRole("region").filter({ has: page.locator("#gate-heading") });

/** The account menu's round button, named for the signed-in address. */
export const accountButton = (page: Page) => page.getByRole("button", { name: /^Account: / });

/** Signs out through the account menu. */
export async function signOut(page: Page): Promise<void> {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(signInHeading(page)).toBeVisible();
}

/** Runs the owner's `account` command, built by the server's start command, on the test server's database and the Razorpay stand-in. */
export function account(...args: readonly string[]): string {
  const { DATABASE_PATH, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_API_BASE } = accountSettings;
  return execFileSync("node", ["server/.build/cli.mjs", ...args], { env: { ...process.env, DATABASE_PATH, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_API_BASE }, encoding: "utf8" });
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

/** The Razorpay stand-in's controls, which the global setup started. */
export const razorpay = razorpayControls(`${razorpayApi}/`);

/** The account's subscriptions, newest first, as `account show` prints them. */
export function subscriptionsOf(email: string): readonly { readonly id: string; readonly status: string }[] {
  return [...account("show", email).matchAll(/^Razorpay: +(sub_\S+) (\S+)(?: as a duplicate)?,/gm)].map(([, id, status]) => ({ id: id ?? "", status: status ?? "" }));
}

/** A period Razorpay bills: seconds since 1970, from `start` to `end`. */
interface Period {
  readonly start: number;
  readonly end: number;
}

/** Starts checkout for the account `page` is signed in as, as the app's navigation does, without leaving for Razorpay: the subscription the server stored. */
export async function startedCheckout(page: Page): Promise<string> {
  // Checkout stores the subscription and answers the hand-off page, which this request does not submit.
  const handOff = await page.request.get("/api/v1/billing/checkout", { maxRedirects: 0 });
  expect(handOff.status()).toBe(200);
  const subscription = /name="subscription_id" value="([^"]+)"/.exec(await handOff.text())?.[1];
  if (subscription === undefined) throw new Error("The hand-off page names no subscription");
  return subscription;
}

/**
 * Has the server's database say the subscription was made `seconds` earlier than it was: the
 * server's clock is the real one, so a test that needs a checkout hours old moves the checkout.
 */
export function madeEarlier(subscription: string, seconds: number): void {
  const db = new Database(databasePath);
  try {
    db.prepare("update razorpay_subscriptions set created_at = created_at - ? where id = ?").run(seconds, subscription);
  } finally {
    db.close();
  }
}

/**
 * Gives the account `page` is signed in as a subscription paid through the stand-in for `paid`,
 * then a renewal for each of `renewals`, paid or failed, and comes back through the server's return,
 * as Razorpay's page does, so the server has read it all. The subscription's id.
 */
export async function subscribedAs(page: Page, paid: Period, renewals: readonly (Period & { readonly paid: boolean })[] = []): Promise<string> {
  const subscription = await startedCheckout(page);
  const fields = await razorpay.pay(subscription, paid);
  for (const renewal of renewals) await razorpay.renew(subscription, renewal);
  const back = await page.request.post(`/api/v1/billing/return/${subscription}`, { form: fields, maxRedirects: 0 });
  expect(back.status()).toBe(303);
  return subscription;
}

/** A date as the app writes it. */
export const dateOf = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * What the app says on the way back from Razorpay, word for word (docs/designs/payments-razorpay.md,
 * sentences S8 to S12): `wentThrough` for a plan paid until `until`, which names the last
 * day paid, the day of a second before.
 */
export const paymentSentences = {
  wentThrough: (until: number) => `Your payment went through. Your plan is paid until the end of ${dateOf(until - 1)}, and then renews.`,
  notYetConfirmed: "Razorpay has not yet confirmed your payment. This can take a few minutes; the app checks again by itself.",
  couldNotConfirm: "We could not confirm your payment yet. If you paid, your plan starts as soon as Razorpay confirms it; you don't need to pay again.",
  didNotGoThrough: "Your payment did not go through. Try again, or pay another way.",
  leftBeforePaying: "You left Razorpay's page before paying. Nothing was charged.",
} as const;

/** The time now in whole seconds since 1970, as the server and the record count time. */
export const secondsNow = (): number => Math.floor(Date.now() / 1000);
export const day = 24 * 60 * 60;

/** The end of a grant until `date`, a day written YYYY-MM-DD: midnight in India as the next day begins, as `account grant` gives it. */
export const grantEnd = (date: string): number => Date.parse(`${date}T00:00:00+05:30`) / 1000 + day;

/** A record signed with the test key, or with a key of another id or none the app knows, carrying exactly `claims`. */
export async function signedRecord(claims: JWTPayload, signer: "test-key" | "unknown-key" = "test-key"): Promise<string> {
  const key = signer === "test-key" ? createPrivateKey(readFileSync(recordPrivateKey)) : generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  return new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: signer === "test-key" ? testRecordKeyId : "unknown" }).sign(key);
}

/** What the app keeps of its record in IndexedDB, as `page` reads it; undefined when there is none. */
export const keptRecordOf = (page: Page): Promise<unknown> => page.evaluate(() => keyValue("get", "account-record"));

/** Keeps `value` as the app's record, in place of what was there; undefined forgets it. */
export const keepRecordAs = (page: Page, value: unknown): Promise<unknown> => page.evaluate((value) => keyValue(value === undefined ? "delete" : "put", "account-record", value), value);

/** The folder handle the app keeps for `accountId`, if any, as whether there is one. */
export const keepsFolderFor = async (page: Page, accountId: string): Promise<boolean> => (await page.evaluate((key) => keyValue("get", key), `projects-folder/${accountId}`)) !== undefined;

// Runs in the page: one request on the app's IndexedDB store (app/keyValue.ts).
declare function keyValue(action: "get" | "put" | "delete", key: string, value?: unknown): Promise<unknown>;

/** Makes `keyValue` above available in `page`, before the app loads. */
export async function withKeyValue(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.set(globalThis, "keyValue", (action: "get" | "put" | "delete", key: string, value?: unknown) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("redactorator", 1);
        opening.onupgradeneeded = () => opening.result.createObjectStore("handles");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const store = opening.result.transaction("handles", action === "get" ? "readonly" : "readwrite").objectStore("handles");
          const asked = action === "get" ? store.get(key) : action === "put" ? store.put(value, key) : store.delete(key);
          asked.onsuccess = () => {
            opening.result.close();
            resolve(action === "get" ? asked.result : undefined);
          };
          asked.onerror = () => reject(asked.error);
        };
      }),
    );
  });
}
