import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { runAccount } from "./commands";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountFor } from "./identity";
import { storedSubscriptions, storeSubscription, sweepAccounts } from "./paidTime";
import { countedIds, paidUntil, remainingOf, stateOf } from "./plan";
import { razorpayClient, type RazorpayClient } from "./razorpay";
import { razorpayControls, startRazorpayStandIn } from "./standins/razorpay";
import { razorpayKey, razorpaySettings } from "./testing";

const day = 24 * 60 * 60;
// 2026-12-12 12:00:00 UTC.
const now = Date.UTC(2026, 11, 12, 12) / 1000;
let db: Db;
let id: string;
let said: string[];
let asked: string[];
let answer: boolean;

const terminal = {
  say: (line: string) => void said.push(line),
  confirm: async (question: string) => {
    asked.push(question);
    return answer;
  },
};

beforeEach(() => {
  db = openDatabase(":memory:");
  said = [];
  asked = [];
  answer = true;
  const account = accountFor(db, { subject: "email|1", email: "Jane.Roe@gmail.com", proven: true, method: "email" }, now);
  if (account === "unproven") throw new Error("not made");
  id = account.id;
});

let standIn: Awaited<ReturnType<typeof startRazorpayStandIn>>;
let controls: ReturnType<typeof razorpayControls>;
const client = (): RazorpayClient => razorpayClient(razorpaySettings(standIn.base));
const notAsked = (): RazorpayClient => {
  throw new Error("Razorpay was asked");
};
// Nothing listens on the discard port.
const unreachable = (): RazorpayClient => razorpayClient(razorpaySettings("http://127.0.0.1:9/"));

beforeAll(async () => {
  standIn = await startRazorpayStandIn({ ...razorpayKey, planId: "plan_unit", port: 0 });
  controls = razorpayControls(standIn.base);
});

afterAll(() => standIn.close());

const plan = (): string => "plan_unit";
const run = (...args: string[]) => runAccount(args, db, now, terminal, client, plan);

test("show prints the account's state, paid time, counted documents and its last events", async () => {
  db.prepare("insert into counted (account_id, document_id, at) values (?, 'doc-1', ?), (?, 'doc-2', ?)").run(id, now, id, now);

  expect(await run("show", "janeroe+x@gmail.com")).toBe(0);

  expect(said).toEqual([
    `Account:    ${id}`,
    "Address:    Jane.Roe@gmail.com",
    "State:      free",
    "Paid until: never paid",
    "Counted:    2 documents",
    "Razorpay:   no subscription",
    "Renewal:    no failed charge; renews",
    "Recent events, newest first:",
    `  2026-12-12 12:00:00 UTC  identity-linked  {"method":"email"}`,
    "  2026-12-12 12:00:00 UTC  account-made  {}",
  ]);
});

test("grant on an account with no paid time warns that it will lock, asks, and on yes writes a grant to the end of that day in India", async () => {
  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", "pilot")).toBe(0);

  // Midnight in India as 1 February begins.
  const until = Date.UTC(2027, 0, 31, 18, 30) / 1000;
  expect(said[0]).toBe(
    "Jane.Roe@gmail.com has had no paid time. Once it has, the account locks 7 days after its paid time ends: after this grant, on 2027-02-08 (India time), unless it pays. That includes the documents it added while free.",
  );
  expect(asked).toEqual(["Give the grant?"]);
  expect(said.at(-1)).toBe("Jane.Roe@gmail.com is paid until the end of 2027-01-31 in India (2027-01-31 18:30:00 UTC).");
  expect(paidUntil(db, id)).toBe(until);
  expect(stateOf(db, id, now)).toBe("paid");
  expect(db.prepare("select source, note from entitlements").all()).toEqual([{ source: "grant", note: "pilot" }]);
  expect(recent(db, id, 1)).toEqual([{ at: now, kind: "grant", detail: `{"until":${until}}` }]);

  await run("show", "jane.roe@gmail.com");
  expect(said).toContain("Paid until: 2027-01-31 18:30:00 UTC, locks 2027-02-07 18:30:00 UTC");
});

/** The day `seconds` falls on in India, as the app writes it there. */
const dayInIndia = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });

test.each([
  ["2027-01-10", "2027-01-11T00:00:00+05:30", "10 January 2027", "11 January 2027"],
  ["2026-12-31", "2027-01-01T00:00:00+05:30", "31 December 2026", "1 January 2027"],
  ["2028-02-29", "2028-03-01T00:00:00+05:30", "29 February 2028", "1 March 2028"],
])("a grant until %s ends at midnight in India as the next day begins, the instant a Razorpay period ending that day ends, so in India its last day paid is that day and a plan paid for during it starts the next", async (day, end, last, next) => {
  await run("grant", "jane.roe@gmail.com", "--until", day, "--note", "pilot", "--yes");

  const until = paidUntil(db, id) ?? 0;
  expect(until).toBe(Date.parse(end) / 1000);
  expect(dayInIndia(until - 1)).toBe(last);
  expect(dayInIndia(until)).toBe(next);
});

