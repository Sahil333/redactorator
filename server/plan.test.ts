import { beforeEach, expect, test } from "vitest";
import { openDatabase, type Db } from "./db";
import { accountFor } from "./identity";
import { lockDate, paidUntil, stateOf } from "./plan";

const day = 24 * 60 * 60;
const at = 1_800_000_000;
let db: Db;
let id: string;

beforeEach(() => {
  db = openDatabase(":memory:");
  const account = accountFor(db, { subject: "email|1", email: "jane@example.com", proven: true, method: "email" }, at);
  if (account === "unproven") throw new Error("not made");
  id = account.id;
});

const entitle = (until: number, reference: string) =>
  db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', ?, ?, ?)").run(id, reference, until, at);

test("an account with no entitlements is free and has no paid time", () => {
  expect(stateOf(db, id, at)).toBe("free");
  expect(paidUntil(db, id)).toBeUndefined();
});

test("paid-until is the latest end of the account's entitlements, and the lock date 7 days after it", () => {
  entitle(at + 10 * day, "a");
  entitle(at + 30 * day, "b");
  entitle(at + 20 * day, "c");

  expect(paidUntil(db, id)).toBe(at + 30 * day);
  expect(lockDate(at)).toBe(at + 7 * day);
});

test("an account is paid up to and at its lock date, and lapsed after it; it never becomes free again", () => {
  entitle(at, "a");

  expect(stateOf(db, id, at - day)).toBe("paid");
  expect(stateOf(db, id, at + 3 * day)).toBe("paid");
  expect(stateOf(db, id, at + 7 * day)).toBe("paid");
  expect(stateOf(db, id, at + 7 * day + 1)).toBe("lapsed");
  expect(stateOf(db, id, at + 400 * day)).toBe("lapsed");
});

test("a grant and a subscription that overlap need no special case: paid-until is the later of the two", () => {
  db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'razorpay', 'inv_1', ?, ?)").run(id, at + 30 * day, at);
  entitle(at + 10 * day, "grant-1");
  expect(paidUntil(db, id)).toBe(at + 30 * day);

  entitle(at + 60 * day, "grant-2");
  expect(paidUntil(db, id)).toBe(at + 60 * day);
  expect(stateOf(db, id, at + 40 * day)).toBe("paid");
});
