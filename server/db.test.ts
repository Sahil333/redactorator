import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    expect(tables.map(({ name }) => name)).toEqual(["account_events", "accounts", "counted", "entitlements", "identities"]);
    expect(again.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(again.pragma("user_version", { simple: true })).toBe(1);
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
    newer.pragma("user_version = 2");
    record(newer, "acct-a", 1, "account-made");
    newer.close();

    const older = openDatabase(path);
    expect(older.pragma("user_version", { simple: true })).toBe(2);
    expect(recent(older, "acct-a", 5)).toHaveLength(1);
    older.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});