test("grant on an account with no paid time writes nothing when the answer is no", async () => {
  answer = false;

  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", "pilot")).toBe(1);

  expect(said.at(-1)).toBe("No grant given.");
  expect(paidUntil(db, id)).toBeUndefined();
});

test("--yes gives the grant without asking, still saying the account will lock", async () => {
  expect(await run("grant", "jane.roe@gmail.com", "--until", "2036-12-12", "--note", "test", "--yes")).toBe(0);

  expect(asked).toEqual([]);
  expect(said[0]).toContain("has had no paid time");
  expect(stateOf(db, id, now)).toBe("paid");
});

test("a second grant to an account with paid time asks nothing, and the later end wins", async () => {
  await run("grant", "jane.roe@gmail.com", "--until", "2027-06-30", "--note", "first", "--yes");
  said = [];

  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-03-01", "--note", "second")).toBe(0);

  expect(asked).toEqual([]);
  expect(said).toEqual(["Jane.Roe@gmail.com is paid until 2027-06-30 18:30:00 UTC, later than this grant, which ends at the end of 2027-03-01 in India (2027-03-01 18:30:00 UTC)."]);
  expect(paidUntil(db, id)).toBe(Date.UTC(2027, 5, 30, 18, 30) / 1000);
});

test("a grant that ended more than 7 days ago leaves the account lapsed", async () => {
  await run("grant", "jane.roe@gmail.com", "--until", "2026-12-01", "--note", "ended", "--yes");

  expect(stateOf(db, id, now)).toBe("lapsed");
  expect(stateOf(db, id, now - 6 * day)).toBe("paid");
});

test("uncount removes the account's n most recently counted documents, gives that many back and logs it", async () => {
  const count = db.prepare("insert into counted (account_id, document_id, at) values (?, ?, ?)");
  count.run(id, "doc-1", now - 3 * day);
  count.run(id, "doc-2", now - day);
  count.run(id, "doc-3", now - day);
  count.run(id, "doc-4", now - 2 * day);

  expect(await run("uncount", "jane.roe@gmail.com", "2")).toBe(0);

  expect([...countedIds(db, id)].toSorted()).toEqual(["doc-1", "doc-4"]);
  expect(remainingOf(db, id)).toBe(8);
  expect(said).toEqual(["Jane.Roe@gmail.com: 2 counted documents removed; 8 free documents left."]);
  expect(recent(db, id, 1)).toEqual([{ at: now, kind: "uncount", detail: '{"removed":2}' }]);

  expect(await run("uncount", "jane.roe@gmail.com", "5")).toBe(0);
  expect(countedIds(db, id).size).toBe(0);
  expect(said.at(-1)).toBe("Jane.Roe@gmail.com: 2 counted documents removed; 10 free documents left.");
});

test("an address with no account is named, and nothing is written", async () => {
  expect(await run("show", "nobody@example.com")).toBe(1);
  expect(await run("grant", "nobody@example.com", "--until", "2027-01-31", "--note", "x", "--yes")).toBe(1);
  expect(await run("uncount", "nobody@example.com", "1")).toBe(1);
  expect(await run("end", "nobody@example.com")).toBe(1);
  expect(await run("delete", "nobody@example.com", "--yes")).toBe(1);
  expect(await run("sync", "nobody@example.com")).toBe(1);

  expect(said).toEqual(Array.from({ length: 6 }, () => "No account has the address nobody@example.com."));
  expect(db.prepare("select count(*) as n from entitlements").get()).toEqual({ n: 0 });
});

test.each([
  [[]],
  [["show"]],
  [["show", "a@example.com", "b@example.com"]],
  [["delete", "a@example.com", "b@example.com"]],
  [["delete", "jane.roe@gmail.com", "1"]],
  [["remove", "jane.roe@gmail.com"]],
  [["show", "a@example.com", "--force"]],
  [["grant", "jane.roe@gmail.com", "--note", "x"]],
  [["grant", "jane.roe@gmail.com", "--until", "2027-02-30", "--note", "x"]],
  [["grant", "jane.roe@gmail.com", "--until", "31/01/2027", "--note", "x"]],
  [["grant", "jane.roe@gmail.com", "--until", "2027-01-31"]],
  [["grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", ""]],
  [["uncount", "jane.roe@gmail.com"]],
  [["uncount", "jane.roe@gmail.com", "0"]],
  [["uncount", "jane.roe@gmail.com", "two"]],
  [["uncount", "jane.roe@gmail.com", "1", "2"]],
  [["sync", "jane.roe@gmail.com", "--all"]],
  [["sync", "--all", "--yes"]],
  [["show", "--all"]],
])("%o prints the usage, exits 2 and writes nothing", async (args) => {
  expect(await run(...args)).toBe(2);

  expect(said[0]).toMatch(/^Usage:/);
  expect(paidUntil(db, id)).toBeUndefined();
});

