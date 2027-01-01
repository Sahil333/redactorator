import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { etag } from "hono/etag";
import { accountRoutes } from "./account";
import { authRoutes } from "./auth";
import { billingRoutes } from "./billing";
import { claimRoutes } from "./claim";
import type { Config } from "./config";
import type { Db } from "./db";
import { countSteps } from "./funnel";
import { securityHeaders } from "./headers";
import { backupRoutes, type Heartbeat } from "./heartbeat";
import { publishedFile } from "./models";
import type { Log } from "./paidTime";
import { razorpayClient } from "./razorpay";
import { razorpayWebhookRoutes } from "./razorpayWebhook";
import { sessions, tokens } from "./session";
import { stepRoutes } from "./steps";

// The model is served from our own origin, so the policy names no other host for it.
const headers = securityHeaders();

/** What the application works with besides its settings. `now` is the time in seconds since 1970. */
export interface Services {
  readonly db: Db;
  readonly log: Log;
  readonly now: () => number;
  /** Litestream's heartbeat, when the server takes one: then `/api/v1/backups` says whether it still comes. */
  readonly heartbeat?: Heartbeat | undefined;
}

/** The account calls and the visitors' counts under `/api/v1/`, none of which a browser may keep; any other path under `/api/` is a 404 in JSON. */
function api({ provider, publicUrl, clientIpHeader, sessionSecret, record, razorpay: settings }: Config, { db, now, log, heartbeat }: Services): Hono {
  const signed = tokens(sessionSecret, now);
  const session = sessions(db, signed);
  const payment = settings === undefined ? undefined : { settings, razorpay: razorpayClient(settings) };
  const routes = new Hono();
  routes.use(async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });
  routes.route("/v1/auth", authRoutes({ db, provider, publicUrl, clientIpHeader, signed, session, now }));
  routes.route("/v1/account", accountRoutes({ db, razorpay: payment?.razorpay, recordKey: record, session, publicUrl, now, log }));
  routes.route("/v1/documents", claimRoutes(db, session, publicUrl, now, payment === undefined));
  routes.route("/v1/steps", stepRoutes(db, publicUrl, now, log));
  if (heartbeat !== undefined) routes.route("/v1/backups", backupRoutes(heartbeat));
  // With payment off (docs/designs/sign-up-only.md) neither is mounted, so no request reaches payment code.
  if (payment !== undefined) {
    const { razorpay, settings } = payment;
    routes.route("/v1/billing", billingRoutes({ db, razorpay, settings, publicUrl, session, now, log }));
    routes.route("/v1/razorpay", razorpayWebhookRoutes({ db, razorpay, webhookSecret: settings.webhookSecret, now, log }));
  }
  routes.all("*", (c) => c.json({ error: "not-found" }, 404));
  return routes;
}

/**
 * The server's application: the account calls at `/api/`, the built app in `appDir` and the
 * model's pieces at `/models/`, each response with the security headers. `log` gets one line a
 * request: the time, the method, the path without its query string, and the status; never a body,
 * a cookie or an address.
 */
export function createApp(config: Config, services: Services): Hono {
  const { appDir, dataFolder } = config;
  const { log } = services;
  const app = new Hono();
  app.use(async (c, next) => {
    await next();
    log(`${new Date().toISOString()} ${c.req.method} ${c.req.path} ${c.res.status}`);
  });
  app.use(async (c, next) => {
    await next();
    // A route that sets its own policy keeps it: the hand-off page, whose form posts to Razorpay.
    const ownPolicy = c.res.headers.has("Content-Security-Policy");
    for (const [name, value] of Object.entries(headers)) if (!(ownPolicy && name === "Content-Security-Policy")) c.res.headers.set(name, value);
  });
  app.use(countSteps(services.db, services.now, log));
  app.route("/api", api(config, services));
  app.get("/models/*", (c) => {
    // A piece is fetched whole, by GET only; Hono would send a HEAD here too and open a stream nobody reads.
    const file = c.req.method === "GET" ? publishedFile(dataFolder, c.req.path.slice("/models".length)) : undefined;
    if (file === undefined) return c.body(null, 404);
    return c.body(Readable.toWeb(createReadStream(file.path)), 200, { "Content-Type": "application/octet-stream", "Content-Length": String(file.size) });
  });
  // Vite names each file it writes under assets/ by a hash of its content, so a changed file gets a
  // new name and the browser may keep the old one for good.
  app.use("/assets/*", serveStatic({ root: appDir, onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable") }));
  // The other files keep their names, so the browser checks each on every load. The 304 that
  // etag() makes keeps only the ETag, hence Cache-Control is set after it.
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
