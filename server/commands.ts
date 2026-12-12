import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import Stripe from "stripe";
import { isLive, storedCustomer } from "./billing";
import type { Db } from "./db";
import { recent, record } from "./events";
import { accountByEmail, accountById } from "./identity";
import { countedIds, grace, lockDate, paidUntil, remainingOf, stateOf } from "./plan";

// The owner's commands (docs/designs/accounts-and-offline.md, Technical Plan, section 13), run as
// `pnpm account <command>`.

/** How a command talks to the person running it. */
interface Terminal {
  readonly say: (line: string) => void;
  /** Asks a yes-or-no question; true for yes. */
  readonly confirm: (question: string) => Promise<boolean>;
}

const usage = [
  "Usage:",
  "  pnpm account show <email>",
  "  pnpm account grant <email> --until <YYYY-MM-DD> --note <text> [--yes]",
  "  pnpm account uncount <email> <n>",
  "  pnpm account end <email>",
  "  pnpm account delete <email> [--yes]",
].join("\n");

const when = (seconds: number) => `${new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ")} UTC`;

/** The last second of `date`, a day written YYYY-MM-DD, in UTC; undefined for anything else. */
function endOfDay(date: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return undefined;
  const [year, month, day] = match.slice(1).map(Number);
  if (year === undefined || month === undefined || day === undefined) return undefined;
  const start = new Date(Date.UTC(year, month - 1, day));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1 || start.getUTCDate() !== day) return undefined;
  return start.getTime() / 1000 + 24 * 60 * 60 - 1;
}

function show(db: Db, email: string, now: number, { say }: Terminal): number {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const until = paidUntil(db, account.id);
  say(`Account:    ${account.id}`);
  say(`Address:    ${account.email}`);
  say(`State:      ${stateOf(db, account.id, now)}`);
  say(`Paid until: ${until === undefined ? "never paid" : `${when(until)}, locks ${when(lockDate(until))}`}`);
  say(`Counted:    ${countedIds(db, account.id).size} documents`);
  say(`Stripe:     ${storedCustomer(db, account.id) ?? "no customer"}`);
  const payment = db.prepare<[string], { readonly failed: number | null; readonly ends: number }>("select charge_failed_at as failed, will_not_renew as ends from accounts where id = ?").get(account.id);
  const failed = payment?.failed ?? undefined;
  say(`Renewal:    ${failed === undefined ? "no failed charge" : `charge failed ${when(failed)}`}; ${payment?.ends === 1 ? "will not renew" : "renews"}`);
  // A record is issued at every check-in, which would leave no room for anything else.
  say("Last events but records, newest first:");
  for (const event of recent(db, account.id, 20, { withoutRecords: true })) say(`  ${when(event.at)}  ${event.kind}  ${event.detail}`);
  return 0;
}

async function grant(db: Db, email: string, options: { readonly until?: string; readonly note?: string; readonly yes?: boolean }, now: number, terminal: Terminal): Promise<number> {
  const until = endOfDay(options.until ?? "");
  const note = options.note ?? "";
  if (until === undefined || note === "") {
    terminal.say(usage);
    return 2;
  }
  const account = accountByEmail(db, email);
  if (account === undefined) {
    terminal.say(`No account has the address ${email}.`);
    return 1;
  }
  if (paidUntil(db, account.id) === undefined) {
    terminal.say(`${account.email} has had no paid time. Once it has, the account locks 7 days after its paid time ends: after this grant, on ${when(lockDate(until))}, unless it pays. That includes the documents it added while free.`);
    if (options.yes !== true && !(await terminal.confirm("Give the grant?"))) {
      terminal.say("No grant given.");
      return 1;
    }
  }
  db.transaction(() => {
    db.prepare("insert into entitlements (account_id, source, reference, note, paid_until, created_at) values (?, 'grant', ?, ?, ?, ?)").run(account.id, `grant-${randomUUID()}`, note, until, now);
    record(db, account.id, now, "grant", { until });
  })();
  terminal.say(`${account.email} is paid until ${when(until)}.`);
  return 0;
}

/** Removes the account's `n` most recently counted documents, which gives a free account that many back: the remedy for documents counted and not added. */
function uncount(db: Db, email: string, n: string, now: number, { say }: Terminal): number {
  if (!/^[1-9]\d*$/.test(n)) {
    say(usage);
    return 2;
  }
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const removed = db.transaction(() => {
    const { changes } = db
      .prepare("delete from counted where rowid in (select rowid from counted where account_id = ? order by at desc, rowid desc limit ?)")
      .run(account.id, Number(n));
    record(db, account.id, now, "uncount", { removed: changes });
    return changes;
  })();
  say(`${account.email}: ${removed} counted documents removed; ${remainingOf(db, account.id)} free documents left.`);
  return 0;
}

/**
 * For a refund: cancels the account's subscriptions in Stripe at once, then ends every entitlement
 * more than 7 days before now, so the grace is over too and the account is lapsed from its next check-in.
 * When Stripe does not cancel, nothing is ended.
 */
