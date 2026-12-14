import { execSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { recordPrivateKey } from "../e2e/account";
import { testRecordKeyId } from "../e2e/recordKeys";
import { realDatabasePath, realSettings } from "./settings";

// The real suite's global setup (docs/designs/accounts-and-offline.md, entry 78, and
// docs/designs/payments-razorpay.md, entry 33). It builds the app and the server and starts the
// server against the Auth0 tenant and Razorpay's Test Mode. Razorpay sends no events to a
// developer's machine (E32), so the server gets a random webhook secret of its own and the tests
// check everything through the return, the check-in and the owner's command. Nothing here prints a setting.

// 4173 unless REAL_PORT names another, for a run while another checkout holds it; the Auth0
// application must allow `http://localhost:<port>/api/v1/auth/callback` for that port too.
const port = process.env.REAL_PORT ?? "4173";
/** The address the Auth0 tenant allows sign-in to come back to, and so the app's own. */
export const appUrl = `http://localhost:${port}`;
// The server listens on HOST alone, so the readiness check uses it.
const serverUrl = `http://127.0.0.1:${port}`;

async function answering(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return true;
  } catch {
    return false;
  }
}

export default async function setup(): Promise<() => Promise<void>> {
  const { issuer, clientId, clientSecret, razorpay } = realSettings();
  if (await answering(serverUrl)) throw new Error(`Something already answers at ${serverUrl}; wait until it is free.`);
  execSync("pnpm build --mode e2e && pnpm build:server", { stdio: "inherit" });
  // Each run starts with a new database, so the test user is a new account each time.
  rmSync(dirname(realDatabasePath), { recursive: true, force: true });
  mkdirSync(dirname(realDatabasePath), { recursive: true });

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
      RAZORPAY_KEY_ID: razorpay.keyId,
      RAZORPAY_KEY_SECRET: razorpay.keySecret,
      RAZORPAY_PLAN_ID: razorpay.planId,
      // No event reaches this machine; the secret only has to be one nobody else knows.
      RAZORPAY_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  // The server's log holds the time, method, path and status of each request. A path can hold a
  // subscription or invoice id of the Test Mode account, which the run's output leaves out.
  const masked = (chunk: Buffer) => chunk.toString().replace(/\b(sub|inv)_[A-Za-z0-9]+/g, "$1_…");
  server.stdout.on("data", (chunk: Buffer) => process.stdout.write(masked(chunk)));
  server.stderr.on("data", (chunk: Buffer) => process.stderr.write(masked(chunk)));
  const stop = async () => void server.kill();
  const until = Date.now() + 30_000;
  while (!(await answering(serverUrl))) {
    if (Date.now() > until || server.exitCode !== null) {
      await stop();
      throw new Error("The server did not start");
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return stop;
}
