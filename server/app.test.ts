import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "./app";

let folder: string;
let server: ServerType;
let port: number;
const logged: string[] = [];
let app: ReturnType<typeof createApp>;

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
  await writeFile(join(folder, "outside.txt"), "not part of the app");
  await mkdir(join(folder, "data", "models", "published", "abc"), { recursive: true });
  await writeFile(join(folder, "data", "models", "published", "abc", "0"), "piece");
  app = createApp({ appDir: join(folder, "dist"), dataFolder: join(folder, "data") }, (line) => logged.push(line));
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
