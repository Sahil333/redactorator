import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { readConfig } from "./config";
import { openDatabase } from "./db";
import { startSweeping } from "./paidTime";
import { secondsNow } from "./plan";
import { razorpayClient } from "./razorpay";

const config = readConfig(process.env);
const db = openDatabase(config.databasePath);
const app = createApp(config, { db, log: console.log, now: secondsNow });
// The server's own clock enforces the lock: within an hour of an account's lock date its subscriptions are cancelled, whether or not the person opens the app.
const stopSweeping = config.razorpay === undefined ? () => {} : startSweeping(db, razorpayClient(config.razorpay), secondsNow, console.log);
if (config.razorpay === undefined) console.log("Payment is off (PAYMENT=off)");
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ address, port }) => console.log(`Serving ${config.appDir} on ${address}:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopSweeping();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
