import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import { createApp } from "./app";
import type { Config, RazorpaySettings, RecordKey } from "./config";
import { openDatabase, type Db } from "./db";
import { accountByEmail } from "./identity";
import { secondsNow } from "./plan";
import { codeControls, signingInAs, startOidcStandIn, type StandInIdentity } from "./standins/oidc";
import { razorpayControls, startRazorpayStandIn } from "./standins/razorpay";

// What the server's route tests share: the app on an in-memory database, the sign-in and Razorpay
// stand-ins on free ports, a clock the test moves, and a sign-in and a payment through them.

export const publicUrl = "http://app.test";
const clientId = "test-client";
const clientSecret = "test-client-secret";
export const sessionSecret = "a-test-session-secret-of-32-chars-or-more";

/** A key pair for the record, made as the tests run; `publicKey` checks what `privateKey` signs. */
export function recordKeyPair(): RecordKey & { readonly publicKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privateKey, publicKey, keyId: "unit-test" };
}

export const razorpayKey = { keyId: "rzp_test_unit", keySecret: "unit-key-secret" } as const;
export const webhookSecret = "unit-webhook-secret";
const planId = "plan_unit";

/** Razorpay's settings for a server that talks to the stand-in at `base`, whose pages are at `pages`. */
export const razorpaySettings = (base: string, pages = base): RazorpaySettings => ({
  ...razorpayKey,
  apiBase: new URL(base),
  webhookSecret,
  planId,
  checkoutUrl: new URL("v1/checkout/embedded", pages),
});

/** The `Set-Cookie` values of `response` as one `Cookie` header, names and values only. */
export const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

export interface TestServer {
  readonly app: Hono;
  readonly db: Db;
  readonly clock: { now: number };
  readonly recordKey: ReturnType<typeof recordKeyPair>;
  /** The sign-in stand-in's issuer. */
  readonly issuer: string;
  /** The sign-in stand-in's controls for the emailed code. */
  readonly codes: ReturnType<typeof codeControls>;
  /** A call from the app's own page to `path` with the JSON `body` and the cookies `cookie`. */
  readonly post: (path: string, body: unknown, cookie?: string) => Promise<Response>;
  /** The server's log, a line a request. */
  readonly logged: readonly string[];
  /** The Razorpay stand-in's API address, its pages' address, and its controls. */
  readonly razorpayBase: string;
  readonly razorpayPages: string;
  readonly razorpay: ReturnType<typeof razorpayControls>;
  /** The full sign-in of `identity`: the server's answer to the provider's return. */
  readonly signIn: (identity: StandInIdentity) => Promise<Response>;
  /** The return from the provider, for a test that changes it on the way. */
  readonly startSignIn: (identity: StandInIdentity) => Promise<{ readonly callback: URL; readonly cookie: string }>;
  /** Signs a new person in by an emailed code at `email`: their account's id, its session cookie, and a check-in with it. */
  readonly signedIn: (email: string) => Promise<{ readonly id: string; readonly cookie: string; readonly checkIn: () => Promise<Response> }>;
  /** A page navigation to `path` with `cookie`, which the server answers with a redirect: where to. */
  readonly navigate: (path: string, cookie: string) => Promise<string>;
  /** Starts checkout as the app's navigation does, which must answer the hand-off page: the page and the subscription its form names. */
  readonly checkout: (cookie: string) => Promise<{ readonly page: Response; readonly subscription: string }>;
  /** Razorpay's post back to the return for `subscription` with `fields`, with no cookie unless one is given: where the browser goes. */
  readonly returnFrom: (subscription: string, fields: Readonly<Record<string, string>>, cookie?: string) => Promise<string>;
  /** Checkout, Pay on the stand-in for the period given or a month from now, and the return: the subscription and where the browser went. */
  readonly pay: (cookie: string, period?: { readonly start: number; readonly end: number }) => Promise<{ readonly subscription: string; readonly to: string }>;
  readonly close: () => Promise<void>;
}

interface TestServerOptions {
  /** In place of the sign-in stand-in's address, for a test of a provider that cannot be reached. */
  readonly issuer?: string;
  /** In place of the Razorpay stand-in's address, for a test of Razorpay not answering. */
  readonly razorpayBase?: string;
  readonly clientIpHeader?: string;
  /** A server with payment off: no Razorpay settings, though the stand-in still runs, so a test can show nothing called it. */
  readonly paymentOff?: boolean;
}

