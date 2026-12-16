import { defineConfig } from "@playwright/test";
import { appUrl, webServer } from "./playwright.config";
import { signedInState } from "./tests/e2e/account";

// The third parity tier (docs/designs/model-stage.md, Technical Plan, section 14), run by
// `pnpm parity` only: the default configuration's folder is tests/e2e/, so `pnpm test` never runs
// it. It needs the data folder that tests/parity/README.md describes. It opens the app as the
// shared test account, signed in by the same global setup as the browser tests.
export default defineConfig({
  testDir: "tests/parity",
  // refusals.test.ts is run by Vitest under Node, as `pnpm parity` runs it.
  testMatch: "*.spec.ts",
  globalSetup: "./tests/e2e/setup.ts",
  use: { baseURL: appUrl, channel: "chrome", storageState: signedInState, serviceWorkers: "block" },
  webServer,
});
