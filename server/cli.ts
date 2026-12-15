import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { runAccount } from "./commands";
import { readDatabasePath, readRazorpayAccess, readRazorpayPlanId } from "./config";
import { openDatabase } from "./db";
import { secondsNow } from "./plan";
import { razorpayClient } from "./razorpay";

const db = openDatabase(readDatabasePath(process.env));
const terminal = {
  say: (line: string) => console.log(line),
  confirm: async (question: string) => {
    const prompt = createInterface({ input: stdin, output: stdout });
    const answer = await prompt.question(`${question} [y/N] `);
    prompt.close();
    return /^y(es)?$/i.test(answer.trim());
  },
};
process.exitCode = await runAccount(
  process.argv.slice(2),
  db,
  secondsNow(),
  terminal,
  () => razorpayClient(readRazorpayAccess(process.env)),
  () => readRazorpayPlanId(process.env),
);
db.close();
