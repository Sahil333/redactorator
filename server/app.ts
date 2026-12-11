import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { Config } from "./config";
import { securityHeaders } from "./headers";
import { publishedFile } from "./models";

// The model is served from our own origin, so the policy names no other host for it.
const headers = securityHeaders();

/**
 * The server's application: the built app in `appDir` and the model's pieces at `/models/`, each
 * response with the security headers. `log` gets one line a request: the time, the method, the
 * path without its query string, and the status; never a body, a cookie or an address.
 */
export function createApp({ appDir, dataFolder }: Pick<Config, "appDir" | "dataFolder">, log: (line: string) => void): Hono {
  const app = new Hono();
  app.use(async (c, next) => {
    await next();
    log(`${new Date().toISOString()} ${c.req.method} ${c.req.path} ${c.res.status}`);
  });
  app.use(async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(headers)) c.res.headers.set(name, value);
  });
  app.get("/models/*", (c) => {
    // A piece is fetched whole, by GET only; Hono would send a HEAD here too and open a stream nobody reads.
    const file = c.req.method === "GET" ? publishedFile(dataFolder, c.req.path.slice("/models".length)) : undefined;
    if (file === undefined) return c.body(null, 404);
    return c.body(Readable.toWeb(createReadStream(file.path)), 200, { "Content-Type": "application/octet-stream", "Content-Length": String(file.size) });
  });
  // As Vite's preview server did, the browser checks each file again on every load.
  app.use(serveStatic({ root: appDir, onFound: (_path, c) => c.header("Cache-Control", "no-cache") }));
  return app;
}
