import { defineConfig } from "@playwright/test";
import { appUrl, webServer } from "./playwright.config";

// The third parity tier (docs/designs/model-stage.md, Technical Plan, section 14), run by
// `pnpm parity` only: the default configuration's folder is tests/e2e/, so `pnpm test` never runs
// it. It needs the data folder that tests/parity/README.md describes.
export default defineConfig({
  testDir: "tests/parity",
  use: { baseURL: appUrl, channel: "chrome" },
  webServer,
});
