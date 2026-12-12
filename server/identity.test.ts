import { beforeEach, expect, test } from "vitest";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountByEmail, accountFor, emailKey } from "./identity";

let db: Db;
beforeEach(() => {
  db = openDatabase(":memory:");
});

const at = 1_800_000_000;

test.each([
  ["Jane.Roe@Example.com", "jane.roe@example.com"],
  ["jane.roe+work@example.com", "jane.roe+work@example.com"],
  ["Jane.Roe@gmail.com", "janeroe@gmail.com"],
  ["j.a.n.e.roe+work+more@gmail.com", "janeroe@gmail.com"],
  ["janeroe@googlemail.com", "janeroe@gmail.com"],
  ["jane.roe@GMAIL.COM", "janeroe@gmail.com"],
  ["jane.roe@gmail.com.example", "jane.roe@gmail.com.example"],
])("the compared form of %s is %s", (address, key) => {
  expect(emailKey(address)).toBe(key);
});

test("a first sign-in with a proven address makes an account with an id of acct- and 20 lowercase base32 characters", () => {
  const account = accountFor(db, { subject: "google-oauth2|1", email: "Jane.Roe@gmail.com", proven: true, method: "google" }, at);

  expect(account).toEqual({ id: expect.stringMatching(/^acct-[a-z2-7]{20}$/), email: "Jane.Roe@gmail.com" });
  if (account === "unproven") return;
  expect(recent(db, account.id, 10).map(({ kind, detail }) => [kind, detail])).toEqual([
    ["identity-linked", '{"method":"google"}'],
    ["account-made", "{}"],
  ]);
});

test("a second way of signing in at the same address, in another spelling, joins the account", () => {
  const google = accountFor(db, { subject: "google-oauth2|1", email: "jane.roe@gmail.com", proven: true, method: "google" }, at);
  const code = accountFor(db, { subject: "email|2", email: "janeroe+work@gmail.com", proven: true, method: "email" }, at);

  expect(code).toEqual(google);
  expect(db.prepare("select count(*) as n from accounts").get()).toEqual({ n: 1 });
});

test("an unknown subject whose address is not proven, or that has no address, is refused and leaves nothing", () => {
  expect(accountFor(db, { subject: "google-oauth2|1", email: "jane.roe@gmail.com", proven: false, method: "google" }, at)).toBe("unproven");
  expect(accountFor(db, { subject: "auth0|2", email: undefined, proven: true, method: "other" }, at)).toBe("unproven");

  expect(db.prepare("select (select count(*) from accounts) + (select count(*) from identities) as n").get()).toEqual({ n: 0 });
});

test("an unproven address does not join another account that has it", () => {
  const jane = accountFor(db, { subject: "email|1", email: "jane@example.com", proven: true, method: "email" }, at);

  expect(accountFor(db, { subject: "auth0|2", email: "jane@example.com", proven: false, method: "other" }, at)).toBe("unproven");
  expect(accountByEmail(db, "JANE@example.com")).toEqual(jane);
});

test("a known subject is accepted with an unproven address, and keeps its account when the address changes", () => {
  const first = accountFor(db, { subject: "google-oauth2|1", email: "jane@example.com", proven: true, method: "google" }, at);

  expect(accountFor(db, { subject: "google-oauth2|1", email: "jane@example.com", proven: false, method: "google" }, at)).toEqual(first);
  expect(accountFor(db, { subject: "google-oauth2|1", email: "jane.new@example.com", proven: true, method: "google" }, at)).toEqual(first);
  expect(accountByEmail(db, "jane.new@example.com")).toBeUndefined();
});
