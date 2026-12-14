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
    expect(tables.map(({ name }) => name)).toEqual(["account_events", "accounts", "counted", "entitlements", "identities", "razorpay_subscriptions"]);
    expect(again.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(again.pragma("user_version", { simple: true })).toBe(2);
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
    newer.pragma("user_version = 3");
    record(newer, "acct-a", 1, "account-made");
    newer.close();

    const older = openDatabase(path);
    expect(older.pragma("user_version", { simple: true })).toBe(3);
    expect(recent(older, "acct-a", 5)).toHaveLength(1);
    older.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a file of the first version gains the second's table and columns, and keeps its rows", async () => {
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
    expect(second.pragma("user_version", { simple: true })).toBe(2);
    expect(second.prepare("select source, paid_until, subscription, period_start, paid_at, amount, currency, refunded_at from entitlements").all()).toEqual([
      { source: "grant", paid_until: 5, subscription: null, period_start: null, paid_at: null, amount: null, currency: null, refunded_at: null },
    ]);
    second.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_1', 'acct-a', 'plan_1', 'created', 2)").run();
    second.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});

const firstVersion = `
create table accounts (id text primary key, email text not null, email_key text not null unique, stripe_customer text, charge_failed_at integer, will_not_renew integer not null default 0, created_at integer not null);
create table identities (subject text primary key, account_id text not null references accounts(id));
create table counted (account_id text not null references accounts(id), document_id text not null, at integer not null, primary key (account_id, document_id));
create table entitlements (id integer primary key, account_id text not null references accounts(id), source text not null, reference text not null, note text, paid_until integer not null, created_at integer not null, unique (source, reference));
create table account_events (id integer primary key, account_id text not null, at integer not null, kind text not null, detail text not null);
`;
