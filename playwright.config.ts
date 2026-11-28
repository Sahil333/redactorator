import { defineConfig } from "@playwright/test";

const appUrl = "http://127.0.0.1:4173";

// Tests run against the production build, so the Content Security Policy is the one that ships.
// Tests tagged @report measure and have no pass mark; only `pnpm report:review-cost` runs them.
export default defineConfig({
  testDir: "tests/e2e",
  ...(process.env.REPORT === "1" ? {} : { grepInvert: /@report/ }),
  globalTeardown: "./tests/e2e/coverage.ts",
  use: { baseURL: appUrl, channel: "chrome" },
  webServer: {
    command: "pnpm build && pnpm preview",
    url: appUrl,
    reuseExistingServer: false,
  },
});
