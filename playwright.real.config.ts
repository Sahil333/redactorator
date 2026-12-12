import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { appUrl } from "./tests/real/setup";
import { realSettings } from "./tests/real/settings";

// The real suite (docs/designs/accounts-and-offline.md, Technical Plan, section 11), run by
// `pnpm test:real` only: sign-in against the owner's real Auth0 development tenant, and payment
// against the owner's Stripe sandbox in test mode. The settings come from a file outside the
// repository; without it, or a value the tests need, the run stops here and names what is missing.
// tests/real/README.md says how to set it up.
realSettings();

export default defineConfig({
  testDir: "tests/real",
  workers: 1,
  fullyParallel: false,
  // Pages from outside services take their time, and Stripe's test clock moves in steps.
  timeout: 60_000,
  // The setup builds the app and the server, and starts the server with Stripe's command-line tool
  // forwarding events to it and a new test clock; its teardown stops both and deletes the clock.
  globalSetup: "./tests/real/setup.ts",
  // Outside the repository: on a failure Playwright writes the page as it was, which can hold an address typed into it.
  outputDir: join(tmpdir(), "redactorator-real-results"),
  // No trace, screenshot or video: the test user's password is typed into a page.
  // An action waits at most 30 seconds, so a page that has changed fails the step it is in, not the whole run.
  use: { baseURL: appUrl, channel: "chrome", serviceWorkers: "block", trace: "off", screenshot: "off", video: "off", actionTimeout: 30_000 },
  // Both files use the one test user, a new account each run: sign-in first, while it is still free.
  projects: [
    { name: "sign-in", testMatch: "sign-in.spec.ts" },
    { name: "payment", testMatch: "payment.spec.ts", dependencies: ["sign-in"] },
  ],
});
