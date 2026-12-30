import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "vitest";
import { openDatabase } from "./db";
import { recent, record } from "./events";

test("opening a file makes every table once, sets its version, turns the write-ahead log on, and keeps the rows", async () => {
  const folder = await mkdtemp(join(tmpdir(), "server-db-"));
  try {
    const path = join(folder, "accounts.sqlite");
    const first = openDatabase(path);
    record(first, "acct-a", 1, "signed-in", { method: "email" });
    first.close();

    const again = openDatabase(path);
    const tables = again.prepare<[], { readonly name: string }>("select name from sqlite_master where type = 'table' order by name").all();
    expect(tables.map(({ name }) => name)).toEqual(["account_events", "accounts", "counted", "entitlements", "funnel_days", "identities", "razorpay_subscriptions"]);
    expect(again.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(again.pragma("user_version", { simple: true })).toBe(6);
    expect(recent(again, "acct-a", 5)).toEqual([{ at: 1, kind: "signed-in", detail: '{"method":"email"}' }]);
    again.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a file a newer release has moved on keeps its version and its rows", async () => {
  const folder = await mkdtemp(join(tmpdir(), "server-db-"));
  try {
    const path = join(folder, "accounts.sqlite");
    const newer = openDatabase(path);
    newer.exec("alter table accounts add column later text");
    newer.pragma("user_version = 7");
    record(newer, "acct-a", 1, "account-made");
    newer.close();

    const older = openDatabase(path);
    expect(older.pragma("user_version", { simple: true })).toBe(7);
    expect(recent(older, "acct-a", 5)).toHaveLength(1);
    older.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a file of the first version gains the later versions' table and columns, and keeps its rows", async () => {
  const folder = await mkdtemp(join(tmpdir(), "server-db-"));
  try {
    const path = join(folder, "accounts.sqlite");
    // The first version as a release before payment through Razorpay wrote it.
    const first = new Database(path);
    first.exec(firstVersion);
    first.pragma("user_version = 1");
    first.prepare("insert into accounts (id, email, email_key, created_at) values ('acct-a', 'a@example.com', 'a@example.com', 1)").run();
    first.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values ('acct-a', 'grant', 'grant-1', 5, 1)").run();
    first.close();

    const second = openDatabase(path);
    expect(second.pragma("user_version", { simple: true })).toBe(6);
    expect(second.prepare("select source, paid_until, subscription, period_start, period_end, paid_at, amount, currency, refunded_at from entitlements").all()).toEqual([
      { source: "grant", paid_until: 5, subscription: null, period_start: null, period_end: null, paid_at: null, amount: null, currency: null, refunded_at: null },
    ]);
    second.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_1', 'acct-a', 'plan_1', 'created', 2)").run();
    second.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a file of the second version gains the period's end and the subscription's start, and its rows keep theirs as null", async () => {
  const folder = await mkdtemp(join(tmpdir(), "server-db-"));
  try {
    const path = join(folder, "accounts.sqlite");
    const second = new Database(path);
    second.exec(firstVersion);
    second.exec(secondVersion);
    second.pragma("user_version = 2");
    second.prepare("insert into accounts (id, email, email_key, created_at) values ('acct-a', 'a@example.com', 'a@example.com', 1)").run();
    second.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at, period_start) values ('acct-a', 'razorpay', 'inv_1', 9, 1, 2)").run();
    second.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_1', 'acct-a', 'plan_1', 'active', 1)").run();
    second.close();

    const third = openDatabase(path);
    expect(third.pragma("user_version", { simple: true })).toBe(6);
    expect(third.prepare("select reference, paid_until, period_start, period_end from entitlements").all()).toEqual([{ reference: "inv_1", paid_until: 9, period_start: 2, period_end: null }]);
    expect(third.prepare("select id, status, start_at from razorpay_subscriptions").all()).toEqual([{ id: "sub_1", status: "active", start_at: null }]);
    third.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a file of the third version gains the duplicate's mark and the sweep's failing sync, and its rows keep none", async () => {
  const folder = await mkdtemp(join(tmpdir(), "server-db-"));
  try {
    const path = join(folder, "accounts.sqlite");
    const third = new Database(path);
    third.exec(firstVersion);
    third.exec(secondVersion);
    third.exec("alter table entitlements add column period_end integer; alter table razorpay_subscriptions add column start_at integer;");
    third.pragma("user_version = 3");
    third.prepare("insert into accounts (id, email, email_key, created_at) values ('acct-a', 'a@example.com', 'a@example.com', 1)").run();
    third.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_1', 'acct-a', 'plan_1', 'cancelled', 1)").run();
    third.close();

    const fourth = openDatabase(path);
    expect(fourth.pragma("user_version", { simple: true })).toBe(6);
    expect(fourth.prepare("select id, duplicate from razorpay_subscriptions").all()).toEqual([{ id: "sub_1", duplicate: 0 }]);
    expect(fourth.prepare("select id, sweep_failing_since, sweep_failure, tour from accounts").all()).toEqual([{ id: "acct-a", sweep_failing_since: null, sweep_failure: null, tour: "new" }]);
    fourth.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

const secondVersion = `
create table razorpay_subscriptions (id text primary key, account_id text not null references accounts(id), plan_id text not null, status text not null, expire_by integer, created_at integer not null, read_at integer);
alter table entitlements add column subscription text;
alter table entitlements add column period_start integer;
alter table entitlements add column paid_at integer;
alter table entitlements add column amount integer;
alter table entitlements add column currency text;
alter table entitlements add column refunded_at integer;
`;

const firstVersion = `
create table accounts (id text primary key, email text not null, email_key text not null unique, stripe_customer text, charge_failed_at integer, will_not_renew integer not null default 0, created_at integer not null);
create table identities (subject text primary key, account_id text not null references accounts(id));
create table counted (account_id text not null references accounts(id), document_id text not null, at integer not null, primary key (account_id, document_id));
create table entitlements (id integer primary key, account_id text not null references accounts(id), source text not null, reference text not null, note text, paid_until integer not null, created_at integer not null, unique (source, reference));
create table account_events (id integer primary key, account_id text not null, at integer not null, kind text not null, detail text not null);
`;
