import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import type { Db } from "./db";
import { recent, record } from "./events";
import { accountByEmail, accountById } from "./identity";
import { cancelAtOnce, openSubscriptionIds, storedSubscriptionIds, storedSubscriptions, syncAccount } from "./paidTime";
import { countedIds, grace, lockDate, paidUntil, remainingOf, stateOf } from "./plan";
import { isFinal, isLive, type RazorpayClient } from "./razorpay";

// The owner's commands (docs/designs/accounts-and-offline.md, Technical Plan, section 13, and
// docs/designs/payments-razorpay.md, section 9), run as `pnpm account <command>`.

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
  "  pnpm account sync <email>",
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

const stateLine = (db: Db, accountId: string, now: number) => `State:      ${stateOf(db, accountId, now)}`;
const paidUntilLine = (until: number | undefined) => `Paid until: ${until === undefined ? "never paid" : `${when(until)}, locks ${when(lockDate(until))}`}`;

function show(db: Db, email: string, now: number, { say }: Terminal): number {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const until = paidUntil(db, account.id);
  say(`Account:    ${account.id}`);
  say(`Address:    ${account.email}`);
  say(stateLine(db, account.id, now));
  say(paidUntilLine(until));
  say(`Counted:    ${countedIds(db, account.id).size} documents`);
  for (const line of subscriptionLines(db, account.id)) say(`Razorpay:   ${line}`);
  for (const line of paymentLines(db, account.id)) say(`Payment:    ${line}`);
  say(`Renewal:    ${renewalOf(db, account.id)}`);
  // A record is issued at every check-in, which would leave no room for anything else.
  say("Recent events, newest first:");
  for (const event of recent(db, account.id, 20, { withoutRecords: true })) say(`  ${when(event.at)}  ${event.kind}  ${event.detail}`);
  return 0;
}

/** The account's subscriptions as the server last read them, newest first, a line each. */
function subscriptionLines(db: Db, accountId: string): readonly string[] {
  const rows = db
    .prepare<[string], { readonly id: string; readonly status: string; readonly created_at: number; readonly read_at: number | null }>(
      "select id, status, created_at, read_at from razorpay_subscriptions where account_id = ? order by created_at desc, rowid desc",
    )
    .all(accountId);
  if (rows.length === 0) return ["no subscription"];
  return rows.map(({ id, status, created_at, read_at }) => `${id} ${status}, made ${when(created_at)}, read ${read_at === null ? "never" : when(read_at)}`);
}

/**
 * The account's paid invoices, newest first, a line each: the period, the amount and currency, the
 * subscription, and whether it was refunded. A payment on a subscription the server cancelled, as one
 * landing at the moment of a cancel, is the owner's to refund if they choose.
 */
function paymentLines(db: Db, accountId: string): readonly string[] {
  return db
    .prepare<[string], { readonly from: number | null; readonly until: number; readonly amount: number | null; readonly currency: string | null; readonly subscription: string | null; readonly refunded: number | null }>(
      "select period_start as \"from\", paid_until as until, amount, currency, subscription, refunded_at as refunded from entitlements where account_id = ? and source = 'razorpay' order by coalesce(period_start, paid_until) desc, id desc",
    )
    .all(accountId)
    .map(({ from, until, amount, currency, subscription, refunded }) =>
      // A full refund ends the period at its start, so a refunded one shows where it began.
      [refunded === null ? `${from === null ? "?" : when(from)} to ${when(until)}` : `from ${when(from ?? until)}`, `${((amount ?? 0) / 100).toFixed(2)} ${currency ?? "?"}`, subscription ?? "?", ...(refunded === null ? [] : ["refunded"])].join(", "),
    );
}

/** Whether the account's last charge failed, and whether its plan renews. */
function renewalOf(db: Db, accountId: string): string {
  const payment = db.prepare<[string], { readonly failed: number | null; readonly ends: number }>("select charge_failed_at as failed, will_not_renew as ends from accounts where id = ?").get(accountId);
  const failed = payment?.failed ?? undefined;
  return `${failed === undefined ? "no failed charge" : `charge failed ${when(failed)}`}; ${payment?.ends === 1 ? "will not renew" : "renews"}`;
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
 * Cancels at once, with their unpaid invoices, the account's subscriptions that may still charge or
 * be paid: each stored one not in a final state is read first, since the database may be behind the
 * server's, and cancelled if it is live or still `created`. The ids Razorpay now shows ended (one
 * whose expired pay link Razorpay would not cancel is not among them); no call to Razorpay
 * when nothing stored is open, so a grant-only account needs no Razorpay settings.
 */
