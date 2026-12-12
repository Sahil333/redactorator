import { expect, test } from "vitest";
import { openDatabase } from "./db";
import { recent, record } from "./events";

test("an account's latest events come first, as many as asked for, and only its own", () => {
  const db = openDatabase(":memory:");
  record(db, "acct-a", 1, "account-made");
  record(db, "acct-a", 2, "grant", { until: 100 });
  record(db, "acct-b", 3, "signed-in", { method: "google" });
  record(db, "acct-a", 4, "state", { to: "paid" });

  expect(recent(db, "acct-a", 2)).toEqual([
    { at: 4, kind: "state", detail: '{"to":"paid"}' },
    { at: 2, kind: "grant", detail: '{"until":100}' },
  ]);
});
