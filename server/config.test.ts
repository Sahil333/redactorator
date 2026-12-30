import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";
import { readConfig, readDatabasePath, readRazorpayAccess } from "./config";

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
  RAZORPAY_KEY_ID: "rzp_test_x",
  RAZORPAY_KEY_SECRET: "key-secret",
  RAZORPAY_WEBHOOK_SECRET: "webhook-secret",
  RAZORPAY_PLAN_ID: "plan_x",
};

test("the settings are read from the environment", () => {
  const { record, ...config } = readConfig({
    ...complete,
    REDACTORATOR_DATA: "/data",
    OIDC_ALLOW_HTTP: "1",
    RAZORPAY_API_BASE: "http://127.0.0.1:4175",
    RAZORPAY_CHECKOUT_URL: "http://localhost:4175/v1/checkout/embedded",
  });
  expect(record.keyId).toBe("record-1");
  expect(record.privateKey.asymmetricKeyDetails?.namedCurve).toBe("prime256v1");
  expect(config).toEqual({
    host: "127.0.0.1",
    port: 4173,
    heartbeatPort: undefined,
    appDir: here,
    dataFolder: "/data",
    databasePath: "/data/accounts.sqlite",
    publicUrl: "http://localhost:4173",
    provider: { issuer: "https://tenant.example/", clientId: "client", clientSecret: "client-secret", allowHttp: true },
    clientIpHeader: undefined,
    sessionSecret: secret,
    razorpay: {
      keyId: "rzp_test_x",
      keySecret: "key-secret",
      apiBase: new URL("http://127.0.0.1:4175"),
      webhookSecret: "webhook-secret",
      planId: "plan_x",
      checkoutUrl: new URL("http://localhost:4175/v1/checkout/embedded"),
    },
  });
});

test("Razorpay is at its own address, and the hand-off page posts to its Hosted Checkout, unless the settings say otherwise", () => {
  expect(readConfig(complete).razorpay).toMatchObject({ apiBase: undefined, checkoutUrl: new URL("https://api.razorpay.com/v1/checkout/embedded") });
});

