import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "./app";
import type { Config } from "./config";
import { openDatabase } from "./db";
import { funnelOf } from "./funnel";
import { razorpaySettings, recordKeyPair } from "./testing";

let folder: string;
let server: ServerType;
let port: number;
const logged: string[] = [];
let app: ReturnType<typeof createApp>;
let settings: Config;

const shipped = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "server-app-"));
  await mkdir(join(folder, "dist", "assets"), { recursive: true });
  await writeFile(join(folder, "dist", "index.html"), "<!doctype html>");
  await writeFile(join(folder, "dist", "assets", "index-Bx7k2nJF.js"), "export {};");
  await writeFile(join(folder, "dist", "model-files.json"), "{}");
  await writeFile(join(folder, "dist", "sw.js"), "self;");
  await writeFile(join(folder, "dist", "workbox-2fbc6a65.js"), "self;");
  await writeFile(join(folder, "outside.txt"), "not part of the app");
  await mkdir(join(folder, "data", "models", "published", "abc"), { recursive: true });
  await writeFile(join(folder, "data", "models", "published", "abc", "0"), "piece");
  settings = {
    host: "127.0.0.1",
    port: 4173,
    appDir: join(folder, "dist"),
    dataFolder: join(folder, "data"),
    databasePath: ":memory:",
    publicUrl: "http://app.test",
    provider: { issuer: "http://127.0.0.1:9/", clientId: "client", clientSecret: "secret", allowHttp: true },
    heartbeatPort: undefined,
    clientIpHeader: undefined,
    sessionSecret: "s".repeat(32),
    record: recordKeyPair(),
    razorpay: razorpaySettings("http://127.0.0.1:9/"),
    panel: undefined,
  };
  app = createApp(settings, { db: openDatabase(":memory:"), log: (line) => logged.push(line), now: () => 0 });
  server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await new Promise((listening) => server.once("listening", listening));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  port = (address satisfies AddressInfo).port;
});

afterAll(async () => {
  await new Promise((closed) => server.close(closed));
  await rm(folder, { recursive: true });
});

/** A GET of `path` exactly as written, dot segments and all, as a client that sends it raw would. */
const rawGet = (path: string) =>
  new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString() }));
    })
      .on("error", reject)
      .end();
  });

test.each([
  ["the app's page", "/", 200],
  ["a built file", "/assets/index-Bx7k2nJF.js", 200],
  ["a model piece", "/models/abc/0", 200],
  ["a missing model piece", "/models/abc/1", 404],
  ["a missing file", "/nothing.js", 404],
])("%s is answered with the security headers", async (_name, path, status) => {
  const response = await app.request(path);

  expect(response.status).toBe(status);
  for (const [name, value] of Object.entries(shipped)) expect(response.headers.get(name)).toBe(value);
});

test("the app's files and the model's pieces are served with their content", async () => {
  const page = await app.request("/");
  const piece = await app.request("/models/abc/0");

  expect(await page.text()).toBe("<!doctype html>");
  expect(page.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  expect(page.headers.get("Cache-Control")).toBe("no-cache");
  expect(await piece.text()).toBe("piece");
  expect(piece.headers.get("Content-Type")).toBe("application/octet-stream");
  expect(piece.headers.get("Content-Length")).toBe("5");
});

test("a built file under assets/, named by its content, may be kept for good", async () => {
  const response = await app.request("/assets/index-Bx7k2nJF.js");

  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
});

// The worker can be replaced only while the browser checks its script with the server on every
// load; one kept for a year would keep the old release for a year.
test.each(["/sw.js", "/workbox-2fbc6a65.js"])("the service worker's file %s is checked on every load, never kept for good", async (path) => {
  const response = await app.request(path);

  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-cache");
  expect(response.headers.get("Content-Type")).toMatch(/^text\/javascript/);
});

test("a file that keeps its name is checked on every load: 304 with no body while unchanged, 200 once changed", async () => {
  const first = await app.request("/model-files.json");
  const tag = first.headers.get("ETag") ?? "";
  expect(first.headers.get("Cache-Control")).toBe("no-cache");
  expect(tag).not.toBe("");

  const unchanged = await app.request("/model-files.json", { headers: { "If-None-Match": tag } });
  expect(unchanged.status).toBe(304);
  expect(await unchanged.text()).toBe("");

  await writeFile(join(folder, "dist", "model-files.json"), '{"changed":true}');
  const changed = await app.request("/model-files.json", { headers: { "If-None-Match": tag } });
  expect(changed.status).toBe(200);
  expect(await changed.text()).toBe('{"changed":true}');
  expect(changed.headers.get("ETag")).not.toBe(tag);
});

test("a 304 carries the security headers, the ETag and no-cache", async () => {
  const tag = (await app.request("/")).headers.get("ETag") ?? "";

  const response = await app.request("/", { headers: { "If-None-Match": tag } });

  expect(response.status).toBe(304);
  for (const [name, value] of Object.entries(shipped)) expect(response.headers.get(name)).toBe(value);
  expect(response.headers.get("ETag")).toBe(tag);
  expect(response.headers.get("Cache-Control")).toBe("no-cache");
});

test.each([
  ["an unknown call", "/api/v2/account", "GET"],
  ["an unknown path under a known one", "/api/v1/account/more", "GET"],
  ["a known path by the wrong method", "/api/v1/auth/signout", "GET"],
  ["the bare prefix", "/api", "GET"],
])("%s under /api/ is a 404 in JSON, never the app's page", async (_name, path, method) => {
  const response = await app.request(path, { method });

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "not-found" });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("ETag")).toBeNull();
});

