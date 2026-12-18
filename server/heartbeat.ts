import { Hono } from "hono";

/**
 * How long, in seconds, the backup may go without a heartbeat before the public answer says it
 * stopped. Litestream asks once a minute while every change is copied, and not at all once one
 * cannot be (docs/designs/hosting.md, section 9).
 */
const allowedSilence = 600;

/** The time of Litestream's last heartbeat, in memory. It counts from the server's start, so a restart is not taken for a stop. */
export function heartbeat(now: () => number) {
  let last = now();
  return {
    beat: () => {
      last = now();
    },
    recent: () => now() - last <= allowedSilence,
  };
}

export type Heartbeat = ReturnType<typeof heartbeat>;

/**
 * Litestream's heartbeat address, `GET /heartbeat`, served on a listener of its own that only the
 * host reaches: every request through the tunnel arrives from 127.0.0.1 too, so the app's own
 * port cannot tell Litestream from anyone. Nothing is logged, since it comes every minute.
 */
export function heartbeatListener(beats: Heartbeat): Hono {
  const app = new Hono();
  app.get("/heartbeat", (c) => {
    // Hono answers HEAD with the GET route; Litestream sends GET only.
    if (c.req.method !== "GET") return c.body(null, 404);
    beats.beat();
    return c.body(null, 204);
  });
  return app;
}

/** The public answer the uptime check reads: 200 while heartbeats come, 503 once they have stopped, and nothing more. */
export function backupRoutes(beats: Heartbeat): Hono {
  const routes = new Hono();
  routes.get("/", (c) => (beats.recent() ? c.json({ backups: "copying" }) : c.json({ backups: "stopped" }, 503)));
  return routes;
}