/** Gives the account a subscription in the stand-in, stored as checkout stores it, paid unless `paid` is false, and its row. */
async function subscribed({ paid = true } = {}): Promise<string> {
  const subscription = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  storeSubscription(db, id, subscription, now);
  if (paid) {
    await controls.pay(subscription.id);
    db.prepare("update razorpay_subscriptions set status = 'active' where id = ?").run(subscription.id);
    db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at, subscription) values (?, 'razorpay', ?, ?, ?, ?)").run(id, `inv_${subscription.id}`, now + 20 * day, now, subscription.id);
  }
  return subscription.id;
}

test("grant on an account with a live subscription warns that Razorpay still charges it on its own date, asks, and gives nothing without the yes", async () => {
  const subscription = await subscribed();
  answer = false;

  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", "goodwill")).toBe(1);

  expect(said).toEqual([
    `Jane.Roe@gmail.com has a live subscription, ${subscription}. Razorpay will still charge it on its own date, whatever this grant gives, so the person may pay for days the grant covers.`,
    "No grant given.",
  ]);
  expect(asked).toEqual(["Give the grant?"]);
  expect(db.prepare("select count(*) as n from entitlements where source = 'grant'").get()).toEqual({ n: 0 });

  answer = true;
  said = [];
  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", "goodwill")).toBe(0);
  expect(said.at(-1)).toBe("Jane.Roe@gmail.com is paid until the end of 2027-01-31 in India (2027-01-31 18:30:00 UTC).");
  expect(paidUntil(db, id)).toBe(Date.UTC(2027, 0, 31, 18, 30) / 1000);
});

test("grant on an account with a live subscription that starts later names the day it first charges; --yes gives it without asking", async () => {
  await run("grant", "jane.roe@gmail.com", "--until", "2027-01-10", "--note", "pilot", "--yes");
  const startAt = paidUntil(db, id);
  const made = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600, ...(startAt !== undefined && { startAt }) });
  storeSubscription(db, id, made, now);
  await controls.pay(made.id);
  await run("sync", "jane.roe@gmail.com");
  said = [];

  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-02-10", "--note", "more", "--yes")).toBe(0);

  expect(asked).toEqual([]);
  expect(said).toEqual([
    `Jane.Roe@gmail.com has a live subscription, ${made.id}, which starts on 2027-01-11 (India time). Razorpay will still charge it then, whatever this grant gives, so the person may pay for days the grant covers.`,
    "Jane.Roe@gmail.com is paid until the end of 2027-02-10 in India (2027-02-10 18:30:00 UTC).",
  ]);
});

