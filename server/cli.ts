import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { stripeClient } from "./billing";
import { runAccount } from "./commands";
import { readDatabasePath, readStripeAccess } from "./config";
import { openDatabase } from "./db";
import { secondsNow } from "./plan";

const db = openDatabase(readDatabasePath(process.env));
process.exitCode = await runAccount(process.argv.slice(2), db, secondsNow(), {
  say: (line) => console.log(line),
  confirm: async (question) => {
    const terminal = createInterface({ input: stdin, output: stdout });
    const answer = await terminal.question(`${question} [y/N] `);
    terminal.close();
    return /^y(es)?$/i.test(answer.trim());
  },
}, () => stripeClient(readStripeAccess(process.env)));
db.close();
