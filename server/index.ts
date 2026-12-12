import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { readConfig } from "./config";
import { openDatabase } from "./db";
import { secondsNow } from "./plan";

const config = readConfig(process.env);
const db = openDatabase(config.databasePath);
const app = createApp(config, { db, log: console.log, now: secondsNow });
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ address, port }) => console.log(`Serving ${config.appDir} on ${address}:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