test("show marks a second live subscription that a sync cancelled as a duplicate", async () => {
  const first = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  const second = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  storeSubscription(db, id, first, now - 60);
  storeSubscription(db, id, second, now);
  await controls.pay(first.id);
  await controls.pay(second.id);
  await run("sync", "jane.roe@gmail.com");
  said = [];

  expect(await runAccount(["show", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(said.filter((line) => line.startsWith("Razorpay:"))).toEqual([
    `Razorpay:   ${second.id} cancelled as a duplicate, made 2026-12-12 12:00:00 UTC, read 2026-12-12 12:00:00 UTC`,
    `Razorpay:   ${first.id} active, made 2026-12-12 11:59:00 UTC, read 2026-12-12 12:00:00 UTC`,
  ]);
  expect(said.filter((line) => line.startsWith("Payment:")).map((line) => line.split(", ").at(-1))).toEqual(expect.arrayContaining([first.id, second.id]));
});

test("show says when the sweep's sync of the account began to fail and its last reason, recorded once for the run of failures, and says nothing once a sync succeeds", async () => {
  const logged: string[] = [];
  const log = (line: string) => void logged.push(line);
  db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000000', ?, 'plan_unit', 'created', ?)").run(id, now);
  const sweepLine = async () => {
    said = [];
    await runAccount(["show", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan);
    return said.filter((line) => line.startsWith("Sweep:"));
  };
  const failingEvents = () => db.prepare("select at from account_events where kind = 'sweep-failing'").all();

  await sweepAccounts(db, client(), now, log);
  expect(await sweepLine()).toEqual(["Sweep:      not synced since 2026-12-12 12:00:00 UTC; last: Razorpay refused (400): The id provided does not exist"]);

  await sweepAccounts(db, unreachable(), now + 3600, log);
  expect(await sweepLine()).toEqual(["Sweep:      not synced since 2026-12-12 12:00:00 UTC; last: No answer from Razorpay to GET /v1/subscriptions/sub_Unknown0000000"]);
  expect(failingEvents()).toEqual([{ at: now }]);
  expect(logged).toHaveLength(2);

  db.prepare("delete from razorpay_subscriptions").run();
  await subscribed({ paid: false });
  await sweepAccounts(db, client(), now + 7200, log);
  expect(await sweepLine()).toEqual([]);
  expect(said).toContain(`  2026-12-12 12:00:00 UTC  sweep-failing  {}`);
  expect(failingEvents()).toEqual([{ at: now }]);
  expect(logged).toHaveLength(2);
});

test("show lists each subscription, newest first, with its status as last read, when it was made and when read, and makes no call", async () => {
  const first = await subscribed();
  db.prepare("update razorpay_subscriptions set read_at = ? where id = ?").run(now + 60, first);
  const second = await subscribed({ paid: false });
  db.prepare("update razorpay_subscriptions set created_at = ? where id = ?").run(now + 120, second);

  expect(await runAccount(["show", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(said.filter((line) => line.startsWith("Razorpay:"))).toEqual([
    `Razorpay:   ${second} created, made 2026-12-12 12:02:00 UTC, read never`,
    `Razorpay:   ${first} active, made 2026-12-12 12:00:00 UTC, read 2026-12-12 12:01:00 UTC`,
  ]);
});

test("show lists each paid invoice, newest first, with its period, amount, subscription and whether it was refunded, so a payment on a cancelled subscription can be found to refund", async () => {
  const subscription = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  storeSubscription(db, id, subscription, now);
  await controls.pay(subscription.id, { start: now - 30 * day, end: now });
  await controls.renew(subscription.id, { start: now, end: now + 31 * day, paid: true });
  await run("sync", "jane.roe@gmail.com");
  await controls.refund(subscription.id);
  await run("sync", "jane.roe@gmail.com");
  said = [];

  expect(await runAccount(["show", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(said.filter((line) => line.startsWith("Payment:"))).toEqual([
    `Payment:    from 2026-12-12 12:00:00 UTC, 1299.00 INR, ${subscription.id}, refunded`,
    `Payment:    2026-11-12 12:00:00 UTC to 2026-12-12 12:00:00 UTC, 1299.00 INR, ${subscription.id}`,
  ]);
});

test("end cancels the account's subscription in Razorpay at once, with its unpaid invoices, and ends its paid time 7 days ago, so it is lapsed from its next check-in", async () => {
  const subscription = await subscribed();
  await controls.renew(subscription, { start: now + 20 * day, end: now + 50 * day, paid: false });
  db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', 'grant-1', ?, ?)").run(id, now + 90 * day, now);

  expect(await run("end", "jane.roe@gmail.com")).toBe(0);

  expect(said).toEqual([
    "Jane.Roe@gmail.com: 1 subscriptions cancelled in Razorpay; 2 entitlements ended. The account is lapsed from its next check-in.",
    "Refund the payment in Razorpay's dashboard (Transactions, Payments) if you have not.",
  ]);
  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(storedSubscriptions(db, id)[0]?.status).toBe("cancelled");
  expect(paidUntil(db, id)).toBe(now - 7 * day - 1);
  expect(stateOf(db, id, now)).toBe("lapsed");
  expect(recent(db, id, 3)).toEqual([
    { at: now, kind: "end", detail: '{"entitlements":2,"cancelled":1}' },
    { at: now, kind: "cancelled", detail: '{"why":"owner"}' },
    { at: now, kind: "subscription", detail: '{"status":"cancelled"}' },
  ]);
});

test("end cancels an unfinished subscription too, which could still be paid until its link expires, and leaves an ended one alone", async () => {
  const unfinished = await subscribed({ paid: false });
  const ended = await subscribed();
  await client().cancelSubscription(ended);

  expect(await run("end", "jane.roe@gmail.com")).toBe(0);

  expect(said[0]).toMatch(/^Jane\.Roe@gmail\.com: 1 subscriptions cancelled in Razorpay;/);
  expect(await controls.subscription(unfinished)).toMatchObject({ status: "cancelled" });
});

test("end on an account with no subscription, or only ended ones, ends its grants without asking Razorpay", async () => {
  await run("grant", "jane.roe@gmail.com", "--until", "2027-06-30", "--note", "pilot", "--yes");
  said = [];

  expect(await runAccount(["end", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(said).toEqual(["Jane.Roe@gmail.com: 0 subscriptions cancelled in Razorpay; 1 entitlements ended. The account is lapsed from its next check-in."]);
  expect(stateOf(db, id, now)).toBe("lapsed");
});

test("when Razorpay cannot cancel the subscription, end says so and ends nothing", async () => {
  await subscribed();
  said = [];

  expect(await runAccount(["end", "jane.roe@gmail.com"], db, now, terminal, unreachable, plan)).toBe(1);

  expect(said[0]).toMatch(/^Razorpay did not cancel the subscription, so nothing was ended\. Run the command again shortly: /);
  expect(stateOf(db, id, now)).toBe("paid");
});

/** How many rows each of the account's tables holds for `id`, and the account's own row. */
const rowsOf = (accountId: string) =>
  Object.fromEntries(
    ["accounts", "identities", "counted", "entitlements", "razorpay_subscriptions", "account_events"].map((table) => [
      table,
      db.prepare<[string], { readonly n: number }>(`select count(*) as n from ${table} where ${table === "accounts" ? "id" : "account_id"} = ?`).get(accountId)?.n,
    ]),
  );

const noRows = { accounts: 0, identities: 0, counted: 0, entitlements: 0, razorpay_subscriptions: 0, account_events: 0 };

test("delete says what it deletes, asks, and on yes cancels the subscriptions in Razorpay, deletes every row of the account, writes no event, and names the subscriptions for an erasure request", async () => {
  const live = await subscribed();
  const unfinished = await subscribed({ paid: false });
  db.prepare("insert into counted (account_id, document_id, at) values (?, 'doc-1', ?)").run(id, now);
  accountFor(db, { subject: "google-oauth2|2", email: "jane.roe@gmail.com", proven: true, method: "google" }, now);
  const ids = [live, unfinished].toSorted();

  expect(await run("delete", "jane.roe@gmail.com")).toBe(0);

  expect(asked).toEqual(["Delete the account?"]);
  expect(said).toEqual([
    `This deletes Jane.Roe@gmail.com (${id}) and everything the server keeps about it, and cancels any of its subscriptions in Razorpay that may still charge. It cannot be undone.`,
    `Deleted Jane.Roe@gmail.com (${id}): the account, 1 counted documents, 1 entitlements, 2 ways of signing in, 2 Razorpay subscriptions, 5 events. 2 subscriptions cancelled in Razorpay.`,
    "Now delete its users in Auth0's dashboard, under User Management, Users: email|1, google-oauth2|2.",
    `Razorpay keeps the phone number and email address given on its payment page, on these subscriptions and their payments: ${ids.join(", ")}. No call removes them. To ask Razorpay to erase them, write to Razorpay's support from the dashboard naming these subscriptions.`,
  ]);
  expect(await controls.subscription(live)).toMatchObject({ status: "cancelled" });
  expect(await controls.subscription(unfinished)).toMatchObject({ status: "cancelled" });
  expect(rowsOf(id)).toEqual(noRows);
  expect(db.prepare("select count(*) as n from account_events").get()).toEqual({ n: 0 });
});

test("delete reads and cancels a subscription stored with a status this release does not know, as one that might still charge", async () => {
  const subscription = await subscribed();
  db.prepare("update razorpay_subscriptions set status = 'reactivated' where id = ?").run(subscription);

  expect(await run("delete", "jane.roe@gmail.com", "--yes")).toBe(0);

  expect(await controls.subscription(subscription)).toMatchObject({ status: "cancelled" });
  expect(rowsOf(id)).toEqual(noRows);
});

test("delete deletes nothing, and asks nothing of Razorpay, when the answer is no", async () => {
  await subscribed();
  answer = false;
  const before = rowsOf(id);

  expect(await runAccount(["delete", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(1);

  expect(said.at(-1)).toBe("Nothing deleted.");
  expect(rowsOf(id)).toEqual(before);
});

test("delete --yes deletes an account with no subscription without asking, and without asking Razorpay", async () => {
  await run("grant", "jane.roe@gmail.com", "--until", "2027-06-30", "--note", "pilot", "--yes");
  said = [];

  expect(await runAccount(["delete", "jane.roe@gmail.com", "--yes"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(asked).toEqual([]);
  expect(said[1]).toBe(`Deleted Jane.Roe@gmail.com (${id}): the account, 0 counted documents, 1 entitlements, 1 ways of signing in, 0 Razorpay subscriptions, 3 events. 0 subscriptions cancelled in Razorpay.`);
  expect(said).toHaveLength(3);
  expect(rowsOf(id)).toEqual(noRows);
});

test("a subscription already cancelled in Razorpay's dashboard counts as cancelled, and delete goes on", async () => {
  const subscription = await subscribed();
  await client().cancelSubscription(subscription);

  expect(await run("delete", "jane.roe@gmail.com", "--yes")).toBe(0);

  expect(said[1]).toMatch(/ 0 subscriptions cancelled in Razorpay\.$/);
  expect(rowsOf(id)).toEqual(noRows);
});

test("when Razorpay cannot be reached, delete says so, deletes nothing and exits non-zero", async () => {
  await subscribed();
  const before = rowsOf(id);

  expect(await runAccount(["delete", "jane.roe@gmail.com", "--yes"], db, now, terminal, unreachable, plan)).toBe(1);

  expect(said.at(-1)).toMatch(/^Razorpay could not be asked to cancel the subscriptions, so nothing was deleted\. Run the command again shortly: /);
  expect(rowsOf(id)).toEqual(before);
});

test("an account that started a payment while Razorpay was asked, and so has another subscription, is kept", async () => {
  await subscribed();

  const racing = () => {
    db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_New0000000000', ?, 'plan_unit', 'created', ?)").run(id, now);
    return client();
  };
  expect(await runAccount(["delete", "jane.roe@gmail.com", "--yes"], db, now, terminal, racing, plan)).toBe(1);

  expect(said.at(-1)).toBe("Jane.Roe@gmail.com started a payment while it was being deleted, so its account was kept. Run the command again.");
  expect(rowsOf(id).accounts).toBe(1);
});

test("an account another run deleted while Razorpay was asked is reported, not deleted twice", async () => {
  await subscribed();

  const racing = () => {
    db.exec(`delete from entitlements; delete from identities; delete from account_events; delete from razorpay_subscriptions; delete from accounts where id = '${id}'`);
    return client();
  };
  expect(await runAccount(["delete", "jane.roe@gmail.com", "--yes"], db, now, terminal, racing, plan)).toBe(1);

  expect(said.at(-1)).toBe("Jane.Roe@gmail.com was deleted meanwhile, by another run of this command.");
});

test("sync reads the account's subscriptions, every paid invoice's refund included, and says what changed", async () => {
  const subscription = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  storeSubscription(db, id, subscription, now);
  await controls.pay(subscription.id, { start: now - 60 * day, end: now - 30 * day });
  await controls.renew(subscription.id, { start: now - 30 * day, end: now + day, paid: true });

  expect(await run("sync", "jane.roe@gmail.com")).toBe(0);
  expect(said).toEqual([
    "Jane.Roe@gmail.com: synced. Changed:",
    "  State:      paid",
    "  Paid until: 2026-12-13 12:00:00 UTC, locks 2026-12-20 12:00:00 UTC",
    `  Razorpay:   ${subscription.id} active, made 2026-12-12 12:00:00 UTC`,
  ]);

  said = [];
  expect(await run("sync", "jane.roe@gmail.com")).toBe(0);
  expect(said).toEqual(["Jane.Roe@gmail.com: synced; nothing changed."]);
});

test("sync finds a refund of an older period, which an ordinary sync does not read", async () => {
  const subscription = await client().createSubscription({ planId: "plan_unit", accountId: id, expireBy: Math.floor(Date.now() / 1000) + 3600 });
  storeSubscription(db, id, subscription, now);
  await controls.pay(subscription.id, { start: now - 60 * day, end: now - 30 * day });
  await run("sync", "jane.roe@gmail.com");
  await controls.refund(subscription.id);
  said = [];

  expect(await run("sync", "jane.roe@gmail.com")).toBe(0);

  expect(paidUntil(db, id)).toBe(now - 60 * day);
  expect(said).toContain("  Paid until: 2026-10-13 12:00:00 UTC, locks 2026-10-20 12:00:00 UTC");
});

test("sync of an account with no subscription makes no call; when Razorpay does not answer it says so and writes nothing", async () => {
  expect(await runAccount(["sync", "jane.roe@gmail.com"], db, now, terminal, notAsked, plan)).toBe(0);
  expect(said).toEqual(["Jane.Roe@gmail.com has no Razorpay subscription; nothing to sync."]);

  await subscribed();
  said = [];
  expect(await runAccount(["sync", "jane.roe@gmail.com"], db, now, terminal, unreachable, plan)).toBe(1);
  expect(said[0]).toMatch(/^Razorpay did not answer, so nothing was synced\. Run the command again shortly: /);
});

test("a person who signs up again after a delete gets a new account with a new allowance", async () => {
  db.prepare("insert into counted (account_id, document_id, at) values (?, 'doc-1', ?)").run(id, now);
  await run("delete", "jane.roe@gmail.com", "--yes");

  const again = accountFor(db, { subject: "email|1", email: "Jane.Roe@gmail.com", proven: true, method: "email" }, now + day);
  if (again === "unproven") throw new Error("not made");

  expect(again.id).not.toBe(id);
  expect(remainingOf(db, again.id)).toBe(10);
  expect(stateOf(db, again.id, now + day)).toBe("free");
});

describe("sync --all (goal G13)", () => {
  // A stand-in of its own for each test, so that the plan lists only the test's subscriptions.
  beforeEach(async () => {
    await standIn.close();
    standIn = await startRazorpayStandIn({ ...razorpayKey, planId: "plan_unit", port: 0 });
    controls = razorpayControls(standIn.base);
  });

  /** Makes an account at `email`: its id. */
  function accountAt(email: string): string {
    const made = accountFor(db, { subject: `email|${email}`, email, proven: true, method: "email" }, now);
    if (made === "unproven") throw new Error("not made");
    return made.id;
  }

  /** A subscription made for `accountId` in the stand-in and paid for the period from `start` to `end`, stored unless `stored` is false. */
  async function paidSubscription(accountId: string, period: { readonly start: number; readonly end: number }, { stored = true } = {}): Promise<string> {
    const made = await client().createSubscription({ planId: "plan_unit", accountId, expireBy: Math.floor(Date.now() / 1000) + 3600 });
    await controls.pay(made.id, period);
    if (stored) storeSubscription(db, accountId, made, now);
    return made.id;
  }

  /** A restore from a copy made before the account's subscriptions: their rows and what they paid for are gone. */
  function restoredWithout(accountId: string): void {
    db.prepare("delete from entitlements where account_id = ? and source = 'razorpay'").run(accountId);
    db.prepare("delete from razorpay_subscriptions where account_id = ?").run(accountId);
  }

  const rowsOfAll = () => ({
    subscriptions: db.prepare("select id, account_id, status, duplicate from razorpay_subscriptions order by id").all(),
    entitlements: db.prepare("select account_id, source, reference, paid_until, refunded_at from entitlements order by reference").all(),
    events: db.prepare("select count(*) as n from account_events").get(),
  });

  test("after a restore that lost the subscription rows, it finds them again and the account is paid again with the same paid-until; one naming no account is left alone; a second run changes nothing", async () => {
    const until = now + 29 * day;
    const subscription = await paidSubscription(id, { start: now - day, end: until });
    await run("sync", "jane.roe@gmail.com");
    expect(paidUntil(db, id)).toBe(until);
    restoredWithout(id);
    expect(stateOf(db, id, now)).toBe("free");
    // A subscription of an account the server no longer has, as one deleted since.
    await paidSubscription("acct-gone", { start: now - day, end: until }, { stored: false });
    said = [];

    expect(await run("sync", "--all")).toBe(0);

    expect(said).toEqual([
      "Razorpay lists 2 subscriptions of the plan: 0 stored here already, 1 stored again for the accounts their notes name, 1 naming no account here, left alone.",
      `Jane.Roe@gmail.com: stored again: ${subscription}.`,
      "Jane.Roe@gmail.com: synced. Changed:",
      "  State:      paid",
      "  Paid until: 2027-01-10 12:00:00 UTC, locks 2027-01-17 12:00:00 UTC",
      "Synced 1 of 1 accounts.",
    ]);
    expect(paidUntil(db, id)).toBe(until);
    expect(stateOf(db, id, now)).toBe("paid");
    expect(storedSubscriptions(db, id).map(({ id: stored, status }) => [stored, status])).toEqual([[subscription, "active"]]);
    expect(db.prepare("select count(*) as n from razorpay_subscriptions").get()).toEqual({ n: 1 });

    const before = rowsOfAll();
    said = [];
    expect(await run("sync", "--all")).toBe(0);
    expect(said).toEqual([
      "Razorpay lists 2 subscriptions of the plan: 1 stored here already, 0 stored again for the accounts their notes name, 1 naming no account here, left alone.",
      "Jane.Roe@gmail.com: synced; nothing changed.",
      "Synced 1 of 1 accounts.",
    ]);
    expect(rowsOfAll()).toEqual(before);
  });

  test("a subscription found again is stored with the time Razorpay made it, so the earliest made is the one the duplicate rule keeps", async () => {
    const earlier = await paidSubscription(id, { start: now - day, end: now + 29 * day }, { stored: false });
    const later = await paidSubscription(id, { start: now - day, end: now + 29 * day }, { stored: false });

    expect(await run("sync", "--all")).toBe(0);

    const made = db.prepare<[], { readonly id: string; readonly created_at: number }>("select id, created_at from razorpay_subscriptions").all();
    expect(made.every(({ created_at }) => Math.abs(created_at - Date.now() / 1000) < 60)).toBe(true);
    const statuses = new Map(storedSubscriptions(db, id).map(({ id: stored, status }) => [stored, status]));
    expect([statuses.get(earlier), statuses.get(later)]).toEqual(["active", "cancelled"]);
  });

  test("one account's failure does not stop the rest: it is named with the reason, the others are synced, and the command exits 1", async () => {
    const other = accountAt("ann.lee@example.com");
    const subscription = await paidSubscription(other, { start: now - day, end: now + 29 * day });
    // A stored subscription Razorpay does not recognise keeps that account's sync failing.
    db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000000', ?, 'plan_unit', 'active', ?)").run(id, now);

    expect(await run("sync", "--all")).toBe(1);

    expect(said).toEqual([
      "Razorpay lists 1 subscriptions of the plan: 1 stored here already, 0 stored again for the accounts their notes name, 0 naming no account here, left alone.",
      "ann.lee@example.com: synced. Changed:",
      "  State:      paid",
      "  Paid until: 2027-01-10 12:00:00 UTC, locks 2027-01-17 12:00:00 UTC",
      `  Razorpay:   ${subscription} active, made 2026-12-12 12:00:00 UTC`,
      "Jane.Roe@gmail.com: not synced: Razorpay refused (400): The id provided does not exist",
      "Synced 1 of 2 accounts; 1 not synced. Run the command again shortly for those.",
    ]);
    expect(storedSubscriptions(db, other)[0]?.id).toBe(subscription);
  });

  test("pages through more than 100 subscriptions, 100 at a time", async () => {
    for (let n = 0; n < 150; n += 1) await client().createSubscription({ planId: "plan_unit", accountId: "acct-gone", expireBy: Math.floor(Date.now() / 1000) + 3600 });
    const subscription = await paidSubscription(id, { start: now - day, end: now + 29 * day }, { stored: false });

    expect(await run("sync", "--all")).toBe(0);

    expect(said[0]).toBe("Razorpay lists 151 subscriptions of the plan: 0 stored here already, 1 stored again for the accounts their notes name, 150 naming no account here, left alone.");
    expect(storedSubscriptions(db, id).map(({ id: stored }) => stored)).toEqual([subscription]);
    expect((await controls.calls()).filter((call) => call === "GET /v1/subscriptions")).toHaveLength(2);
  });

  test("a 429 from Razorpay is tried again after its Retry-After, and the run goes on", async () => {
    const subscription = await paidSubscription(id, { start: now - day, end: now + 29 * day }, { stored: false });
    await controls.tooMany(2, "0");

    expect(await run("sync", "--all")).toBe(0);

    expect(said.at(-1)).toBe("Synced 1 of 1 accounts.");
    expect(storedSubscriptions(db, id).map(({ id: stored }) => stored)).toEqual([subscription]);
    expect((await controls.calls()).filter((call) => call === "GET /v1/subscriptions")).toHaveLength(3);
  });

  test("a setting it needs that is missing is named, and nothing is asked of Razorpay", async () => {
    const missing = () => {
      throw new Error("Missing settings: RAZORPAY_PLAN_ID");
    };

    expect(await runAccount(["sync", "--all"], db, now, terminal, client, missing)).toBe(1);

    expect(said).toEqual(["Missing settings: RAZORPAY_PLAN_ID"]);
    expect(await controls.calls()).toEqual([]);
  });

  test("when Razorpay does not answer the list, nothing is stored or synced and it exits 1", async () => {
    await paidSubscription(id, { start: now - day, end: now + 29 * day }, { stored: false });

    expect(await runAccount(["sync", "--all"], db, now, terminal, unreachable, plan)).toBe(1);

    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^Razorpay did not answer the list of the plan's subscriptions, so nothing was stored or synced\. Run the command again shortly: /);
    expect(db.prepare("select count(*) as n from razorpay_subscriptions").get()).toEqual({ n: 0 });
  });
});

test("stats prints every step for both windows in straight columns, and does not ask Razorpay", async () => {
  const add = db.prepare("insert into funnel_days (day, step, count) values (?, ?, ?)");
  add.run("2026-12-12", "visitor-downloaded", 12);
  add.run("2026-11-20", "visitor-downloaded", 1000);

  expect(await runAccount(["stats"], db, now, terminal, notAsked, plan)).toBe(0);

  expect(said).toEqual([
    "                      7 days   30 days",
    "opened-app                 0         0",
    "visitor-opened             0         0",
    "visitor-added              0         0",
    "visitor-downloaded        12      1012",
    "visitor-limit              0         0",
    "visitor-signed-in          0         0",
    "started-sign-in            0         0",
    "signed-up                  1         1",
    "used-app                   0         0",
    "came-back                  0         0",
  ]);
});
