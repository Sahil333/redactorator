import { dirname } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { accountSettings, databasePath, signedInState } from "./tests/e2e/account";

// Every checkout uses 4173 unless E2E_PORT names another, for a run while another checkout holds it.
const port = process.env.E2E_PORT ?? "4173";
export const appUrl = `http://127.0.0.1:${port}`;

/** Where the test server listens and what it serves, the same for the main run and the payment-off run (playwright.signup.config.ts). */
export const addressSettings = { HOST: "127.0.0.1", PORT: port, APP_DIR: process.env.COVERAGE === "1" ? "dist-coverage" : "dist", PUBLIC_URL: appUrl };

// Tests run against the production build served by the Node server (server/), so the headers are
// the ones that ship. With COVERAGE=1 the app is built into dist-coverage/, so the server serves that.
// Each run starts with an empty database; the global setup signs the shared account in.
export const webServer = {
  // The `e2e` mode builds the app with the record's test public key (tests/e2e/recordKeys.ts).
  command: `rm -rf ${dirname(databasePath)} && pnpm build --mode e2e && pnpm build:server && mkdir -p ${dirname(databasePath)} && node server/.build/index.mjs`,
  env: { ...addressSettings, ...accountSettings },
  url: appUrl,
  reuseExistingServer: false,
};

// Service workers are blocked: Playwright cannot see a request a worker answers, and the fakes
// work by intercepting requests. Only the worker's own tests allow them (service-worker.spec.ts).
/** The browser both runs use, the main one and the payment-off one (playwright.signup.config.ts). */
export const browser = { baseURL: appUrl, channel: "chrome", serviceWorkers: "block" } satisfies PlaywrightTestConfig["use"];

// Tests tagged @report measure and have no pass mark; only `pnpm report:review-cost` runs them.
export default defineConfig({
  testDir: "tests/e2e",
  // The payment-off test runs on its own server, in playwright.signup.config.ts.
  testIgnore: "signup.spec.ts",
  ...(process.env.REPORT === "1" ? {} : { grepInvert: /@report/ }),
  globalSetup: "./tests/e2e/setup.ts",
  globalTeardown: "./tests/e2e/coverage.ts",
  use: { ...browser, storageState: signedInState },
  webServer,
});
