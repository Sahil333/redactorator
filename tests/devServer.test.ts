import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";

const repo = fileURLToPath(new URL("..", import.meta.url));
let server: ViteDevServer;
let origin: string;

beforeAll(async () => {
  server = await createServer({ configFile: `${repo}vite.config.ts`, logLevel: "silent", server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  const local = server.resolvedUrls?.local[0];
  if (local === undefined) throw new Error("the dev server gave no local address");
  origin = local;
});

afterAll(() => server.close());

/** The URL of the module `code` imports whose path ends in `file`. */
function importOf(code: string, file: string): string {
  const url = new RegExp(`from "([^"]*/${file}[^"]*)"`).exec(code)?.[1];
  if (url === undefined) throw new Error(`no import of ${file}`);
  return new URL(url, origin).href;
}

// A vendored MuPDF can change without the lockfile changing. If the dev server let the browser keep
// its glue code, the browser would run the old glue beside the new .wasm.
test("the dev server makes the browser check MuPDF's files on every load", async () => {
  const reader = await (await fetch(new URL(`/@fs${repo}engine/pdf/read.ts`, origin))).text();
  const library = await fetch(importOf(reader, "mupdf.js"));
  const glue = await fetch(importOf(await library.text(), "mupdf-wasm.js"));
  for (const response of [library, glue]) {
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-cache");
  }
});

// The dependency scan starts from the app's pages and does not follow a worker's entry. Found only
// when the model worker first asked for it, the runtime was bundled again and the page reloaded, in
// the middle of a run. A server with no cache of its own knows it from the start.
test("the dev server bundles the model's runtime as it starts, not when the model worker first asks for it", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "vite-cache-"));
  const fresh = await createServer({ configFile: `${repo}vite.config.ts`, logLevel: "silent", cacheDir, server: { host: "127.0.0.1", port: 0 } });
  try {
    await fresh.listen();
    const optimizer = fresh.environments.client.depsOptimizer;
    await optimizer?.scanProcessing;
    expect(Object.keys(optimizer?.metadata.discovered ?? {})).toContain("onnxruntime-web/wasm");
  } finally {
    await fresh.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});

// `pnpm dev` forwards /api to the Node server on 127.0.0.1:8787 (`pnpm server`). The test holds no
// port: whether or not a server listens there, a forwarded call is not answered with the app's
// page, which is what the dev server sends for a path it does not forward.
test("the dev server forwards /api to the Node server and does not answer it with the app's page", async () => {
  const page = await fetch(new URL("/some/page", origin));
  const call = await fetch(new URL("/api/v1/account", origin));

  expect(await page.text()).toContain('<div id="root">');
  expect(await call.text()).not.toContain('<div id="root">');
});
