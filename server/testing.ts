import { fileURLToPath } from "node:url";
import type { Hono } from "hono";
import { createApp } from "./app";
import type { Config } from "./config";
import { openDatabase, type Db } from "./db";
import { secondsNow } from "./plan";
import { signingInAs, startOidcStandIn, type StandInIdentity } from "./standins/oidc";

// What the server's route tests share: the app on an in-memory database, the sign-in stand-in on
// a free port, a clock the test moves, and a sign-in through both.

export const publicUrl = "http://app.test";
const clientId = "test-client";
const clientSecret = "test-client-secret";
export const sessionSecret = "a-test-session-secret-of-32-chars-or-more";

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
  /** The full sign-in of `identity`: the server's answer to the provider's return. */
  readonly signIn: (identity: StandInIdentity) => Promise<Response>;
  /** The return from the provider, for a test that changes it on the way. */
  readonly startSignIn: (identity: StandInIdentity) => Promise<{ readonly callback: URL; readonly cookie: string }>;
  readonly close: () => Promise<void>;
}

/** `issuer` replaces the stand-in's address, for a test of a provider that cannot be reached. */
export async function startTestServer({ issuer }: { readonly issuer?: string } = {}): Promise<TestServer> {
  const standIn = await startOidcStandIn({ clientId, clientSecret, port: 0 });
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
    sessionSecret,
  };
  const app = createApp(config, { db, log: () => undefined, now: () => clock.now });

  async function startSignIn(identity: StandInIdentity) {
    const start = await app.request("/api/v1/auth/start");
    const provider = await fetch(signingInAs(start.headers.get("Location") ?? "", identity), { redirect: "manual" });
    return { callback: new URL(provider.headers.get("Location") ?? ""), cookie: cookiesOf(start) };
  }

  return {
    app,
    db,
    clock,
    startSignIn,
    signIn: async (identity) => {
      const { callback, cookie } = await startSignIn(identity);
      return app.request(`${callback.pathname}${callback.search}`, { headers: { Cookie: cookie } });
    },
    close: async () => {
      db.close();
      await standIn.close();
    },
  };
}