test.each([
  ["/api/v1/billing/checkout", "GET"],
  ["/api/v1/billing/plan", "GET"],
  ["/api/v1/razorpay/webhook", "POST"],
])("with payment off, %s is a 404 in JSON, as any unknown call", async (path, method) => {
  const paymentOff = createApp({ ...settings, razorpay: undefined }, { db: openDatabase(":memory:"), log: () => {}, now: () => 0 });

  const response = await paymentOff.request(path, { method });

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "not-found" });
});

test("an account call carries the security headers and may not be kept", async () => {
  const response = await app.request("/api/v1/account");

  expect(response.status).toBe(401);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("ETag")).toBeNull();
  for (const [name, value] of Object.entries(shipped)) expect(response.headers.get(name)).toBe(value);
});

test("the sign-in route logs its path without the code and state the provider sends back", async () => {
  logged.length = 0;

  await app.request("/api/v1/auth/callback?code=secret-code&state=secret-state");

  expect(logged).toEqual([expect.stringMatching(/ GET \/api\/v1\/auth\/callback 302$/)]);
});

test("a model piece is served to a GET only", async () => {
  expect((await app.request("/models/abc/0", { method: "HEAD" })).status).toBe(404);
  expect((await app.request("/models/abc/0", { method: "POST" })).status).toBe(404);
});

test("the log line holds the time, the method, the path without its query string and the status, and nothing else", async () => {
  logged.length = 0;

  await app.request("/assets/index-Bx7k2nJF.js?email=someone%40example.com", { headers: { Cookie: "rd_session=secret" } });

  expect(logged).toHaveLength(1);
  expect(logged[0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z GET \/assets\/index-Bx7k2nJF\.js 200$/);
});

test.each(["/../outside.txt", "/assets/../../outside.txt", "/%2e%2e/outside.txt", "/assets%2f..%2f..%2foutside.txt", "/models/../../outside.txt"])(
  "%s, a file outside the app's folder, is not served",
  async (path) => {
    const response = await rawGet(path);

    expect(response.status).toBe(404);
    expect(response.body).not.toContain("not part of the app");
  },
);

// Only the hand-off page may post a form (server/billing.test.ts); every other answer keeps the shipped policy.
test.each([
  ["the hand-off page's script", "/api/v1/billing/pay.js", "GET"],
  ["checkout with no session", "/api/v1/billing/checkout", "GET"],
  ["the payment method with no session", "/api/v1/billing/payment-method", "GET"],
  ["Your plan's call with no session", "/api/v1/billing/plan", "GET"],
  ["the cancel with no session", "/api/v1/billing/cancel", "POST"],
  ["an invoice with no session", "/api/v1/billing/invoice/inv_Any00000000000", "GET"],
  ["the return with nothing posted", "/api/v1/billing/return/sub_Any00000000000", "POST"],
  ["the cancelled route", "/api/v1/billing/cancelled/sub_Any00000000000", "GET"],
  ["the webhook", "/api/v1/razorpay/webhook", "POST"],
])("%s keeps form-action 'none'", async (_name, path, method) => {
  const response = await app.request(path, { method });

  for (const [name, value] of Object.entries(shipped)) expect(response.headers.get(name)).toBe(value);
});

test("only a load of the app's page by a link on the website counts as opened from it", async () => {
  const db = openDatabase(":memory:");
  const counting = createApp(settings, { db, log: () => {}, now: () => 0 });
  const site = { headers: { Referer: "https://localguardai.com/" } };

  await counting.request("/", site);
  await counting.request("/", { headers: { ...site.headers, "If-None-Match": (await counting.request("/")).headers.get("ETag") ?? "" } });
  await counting.request("/sw.js", site);
  await counting.request("/", { headers: { Referer: "https://accounts.google.com/" } });
  await counting.request("/", { headers: { Referer: "https://localguardai.com.other.example/" } });
  await counting.request("/", { headers: { Referer: "not an address" } });

  expect(funnelOf(db, 7, 0)).toContainEqual({ step: "opened-app", total: 2 });
});