async function cancelOpen(db: Db, razorpay: () => RazorpayClient, accountId: string, now: number): Promise<readonly string[]> {
  const open = openSubscriptionIds(db, accountId);
  if (open.length === 0) return [];
  const client = razorpay();
  const cancelled: string[] = [];
  for (const id of open) {
    const { status } = await client.subscription(id);
    if (!isLive(status) && status !== "created") continue;
    if (isFinal(await cancelAtOnce(db, client, accountId, id, now))) cancelled.push(id);
  }
  return cancelled;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * For a refund: cancels the account's subscriptions in Razorpay at once, then ends every entitlement
 * more than 7 days before now, so the grace is over too and the account is lapsed from its next
 * check-in. When Razorpay does not cancel, nothing is ended. It makes no refund itself.
 */
async function end(db: Db, email: string, now: number, razorpay: () => RazorpayClient, { say }: Terminal): Promise<number> {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  let cancelled;
  try {
    cancelled = await cancelOpen(db, razorpay, account.id, now);
  } catch (error) {
    say(`Razorpay did not cancel the subscription, so nothing was ended. Run the command again shortly: ${messageOf(error)}`);
    return 1;
  }
  const ended = db.transaction(() => {
    for (const _cancelled of cancelled) record(db, account.id, now, "cancelled", { why: "owner" });
    // A second before, so the grace is over now and not only from the next second.
    const { changes } = db.prepare("update entitlements set paid_until = ? where account_id = ?").run(now - grace - 1, account.id);
    record(db, account.id, now, "end", { entitlements: changes, cancelled: cancelled.length });
    return changes;
  })();
  say(`${account.email}: ${cancelled.length} subscriptions cancelled in Razorpay; ${ended} entitlements ended. The account is lapsed from its next check-in.`);
  if (storedSubscriptions(db, account.id).length > 0) say("Refund the payment in Razorpay's dashboard (Transactions, Payments) if you have not.");
  return 0;
}

/** The tables besides `accounts` that hold an account's rows, each with what one of its rows is. */
const ownRows = [
  ["counted", "counted documents"],
  ["entitlements", "entitlements"],
  ["identities", "ways of signing in"],
  ["razorpay_subscriptions", "Razorpay subscriptions"],
  ["account_events", "events"],
] as const;

/** The ids of every subscription stored for the account, in order. */
const subscriptionIds = (db: Db, accountId: string): string => storedSubscriptionIds(db, accountId).toSorted().join(" ");

/**
 * Deletes every row of the account, in one transaction, and answers its Auth0 subjects and how
 * many rows of each kind went. Nothing is deleted when another run of the command has deleted the
 * account meanwhile ("gone"), or when its subscriptions are no longer `subscriptions` ("changed"): a
 * checkout started meanwhile made another, which was not cancelled.
 */
function deleteRows(db: Db, accountId: string, subscriptions: string) {
  return db
    .transaction(() => {
      if (accountById(db, accountId) === undefined) return "gone";
      if (subscriptionIds(db, accountId) !== subscriptions) return "changed";
      const subjects = db.prepare<[string], { readonly subject: string }>("select subject from identities where account_id = ? order by subject").all(accountId).map(({ subject }) => subject);
      const counts = ownRows.map(([table, name]) => `${db.prepare(`delete from ${table} where account_id = ?`).run(accountId).changes} ${name}`);
      db.prepare("delete from accounts where id = ?").run(accountId);
      return { subjects, counts };
    })
    .immediate();
}

/**
 * Cancels the account's subscriptions in Razorpay, then deletes its rows in every table, its events
 * included, and writes no event. When Razorpay cannot be reached nothing is deleted, so a
 * subscription that may still charge is never left without its account. Razorpay keeps the phone
 * number and email address its page took, which no call removes (E34): the command names the
 * subscriptions for the owner to give Razorpay's support. A person who signs up again gets a new account.
 */
async function remove(db: Db, email: string, yes: boolean, now: number, razorpay: () => RazorpayClient, { say, confirm }: Terminal): Promise<number> {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  const subscriptions = subscriptionIds(db, account.id);
  const withSubscriptions = subscriptions === "" ? "" : ", and cancels any of its subscriptions in Razorpay that may still charge";
  say(`This deletes ${account.email} (${account.id}) and everything the server keeps about it${withSubscriptions}. It cannot be undone.`);
  if (!yes && !(await confirm("Delete the account?"))) {
    say("Nothing deleted.");
    return 1;
  }
  let cancelled;
  try {
    cancelled = await cancelOpen(db, razorpay, account.id, now);
  } catch (error) {
    say(`Razorpay could not be asked to cancel the subscriptions, so nothing was deleted. Run the command again shortly: ${messageOf(error)}`);
    return 1;
  }
  const removed = deleteRows(db, account.id, subscriptions);
  if (removed === "gone") {
    say(`${account.email} was deleted meanwhile, by another run of this command.`);
    return 1;
  }
  if (removed === "changed") {
    say(`${account.email} started a payment while it was being deleted, so its account was kept. Run the command again.`);
    return 1;
  }
  say(`Deleted ${account.email} (${account.id}): the account, ${removed.counts.join(", ")}. ${cancelled.length} subscriptions cancelled in Razorpay.`);
  say(`Now delete its users in Auth0's dashboard, under User Management, Users: ${removed.subjects.join(", ")}.`);
  if (subscriptions !== "") {
    say(
      `Razorpay keeps the phone number and email address given on its payment page, on these subscriptions and their payments: ${subscriptions.split(" ").join(", ")}. No call removes them. To ask Razorpay to erase them, write to Razorpay's support from the dashboard naming these subscriptions.`,
    );
  }
  return 0;
}

/** What `sync` compares before and after: the lines of `show` that a sync can change. */
function syncedLines(db: Db, accountId: string, now: number): readonly string[] {
  const until = paidUntil(db, accountId);
  return [
    stateLine(db, accountId, now),
    paidUntilLine(until),
    ...subscriptionLines(db, accountId).map((line) => `Razorpay:   ${line.replace(/, read .*$/, "")}`),
    `Renewal:    ${renewalOf(db, accountId)}`,
  ];
}

/**
 * Reads the account's subscriptions from Razorpay and writes what it finds, the refund of every
 * paid invoice included, and says what changed: after a refund in the dashboard, or for "I paid but
 * the app says free". An account with no subscription makes no call.
 */
async function sync(db: Db, email: string, now: number, razorpay: () => RazorpayClient, { say }: Terminal): Promise<number> {
  const account = accountByEmail(db, email);
  if (account === undefined) {
    say(`No account has the address ${email}.`);
    return 1;
  }
  if (storedSubscriptions(db, account.id).length === 0) {
    say(`${account.email} has no Razorpay subscription; nothing to sync.`);
    return 0;
  }
  const before = syncedLines(db, account.id, now);
  try {
    await syncAccount(db, razorpay(), account.id, now, { log: say, thorough: true });
  } catch (error) {
    say(`Razorpay did not answer, so nothing was synced. Run the command again shortly: ${messageOf(error)}`);
    return 1;
  }
  const after = syncedLines(db, account.id, now);
  const changed = after.filter((line) => !before.includes(line));
  say(changed.length === 0 ? `${account.email}: synced; nothing changed.` : `${account.email}: synced. Changed:`);
  for (const line of changed) say(`  ${line}`);
  return 0;
}

/** The command line's command, address and count, and its options; undefined when it is not one the usage allows. */
function commandLine(args: readonly string[]) {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: { until: { type: "string" }, note: { type: "string" }, yes: { type: "boolean" } } });
  } catch {
    return undefined;
  }
  const [command, email, count, ...rest] = parsed.positionals;
  return email === undefined || rest.length > 0 ? undefined : { command, email, count, options: parsed.values };
}

const usageShown = ({ say }: Terminal) => {
  say(usage);
  return 2;
};

/** Runs one command; the answer is the process's exit code. `razorpay` is asked for only by a command that needs Razorpay. */
export async function runAccount(args: readonly string[], db: Db, now: number, terminal: Terminal, razorpay: () => RazorpayClient): Promise<number> {
  const line = commandLine(args);
  if (line === undefined) return usageShown(terminal);
  const { command, email, count, options } = line;
  if (count !== undefined) return command === "uncount" ? uncount(db, email, count, now, terminal) : usageShown(terminal);
  const commands = new Map<string | undefined, () => number | Promise<number>>([
    ["show", () => show(db, email, now, terminal)],
    ["grant", () => grant(db, email, options, now, terminal)],
    ["end", () => end(db, email, now, razorpay, terminal)],
    ["delete", () => remove(db, email, options.yes === true, now, razorpay, terminal)],
    ["sync", () => sync(db, email, now, razorpay, terminal)],
  ]);
  return (commands.get(command) ?? (() => usageShown(terminal)))();
}
