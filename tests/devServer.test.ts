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
