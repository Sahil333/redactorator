import { defineConfig } from "@playwright/test";

export const appUrl = "http://127.0.0.1:4173";

// Tests run against the production build served by the Node server (server/), so the headers are
// the ones that ship. With COVERAGE=1 the app is built into dist-coverage/, so the server serves that.
export const webServer = {
  command: "pnpm build && pnpm build:server && node server/.build/index.mjs",
  env: { HOST: "127.0.0.1", PORT: "4173", APP_DIR: process.env.COVERAGE === "1" ? "dist-coverage" : "dist" },
  url: appUrl,
  reuseExistingServer: false,
};

// Tests tagged @report measure and have no pass mark; only `pnpm report:review-cost` runs them.
export default defineConfig({
  testDir: "tests/e2e",
  ...(process.env.REPORT === "1" ? {} : { grepInvert: /@report/ }),
  globalTeardown: "./tests/e2e/coverage.ts",
  use: { baseURL: appUrl, channel: "chrome" },
  webServer,
});
