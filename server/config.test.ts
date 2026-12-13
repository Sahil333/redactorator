import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";
import { readConfig, readDatabasePath, readStripeAccess } from "./config";

// Any folder that exists will do for the app's folder.
const here = fileURLToPath(new URL(".", import.meta.url));
const secret = "s".repeat(32);
const keyFolder = mkdtempSync(join(tmpdir(), "server-config-"));
const keyFile = join(keyFolder, "record.pem");
writeFileSync(keyFile, generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }));
const rsaKeyFile = join(keyFolder, "rsa.pem");
writeFileSync(rsaKeyFile, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }));
afterAll(() => rmSync(keyFolder, { recursive: true }));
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
  RECORD_PRIVATE_KEY: keyFile,
  RECORD_KEY_ID: "record-1",
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  STRIPE_PRICE_ID: "price_x",
};

test("the settings are read from the environment", () => {
  const { record, ...config } = readConfig({ ...complete, REDACTORATOR_DATA: "/data", OIDC_ALLOW_HTTP: "1", STRIPE_API_BASE: "http://127.0.0.1:4175", STRIPE_TEST_CLOCK: "clock_1" });
  expect(record.keyId).toBe("record-1");
  expect(record.privateKey.asymmetricKeyDetails?.namedCurve).toBe("prime256v1");
  expect(config).toEqual({
    host: "127.0.0.1",
    port: 4173,
    appDir: here,
    dataFolder: "/data",
    databasePath: "/data/accounts.sqlite",
    publicUrl: "http://localhost:4173",
    provider: { issuer: "https://tenant.example/", clientId: "client", clientSecret: "client-secret", allowHttp: true },
    clientIpHeader: undefined,
    sessionSecret: secret,
    stripe: { secretKey: "sk_test_x", apiBase: new URL("http://127.0.0.1:4175"), webhookSecret: "whsec_test", priceId: "price_x", testClock: "clock_1" },
  });
});

test("Stripe is at its own address and new customers on no test clock unless the settings say otherwise", () => {
  expect(readConfig(complete).stripe).toMatchObject({ apiBase: undefined, testClock: undefined });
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
  [
    {},
    "Missing settings: HOST, PORT, APP_DIR, DATABASE_PATH, PUBLIC_URL, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, SESSION_SECRET, RECORD_PRIVATE_KEY, RECORD_KEY_ID, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID",
  ],
  [{ ...complete, RECORD_PRIVATE_KEY: join(here, "no-such-key.pem") }, "Not the path of a readable private key: RECORD_PRIVATE_KEY"],
  [{ ...complete, RECORD_PRIVATE_KEY: rsaKeyFile }, "Not an ECDSA P-256 key: RECORD_PRIVATE_KEY"],
  [{ ...complete, STRIPE_API_BASE: "127.0.0.1:4175" }, "Not an address of the form https://host[:port]: STRIPE_API_BASE"],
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

test("the account command needs the database's path, and for end Stripe's key", () => {
  expect(readDatabasePath({ DATABASE_PATH: "/data/accounts.sqlite" })).toBe("/data/accounts.sqlite");
  expect(() => readDatabasePath({})).toThrow("Missing settings: DATABASE_PATH");
  expect(readStripeAccess({ STRIPE_SECRET_KEY: "sk_test_x" })).toEqual({ secretKey: "sk_test_x", apiBase: undefined });
  expect(() => readStripeAccess({})).toThrow("Missing settings: STRIPE_SECRET_KEY");
});

test("CLIENT_IP_HEADER names a header in lower case, and anything but a header's name stops the server", () => {
  expect(readConfig({ ...complete, CLIENT_IP_HEADER: "Fly-Client-IP" }).clientIpHeader).toBe("fly-client-ip");
  expect(() => readConfig({ ...complete, CLIENT_IP_HEADER: "X-Real-IP: 1" })).toThrow("Not the name of a header: CLIENT_IP_HEADER");
});
