import { defineConfig } from "@playwright/test";

const appUrl = "http://127.0.0.1:4173";

// The third parity tier (docs/designs/model-stage.md, Technical Plan, section 14), run by
// `pnpm parity` only: the default configuration's folder is tests/e2e/, so `pnpm test` never runs
// it. It needs the data folder that tests/parity/README.md describes.
export default defineConfig({
  testDir: "tests/parity",
  use: { baseURL: appUrl, channel: "chrome" },
  webServer: {
    command: "pnpm build && pnpm preview",
    url: appUrl,
    reuseExistingServer: false,
  },
});