test("a live key id is taken, and a key id of neither of Razorpay's modes stops the server", () => {
  expect(readConfig({ ...complete, RAZORPAY_KEY_ID: "rzp_live_x" }).razorpay?.keyId).toBe("rzp_live_x");
  for (const keyId of ["rzp_x", "sk_test_x", "RZP_TEST_x", " rzp_test_x"]) expect(() => readConfig({ ...complete, RAZORPAY_KEY_ID: keyId })).toThrow("Not a Razorpay key id (rzp_test_… or rzp_live_…): RAZORPAY_KEY_ID");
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
    "Missing settings: HOST, PORT, APP_DIR, DATABASE_PATH, PUBLIC_URL, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, SESSION_SECRET, RECORD_PRIVATE_KEY, RECORD_KEY_ID, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_PLAN_ID",
  ],
  [{ ...complete, RECORD_PRIVATE_KEY: join(here, "no-such-key.pem") }, "Not the path of a readable private key: RECORD_PRIVATE_KEY"],
  [{ ...complete, RECORD_PRIVATE_KEY: rsaKeyFile }, "Not an ECDSA P-256 key: RECORD_PRIVATE_KEY"],
  [{ ...complete, RAZORPAY_API_BASE: "127.0.0.1:4175" }, "Not an address of the form https://host[:port]: RAZORPAY_API_BASE"],
  [{ ...complete, RAZORPAY_CHECKOUT_URL: "ftp://localhost/v1/checkout/embedded" }, "Not an http or https address: RAZORPAY_CHECKOUT_URL"],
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

test("the account command needs the database's path, and for end, delete and sync Razorpay's key", () => {
  expect(readDatabasePath({ DATABASE_PATH: "/data/accounts.sqlite" })).toBe("/data/accounts.sqlite");
  expect(() => readDatabasePath({})).toThrow("Missing settings: DATABASE_PATH");
  expect(readRazorpayAccess({ RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "key-secret" })).toEqual({ keyId: "rzp_test_x", keySecret: "key-secret", apiBase: undefined });
  expect(() => readRazorpayAccess({})).toThrow("Missing settings: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET");
  expect(() => readRazorpayAccess({ RAZORPAY_KEY_ID: "key", RAZORPAY_KEY_SECRET: "key-secret" })).toThrow("Not a Razorpay key id");
});

test("HEARTBEAT_PORT is a port apart from PORT, and blank is none", () => {
  expect(readConfig({ ...complete, HEARTBEAT_PORT: "4180" }).heartbeatPort).toBe(4180);
  expect(readConfig({ ...complete, HEARTBEAT_PORT: "" }).heartbeatPort).toBeUndefined();
  expect(() => readConfig({ ...complete, HEARTBEAT_PORT: "http" })).toThrow("Not a port number: HEARTBEAT_PORT");
  expect(() => readConfig({ ...complete, HEARTBEAT_PORT: complete.PORT })).toThrow("The same port for both: PORT, HEARTBEAT_PORT");
});

test("CLIENT_IP_HEADER names a header in lower case, and anything but a header's name stops the server", () => {
  expect(readConfig({ ...complete, CLIENT_IP_HEADER: "Fly-Client-IP" }).clientIpHeader).toBe("fly-client-ip");
  expect(() => readConfig({ ...complete, CLIENT_IP_HEADER: "X-Real-IP: 1" })).toThrow("Not the name of a header: CLIENT_IP_HEADER");
});

const paymentOff = {
  HOST: complete.HOST,
  PORT: complete.PORT,
  APP_DIR: complete.APP_DIR,
  DATABASE_PATH: complete.DATABASE_PATH,
  PUBLIC_URL: complete.PUBLIC_URL,
  OIDC_ISSUER: complete.OIDC_ISSUER,
  OIDC_CLIENT_ID: complete.OIDC_CLIENT_ID,
  OIDC_CLIENT_SECRET: complete.OIDC_CLIENT_SECRET,
  SESSION_SECRET: complete.SESSION_SECRET,
  RECORD_PRIVATE_KEY: complete.RECORD_PRIVATE_KEY,
  RECORD_KEY_ID: complete.RECORD_KEY_ID,
  PAYMENT: "off",
};
const razorpayNames = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_PLAN_ID", "RAZORPAY_API_BASE", "RAZORPAY_CHECKOUT_URL"];

test("with PAYMENT=off the server needs no Razorpay setting and has no Razorpay", () => {
  const { record, ...config } = readConfig(paymentOff);
  expect(record.keyId).toBe("record-1");
  expect(config).toEqual({
    host: "127.0.0.1",
    port: 4173,
    heartbeatPort: undefined,
    appDir: here,
    dataFolder: join(homedir(), "redactorator-data", "phase-6"),
    databasePath: "/data/accounts.sqlite",
    publicUrl: "http://localhost:4173",
    provider: { issuer: "https://tenant.example/", clientId: "client", clientSecret: "client-secret", allowHttp: false },
    clientIpHeader: undefined,
    sessionSecret: secret,
    razorpay: undefined,
  });
});

test.each(razorpayNames)("with PAYMENT=off, %s set stops the server and is named", (name) => {
  expect(() => readConfig({ ...paymentOff, [name]: "x" })).toThrow(`Set together with PAYMENT=off: ${name}. Settings come from the environment`);
});

test("with PAYMENT=off, every Razorpay setting set is named", () => {
  expect(() => readConfig({ ...complete, PAYMENT: "off" })).toThrow("Set together with PAYMENT=off: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_PLAN_ID.");
});

test("with PAYMENT=off, a Razorpay setting present and blank is taken as unset", () => {
  expect(readConfig({ ...paymentOff, ...Object.fromEntries(razorpayNames.map((name) => [name, ""])) }).razorpay).toBeUndefined();
});

test("with PAYMENT=off a setting the server needs besides Razorpay's is still required", () => {
  expect(() => readConfig({ PAYMENT: "off" })).toThrow(
    "Missing settings: HOST, PORT, APP_DIR, DATABASE_PATH, PUBLIC_URL, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, SESSION_SECRET, RECORD_PRIVATE_KEY, RECORD_KEY_ID.",
  );
});

test.each(["on", "OFF", " off", "false", "0"])("PAYMENT=%s stops the server", (value) => {
  expect(() => readConfig({ ...complete, PAYMENT: value })).toThrow("Not a value for PAYMENT (off, or leave it out): PAYMENT. Settings come from the environment");
});

test("PAYMENT blank is as if unset: payment is on and Razorpay's settings are required", () => {
  expect(readConfig({ ...complete, PAYMENT: "" }).razorpay).toMatchObject({ keyId: "rzp_test_x", planId: "plan_x" });
  expect(() => readConfig({ ...paymentOff, PAYMENT: "" })).toThrow("Missing settings: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_PLAN_ID.");
});

test("the stats panel is off unless asked for, and lacks the website's visits until every setting of Cloudflare's is there", () => {
  const id = "0123456789abcdef".repeat(2);
  const cloudflare = { CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_SITE_TAG: id, CLOUDFLARE_ANALYTICS_TOKEN: "token" };

  expect(readConfig({ ...complete, ...cloudflare }).panel).toBeUndefined();
  expect(readConfig({ ...complete, ...cloudflare, STATS_PANEL: "on" }).panel).toEqual({ website: { accountId: id, siteTag: id, token: "token" } });
  expect(readConfig({ ...complete, ...cloudflare, STATS_PANEL: "on", CLOUDFLARE_ANALYTICS_TOKEN: "" }).panel).toEqual({ website: undefined });
  // A wrong value must not stop the server.
  expect(readConfig({ ...complete, ...cloudflare, STATS_PANEL: "yes" }).panel).toBeUndefined();
  expect(readConfig({ ...complete, ...cloudflare, STATS_PANEL: "on", CLOUDFLARE_SITE_TAG: 'x" }' }).panel).toEqual({ website: undefined });
});