async function end(db: Db, email: string, now: number, stripe: () => Stripe, { say }: Terminal): Promise<number> {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const customer = storedCustomer(db, account.id);
  let cancelled = 0;
  if (customer !== undefined) {
    try {
      const client = stripe();
      const subscriptions = await client.subscriptions.list({ customer, status: "all", limit: 100 }).autoPagingToArray({ limit: 10_000 });
      for (const subscription of subscriptions.filter(isLive)) {
        await client.subscriptions.cancel(subscription.id);
        cancelled += 1;
      }
    } catch (error) {
      say(`Stripe did not cancel the subscription, so nothing was ended: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }
  const ended = db.transaction(() => {
    // A second before, so the grace is over now and not only from the next second.
    const { changes } = db.prepare("update entitlements set paid_until = ? where account_id = ?").run(now - grace - 1, account.id);
    record(db, account.id, now, "end", { entitlements: changes, cancelled });
    return changes;
  })();
  say(`${account.email}: ${cancelled} subscriptions cancelled in Stripe; ${ended} entitlements ended. The account is lapsed from its next check-in.`);
  return 0;
}

/**
 * Deletes the account's Stripe customer, if it has one, which also cancels its subscriptions at
 * once, and says what came of it. A customer Stripe no longer has, one already deleted, which
 * Stripe still answers as deleted, or one it does not know, counts as deleted. Throws when Stripe
 * cannot be reached.
 */
async function deleteCustomer(stripe: () => Stripe, customer: string | undefined): Promise<string> {
  if (customer === undefined) return "It had no Stripe customer.";
  const gone = `Stripe no longer had its customer ${customer}.`;
  const client = stripe();
  try {
    if ((await client.customers.retrieve(customer)).deleted === true) return gone;
    const live = (await client.subscriptions.list({ customer, status: "all", limit: 100 }).autoPagingToArray({ limit: 10_000 })).filter(isLive).length;
    await client.customers.del(customer);
    return `Its Stripe customer ${customer} is deleted${live === 0 ? "; it had no live subscription" : `, which cancelled ${live} live subscriptions`}.`;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") return gone;
    throw error;
  }
}

/** The tables besides `accounts` that hold an account's rows, each with what one of its rows is. */
const ownRows = [
  ["counted", "counted documents"],
  ["entitlements", "entitlements"],
  ["identities", "ways of signing in"],
  ["account_events", "events"],
] as const;

/**
 * Deletes every row of the account, in one transaction, and answers its Auth0 subjects and how
 * many rows of each kind went. Nothing is deleted when another run of the command has deleted the
 * account meanwhile ("gone"), or when its Stripe customer is no longer `customer` ("changed"): a
 * checkout started meanwhile gave it another, which was not deleted.
 */
function deleteRows(db: Db, accountId: string, customer: string | undefined) {
  return db
    .transaction(() => {
      if (accountById(db, accountId) === undefined) return "gone";
      if (storedCustomer(db, accountId) !== customer) return "changed";
      const subjects = db.prepare<[string], { readonly subject: string }>("select subject from identities where account_id = ? order by subject").all(accountId).map(({ subject }) => subject);
      const counts = ownRows.map(([table, name]) => `${db.prepare(`delete from ${table} where account_id = ?`).run(accountId).changes} ${name}`);
      db.prepare("delete from accounts where id = ?").run(accountId);
      return { subjects, counts };
    })
    .immediate();
}

/**
 * Deletes the account's Stripe customer, then its rows in every table, its events included, and
 * writes no event. When Stripe cannot be reached nothing is deleted, so a customer that may still be
 * charged is never left without its account. A person who signs up again gets a new account.
 */
async function remove(db: Db, email: string, yes: boolean, stripe: () => Stripe, { say, confirm }: Terminal): Promise<number> {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const customer = storedCustomer(db, account.id);
  const withCustomer = customer === undefined ? "" : `, and its Stripe customer ${customer}, which cancels any subscription it has`;
  say(`This deletes ${account.email} (${account.id}) and everything the server keeps about it${withCustomer}. It cannot be undone.`);
  if (!yes && !(await confirm("Delete the account?"))) {
    say("Nothing deleted.");
    return 1;
  }
  let inStripe;
  try {
    inStripe = await deleteCustomer(stripe, customer);
  } catch (error) {
    say(`Stripe could not be asked to delete the customer, so nothing was deleted: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const removed = deleteRows(db, account.id, customer);
  if (removed === "gone") {
    say(`${account.email} was deleted meanwhile, by another run of this command.`);
    return 1;
  }
  if (removed === "changed") {
    say(`${account.email} started a payment while it was being deleted, so its account was kept. Run the command again.`);
    return 1;
  }
  say(`Deleted ${account.email} (${account.id}): the account, ${removed.counts.join(", ")}. ${inStripe}`);
  say(`Now delete its users in Auth0's dashboard, under User Management, Users: ${removed.subjects.join(", ")}.`);
  return 0;
}

/** Runs one command; the answer is the process's exit code. `stripe` is asked for only by a command that needs Stripe. */
export async function runAccount(args: readonly string[], db: Db, now: number, terminal: Terminal, stripe: () => Stripe): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: { until: { type: "string" }, note: { type: "string" }, yes: { type: "boolean" } } });
  } catch {
    terminal.say(usage);
    return 2;
  }
  const [command, email, count, ...rest] = parsed.positionals;
  if (email === undefined || rest.length > 0) {
    terminal.say(usage);
    return 2;
  }
  if (command === "uncount" && count !== undefined) return uncount(db, email, count, now, terminal);
  if (count !== undefined) {
    terminal.say(usage);
    return 2;
  }
  if (command === "show") return show(db, email, now, terminal);
  if (command === "grant") return grant(db, email, parsed.values, now, terminal);
  if (command === "end") return end(db, email, now, stripe, terminal);
  if (command === "delete") return remove(db, email, parsed.values.yes === true, stripe, terminal);
  terminal.say(usage);
  return 2;
}
