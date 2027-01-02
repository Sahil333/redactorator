import { defineConfig } from "@playwright/test";
import { addressSettings, browser, webServer } from "./playwright.config";
import { signupSettings } from "./tests/e2e/account";

// The payment-off browser run (docs/designs/sign-up-only.md, Technical Plan, section 5): the main
// run's server and build, the server with PAYMENT=off and the app built with payment hidden.
// `pnpm test` runs it after the main run, on the same port.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: ["signup.spec.ts", "visitor.spec.ts", "visitor-steps.spec.ts"],
  outputDir: "test-results-signup/",
  globalSetup: "./tests/e2e/setup.signup.ts",
  // The main run's merge, which reads both runs' counts.
  globalTeardown: "./tests/e2e/coverage.ts",
  // No signed-in state: its tests start signed out.
  use: browser,
  webServer: { ...webServer, env: { ...addressSettings, ...signupSettings, VITE_PAYMENT: "off" } },
});
