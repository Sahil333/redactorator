import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { defineConfig } from "@playwright/test";
import { realDatabasePath, realSettings } from "./tests/real/settings";

// The real suite (docs/designs/accounts-and-offline.md, Technical Plan, section 11), run by
// `pnpm test:real` only: sign-in against the owner's real Auth0 development tenant. The settings
// come from a file outside the repository; without it, or a value the tests need, the run stops
// here and names what is missing. tests/real/README.md says how to set it up.
const { issuer, clientId, clientSecret } = realSettings();

// The tenant allows only this address to come back to after sign-in.
const appUrl = "http://localhost:4173";
const folder = dirname(realDatabasePath);

export default defineConfig({
  testDir: "tests/real",
  workers: 1,
  fullyParallel: false,
  // Pages from outside services take their time.
  timeout: 60_000,
  // No trace, screenshot or video: the test user's password is typed into a page.
  use: { baseURL: appUrl, channel: "chrome", serviceWorkers: "block", trace: "off", screenshot: "off", video: "off" },
  webServer: {
    // Each run starts with a new database, so the test user is a new account each time.
    command: `rm -rf ${folder} && pnpm build && pnpm build:server && mkdir -p ${folder} && node server/.build/index.mjs`,
    env: {
      HOST: "127.0.0.1",
      PORT: "4173",
      APP_DIR: "dist",
      PUBLIC_URL: appUrl,
      DATABASE_PATH: realDatabasePath,
      OIDC_ISSUER: issuer,
      OIDC_CLIENT_ID: clientId,
      OIDC_CLIENT_SECRET: clientSecret,
      SESSION_SECRET: randomBytes(32).toString("hex"),
    },
    // The server listens on 127.0.0.1 only, so its readiness is checked there; the browser reaches it as localhost.
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
  },
});