export async function startTestServer({ issuer, razorpayBase, clientIpHeader, paymentOff = false }: TestServerOptions = {}): Promise<TestServer> {
  const standIn = await startOidcStandIn({ clientId, clientSecret, port: 0 });
  const razorpay = await startRazorpayStandIn({ ...razorpayKey, planId, port: 0 });
  const recordKey = recordKeyPair();
  const db = openDatabase(":memory:");
  const clock = { now: secondsNow() };
  const config: Config = {
    host: "127.0.0.1",
    port: 4173,
    heartbeatPort: undefined,
    appDir: fileURLToPath(new URL(".", import.meta.url)),
    dataFolder: "/nowhere",
    databasePath: ":memory:",
    publicUrl,
    provider: { issuer: issuer ?? standIn.issuer, clientId, clientSecret, allowHttp: true },
    clientIpHeader,
    sessionSecret,
    record: recordKey,
    panel: undefined,
    razorpay: paymentOff ? undefined : razorpaySettings(razorpayBase ?? razorpay.base, razorpay.pages),
  };
  const logged: string[] = [];
  const app = createApp(config, { db, log: (line) => logged.push(line), now: () => clock.now });

  async function startSignIn(identity: StandInIdentity) {
    const start = await app.request("/api/v1/auth/start");
    const provider = await fetch(signingInAs(start.headers.get("Location") ?? "", identity), { redirect: "manual" });
    return { callback: new URL(provider.headers.get("Location") ?? ""), cookie: cookiesOf(start) };
  }

  async function signIn(identity: StandInIdentity) {
    const { callback, cookie } = await startSignIn(identity);
    return app.request(`${callback.pathname}${callback.search}`, { headers: { Cookie: cookie } });
  }

  async function navigate(path: string, cookie: string) {
    const answer = await app.request(path, { headers: { Cookie: cookie } });
    if (answer.status !== 302) throw new Error(`${path} answered ${answer.status}, not a redirect`);
    return answer.headers.get("Location") ?? "";
  }

  const controls = razorpayControls(razorpay.base);

  async function checkout(cookie: string) {
    const page = await app.request("/api/v1/billing/checkout", { headers: { Cookie: cookie } });
    if (page.status !== 200) throw new Error(`checkout answered ${page.status}, not the hand-off page`);
    const subscription = /name="subscription_id" value="([^"]+)"/.exec(await page.clone().text())?.[1];
    if (subscription === undefined) throw new Error("the hand-off page names no subscription");
    return { page, subscription };
  }

  async function returnFrom(subscription: string, fields: Readonly<Record<string, string>>, cookie?: string) {
    const answer = await app.request(`/api/v1/billing/return/${subscription}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: "https://api.razorpay.com/", ...(cookie !== undefined && { Cookie: cookie }) },
      body: new URLSearchParams(fields).toString(),
    });
    if (answer.status !== 303) throw new Error(`the return answered ${answer.status}, not 303`);
    return answer.headers.get("Location") ?? "";
  }

  return {
    app,
    db,
    clock,
    recordKey,
    issuer: standIn.issuer,
    codes: codeControls(standIn.issuer),
    post: async (path, body, cookie) =>
      app.request(path, { method: "POST", headers: { Origin: publicUrl, "Content-Type": "application/json", ...(cookie !== undefined && { Cookie: cookie }) }, body: JSON.stringify(body) }),
    logged,
    razorpayBase: razorpay.base,
    razorpayPages: razorpay.pages,
    razorpay: controls,
    startSignIn,
    signIn,
    signedIn: async (email) => {
      const cookie = cookiesOf(await signIn({ subject: `email|${email}`, email, verified: true }));
      const id = accountByEmail(db, email)?.id ?? "";
      return { id, cookie, checkIn: async () => app.request("/api/v1/account", { headers: { Cookie: cookie } }) };
    },
    navigate,
    checkout,
    returnFrom,
    pay: async (cookie, period) => {
      const { subscription } = await checkout(cookie);
      return { subscription, to: await returnFrom(subscription, await controls.pay(subscription, period ?? {})) };
    },
    close: async () => {
      db.close();
      await standIn.close();
      await razorpay.close();
    },
  };
}
