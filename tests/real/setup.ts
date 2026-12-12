import { execSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import Stripe from "stripe";
import { recordPrivateKey } from "../e2e/account";
import { testRecordKeyId } from "../e2e/recordKeys";
import { realDatabasePath, realSettings } from "./settings";

// The real suite's global setup (docs/designs/accounts-and-offline.md, entry 78). It starts the
// server itself rather than through Playwright's webServer, which starts before any global setup:
// the server needs the webhook's signing secret from Stripe's command-line tool and the id of a
// new test clock. Nothing here prints a setting, the secret or an id.

// 4173 unless REAL_PORT names another, for a run while another checkout holds it; the Auth0
// application must allow `http://localhost:<port>/api/v1/auth/callback` for that port too.
const port = process.env.REAL_PORT ?? "4173";
/** The address the Auth0 tenant allows sign-in to come back to, and so the app's own. */
export const appUrl = `http://localhost:${port}`;
// The server listens on HOST alone, so the readiness check and the forwarded events use it.
const serverUrl = `http://127.0.0.1:${port}`;

/** The events Stripe's tool forwards; the server syncs the customer of each, whatever its type. */
const events = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.finalized",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.updated",
];

/** The webhook's signing secret, from what `stripe listen` says once it is forwarding; the text itself is never printed. */
function signingSecretOf(listen: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let said = "";
    const timer = setTimeout(() => reject(new Error("stripe listen did not start forwarding within 60 seconds. Is the Stripe CLI signed in?")), 60_000);
    const heard = (chunk: Buffer) => {
      said += chunk.toString();
      const secret = /Ready!.*?(whsec_[A-Za-z0-9]+)/s.exec(said)?.[1];
      if (secret === undefined) return;
      clearTimeout(timer);
      resolve(secret);
    };
    listen.stdout?.on("data", heard);
    listen.stderr?.on("data", heard);
    listen.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`stripe listen stopped (exit code ${code}) before it was ready`));
    });
  });
}

async function answering(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return true;
  } catch {
    return false;
  }
}

export default async function setup(): Promise<() => Promise<void>> {
  const { issuer, clientId, clientSecret, stripe: settings } = realSettings();
  if (await answering(serverUrl)) throw new Error(`Something already answers at ${serverUrl}; wait until it is free.`);
  execSync("pnpm build --mode e2e && pnpm build:server", { stdio: "inherit" });
  // Each run starts with a new database, so the test user is a new account each time.
  rmSync(dirname(realDatabasePath), { recursive: true, force: true });
  mkdirSync(dirname(realDatabasePath), { recursive: true });

  const stripe = new Stripe(settings.secretKey);
  const running: ChildProcess[] = [];
  let clock: string | undefined;
  const stop = async () => {
    for (const child of running) child.kill();
    // Deleting the clock deletes the customers on it and cancels their subscriptions.
    if (clock !== undefined) await stripe.testHelpers.testClocks.del(clock);
  };
  try {
    // The tool reads the key from its environment, so it never shows in a process list.
    const listen = spawn("stripe", ["listen", "--forward-to", `${serverUrl}/api/v1/stripe/webhook`, "--events", events.join(",")], {
      env: { ...process.env, STRIPE_API_KEY: settings.secretKey },
      stdio: ["ignore", "pipe", "pipe"],
    });
    running.push(listen);
    const webhookSecret = await signingSecretOf(listen);
    clock = (await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: "real suite" })).id;
    // The tests move the clock; they find it here.
    process.env.REAL_STRIPE_TEST_CLOCK = clock;
    const server = spawn("node", ["server/.build/index.mjs"], {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: port,
        APP_DIR: "dist",
        PUBLIC_URL: appUrl,
        DATABASE_PATH: realDatabasePath,
        OIDC_ISSUER: issuer,
        OIDC_CLIENT_ID: clientId,
        OIDC_CLIENT_SECRET: clientSecret,
        SESSION_SECRET: randomBytes(32).toString("hex"),
        RECORD_PRIVATE_KEY: recordPrivateKey,
        RECORD_KEY_ID: testRecordKeyId,
        STRIPE_SECRET_KEY: settings.secretKey,
        STRIPE_WEBHOOK_SECRET: webhookSecret,
        STRIPE_PRICE_ID: settings.priceId,
        STRIPE_TEST_CLOCK: clock,
      },
      // The server's log holds the time, method, path and status of each request, and nothing else.
      stdio: ["ignore", "inherit", "inherit"],
    });
    running.push(server);
    const until = Date.now() + 30_000;
    while (!(await answering(serverUrl))) {
      if (Date.now() > until || server.exitCode !== null) throw new Error("The server did not start");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}
