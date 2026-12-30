import { readConfig } from "./config";
import { openDatabase } from "./db";
import { listen } from "./listen";
import { startSweeping } from "./paidTime";
import { startReporting } from "./panel";
import { secondsNow } from "./plan";
import { razorpayClient } from "./razorpay";

const config = readConfig(process.env);
const db = openDatabase(config.databasePath);
// The server's own clock enforces the lock: within an hour of an account's lock date its subscriptions are cancelled, whether or not the person opens the app.
const stopSweeping = config.razorpay === undefined ? () => {} : startSweeping(db, razorpayClient(config.razorpay), secondsNow, console.log);
if (config.razorpay === undefined) console.log("Payment is off (PAYMENT=off)");
const stopReporting = config.panel === undefined ? () => {} : startReporting(db, config.panel, secondsNow, console.log);
if (config.panel !== undefined && config.panel.website === undefined) console.log("The stats panel gets no website visits: a CLOUDFLARE_ setting is missing or wrong");
const server = await listen(config, { db, log: console.log, now: secondsNow });
console.log(`Serving ${config.appDir} on ${config.host}:${server.port}`);
if (server.heartbeatPort !== undefined) console.log(`Taking Litestream's heartbeat on 127.0.0.1:${server.heartbeatPort}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopSweeping();
    stopReporting();
    void server.close().then(() => {
      db.close();
      process.exit(0);
    });
  });
}
