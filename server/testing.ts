import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import { createApp } from "./app";
import { storedCustomer } from "./billing";
import type { Config, RecordKey, StripeSettings } from "./config";
import { openDatabase, type Db } from "./db";
import { accountByEmail } from "./identity";
import { secondsNow } from "./plan";
import { codeControls, signingInAs, startOidcStandIn, type StandInIdentity } from "./standins/oidc";
import { standInControls, startStripeStandIn } from "./standins/stripe";

// What the server's route tests share: the app on an in-memory database, the sign-in and Stripe
// stand-ins on free ports, a clock the test moves, and a sign-in through both.

export const publicUrl = "http://app.test";
const clientId = "test-client";
const clientSecret = "test-client-secret";
export const sessionSecret = "a-test-session-secret-of-32-chars-or-more";

/** A key pair for the record, made as the tests run; `publicKey` checks what `privateKey` signs. */
export function recordKeyPair(): RecordKey & { readonly publicKey: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privateKey, publicKey, keyId: "unit-test" };
}

const stripeSecretKey = "sk_test_unit";
export const webhookSecret = "whsec_test";

/** Stripe's settings for a server that talks to the stand-in at `base`. */
export const stripeSettings = (base: string, testClock?: string): StripeSettings => ({ secretKey: stripeSecretKey, apiBase: new URL(base), webhookSecret, priceId: "price_unit", testClock });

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
  /** The Stripe stand-in's address and its controls. */
  readonly stripeBase: string;
  readonly stripe: ReturnType<typeof standInControls>;
  /** The full sign-in of `identity`: the server's answer to the provider's return. */
  readonly signIn: (identity: StandInIdentity) => Promise<Response>;
  /** The return from the provider, for a test that changes it on the way. */
  readonly startSignIn: (identity: StandInIdentity) => Promise<{ readonly callback: URL; readonly cookie: string }>;
  /** Signs a new person in by an emailed code at `email`: their account's id, its session cookie, and a check-in with it. */
  readonly signedIn: (email: string) => Promise<{ readonly id: string; readonly cookie: string; readonly checkIn: () => Promise<Response> }>;
  /** A page navigation to `path` with `cookie`, which the server answers with a redirect: where to. */
  readonly navigate: (path: string, cookie: string) => Promise<string>;
  /** Pays through checkout on the stand-in's page, which completes at once, and comes back: the account's Stripe customer. */
  readonly pay: (cookie: string, accountId: string) => Promise<string>;
  readonly close: () => Promise<void>;
}

interface TestServerOptions {
  /** In place of the sign-in stand-in's address, for a test of a provider that cannot be reached. */
  readonly issuer?: string;
  /** In place of the Stripe stand-in's address, for a test of Stripe not answering. */
  readonly stripeBase?: string;
  /** The real suite's setting. */
  readonly testClock?: string;
  readonly clientIpHeader?: string;
}

export async function startTestServer({ issuer, stripeBase, testClock, clientIpHeader }: TestServerOptions = {}): Promise<TestServer> {
  const standIn = await startOidcStandIn({ clientId, clientSecret, port: 0 });
  const stripe = await startStripeStandIn({ secretKey: stripeSecretKey, port: 0 });
  const recordKey = recordKeyPair();
  const db = openDatabase(":memory:");
  const clock = { now: secondsNow() };
  const config: Config = {
    host: "127.0.0.1",
    port: 4173,
    appDir: fileURLToPath(new URL(".", import.meta.url)),
    dataFolder: "/nowhere",
    databasePath: ":memory:",
    publicUrl,
    provider: { issuer: issuer ?? standIn.issuer, clientId, clientSecret, allowHttp: true },
    clientIpHeader,
    sessionSecret,
    record: recordKey,
    stripe: stripeSettings(stripeBase ?? stripe.base, testClock),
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
    stripeBase: stripe.base,
    stripe: standInControls(stripe.base),
    startSignIn,
    signIn,
    signedIn: async (email) => {
      const cookie = cookiesOf(await signIn({ subject: `email|${email}`, email, verified: true }));
      const id = accountByEmail(db, email)?.id ?? "";
      return { id, cookie, checkIn: async () => app.request("/api/v1/account", { headers: { Cookie: cookie } }) };
    },
    navigate,
    pay: async (cookie, accountId) => {
      const checkout = await navigate("/api/v1/billing/checkout", cookie);
      const back = (await fetch(checkout, { redirect: "manual" })).headers.get("Location") ?? "";
      await navigate(new URL(back).pathname, cookie);
      return storedCustomer(db, accountId) ?? "";
    },
    close: async () => {
      db.close();
      await standIn.close();
      await stripe.close();
    },
  };
}
