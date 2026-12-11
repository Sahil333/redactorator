import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { etag } from "hono/etag";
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
  // Vite names each file it writes under assets/ by a hash of its content, so a changed file gets a
  // new name and the browser may keep the old one for good.
  app.use("/assets/*", serveStatic({ root: appDir, onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable") }));
  // The other files keep their names (index.html, model-files.json, favicon.svg), so the browser
  // checks each on every load, and one whose content is unchanged is answered 304 from its ETag,
  // a hash of that content. The 304 Hono makes keeps only the ETag, hence the header set after it.
  app.use(
    async (c, next) => {
      await next();
      c.res.headers.set("Cache-Control", "no-cache");
    },
    etag(),
    serveStatic({ root: appDir }),
  );
  return app;
}
