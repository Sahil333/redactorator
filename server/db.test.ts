import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openDatabase } from "./db";
import { recent, record } from "./events";

test("opening a file makes every table once, turns the write-ahead log on, and keeps the rows", async () => {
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
    expect(recent(again, "acct-a", 5)).toEqual([{ at: 1, kind: "signed-in", detail: '{"method":"email"}' }]);
    again.close();
  } finally {
    await rm(folder, { recursive: true });
  }
});
