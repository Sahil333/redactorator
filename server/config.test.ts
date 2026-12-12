import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { readConfig, readDatabasePath } from "./config";

// Any folder that exists will do for the app's folder.
const here = fileURLToPath(new URL(".", import.meta.url));
const secret = "s".repeat(32);
const complete = {
  HOST: "127.0.0.1",
  PORT: "4173",
  APP_DIR: here,
  DATABASE_PATH: "/data/accounts.sqlite",
  PUBLIC_URL: "http://localhost:4173",
  OIDC_ISSUER: "https://tenant.example/",
  OIDC_CLIENT_ID: "client",
  OIDC_CLIENT_SECRET: "client-secret",
  SESSION_SECRET: secret,
};

test("the settings are read from the environment", () => {
  expect(readConfig({ ...complete, REDACTORATOR_DATA: "/data", OIDC_ALLOW_HTTP: "1" })).toEqual({
    host: "127.0.0.1",
    port: 4173,
    appDir: here,
    dataFolder: "/data",
    databasePath: "/data/accounts.sqlite",
    publicUrl: "http://localhost:4173",
    provider: { issuer: "https://tenant.example/", clientId: "client", clientSecret: "client-secret", allowHttp: true },
    sessionSecret: secret,
  });
});

test("the data folder defaults to ~/redactorator-data/phase-6, and a provider needs HTTPS unless OIDC_ALLOW_HTTP is 1", () => {
  const config = readConfig({ ...complete, OIDC_ALLOW_HTTP: "yes" });
  expect(config.dataFolder).toBe(join(homedir(), "redactorator-data", "phase-6"));
  expect(config.provider.allowHttp).toBe(false);
});

test("the app's address may end in a slash", () => {
  expect(readConfig({ ...complete, PUBLIC_URL: "https://app.example/" }).publicUrl).toBe("https://app.example");
});

test.each([
  [{ ...complete, HOST: undefined }, "Missing settings: HOST"],
  [{ ...complete, PORT: "" }, "Missing settings: PORT"],
  [{}, "Missing settings: HOST, PORT, APP_DIR, DATABASE_PATH, PUBLIC_URL, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, SESSION_SECRET"],
  [{ ...complete, PORT: "http" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "70000" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "0" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "0x10" }, "Not a port number: PORT"],
  [{ ...complete, PORT: "1e3" }, "Not a port number: PORT"],
  [{ ...complete, PORT: " 80" }, "Not a port number: PORT"],
  [{ ...complete, APP_DIR: join(here, "no-such-folder") }, "Not a folder: APP_DIR"],
  [{ ...complete, APP_DIR: join(here, "config.ts") }, "Not a folder: APP_DIR"],
  [{ ...complete, SESSION_SECRET: "s".repeat(31) }, "Shorter than 32 characters: SESSION_SECRET"],
  [{ ...complete, PUBLIC_URL: "localhost:4173" }, "Not an address of the form https://host[:port]: PUBLIC_URL"],
  [{ ...complete, PUBLIC_URL: "http://localhost:4173/app" }, "Not an address of the form https://host[:port]: PUBLIC_URL"],
  [{ ...complete, PUBLIC_URL: "ftp://localhost" }, "Not an address of the form https://host[:port]: PUBLIC_URL"],
])("a missing or wrong required setting is named: %o", (env, message) => {
  expect(() => readConfig(env)).toThrow(message);
});

test("the account command needs the database's path only", () => {
  expect(readDatabasePath({ DATABASE_PATH: "/data/accounts.sqlite" })).toBe("/data/accounts.sqlite");
  expect(() => readDatabasePath({})).toThrow("Missing settings: DATABASE_PATH");
});
