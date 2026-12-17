import { defineConfig } from "@playwright/test";
import { addressSettings, appUrl, webServer } from "./playwright.config";
import { signupSettings } from "./tests/e2e/account";

// The payment-off browser run (docs/designs/sign-up-only.md, Technical Plan, section 5): the main
// run's server and build, the server with PAYMENT=off and the app built with payment hidden. Its one
// test starts signed out. `pnpm test` runs it after the main run, on the same port.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "signup.spec.ts",
  outputDir: "test-results-signup/",
  globalSetup: "./tests/e2e/setup.signup.ts",
  // The main run's merge, which reads both runs' counts.
  globalTeardown: "./tests/e2e/coverage.ts",
  use: { baseURL: appUrl, channel: "chrome", serviceWorkers: "block" },
  webServer: { ...webServer, env: { ...addressSettings, ...signupSettings, VITE_PAYMENT: "off" } },
});
