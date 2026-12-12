import { beforeEach, expect, test } from "vitest";
import { runAccount } from "./commands";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountFor } from "./identity";
import { countedIds, paidUntil, remainingOf, stateOf } from "./plan";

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

const run = (...args: string[]) => runAccount(args, db, now, terminal);

test("show prints the account's state, paid time, counted documents and its last events", async () => {
  db.prepare("insert into counted (account_id, document_id, at) values (?, 'doc-1', ?), (?, 'doc-2', ?)").run(id, now, id, now);

  expect(await run("show", "janeroe+x@gmail.com")).toBe(0);

  expect(said).toEqual([
    `Account:    ${id}`,
    "Address:    Jane.Roe@gmail.com",
    "State:      free",
    "Paid until: never paid",
    "Counted:    2 documents",
    "Last events, newest first:",
    `  2026-12-12 12:00:00 UTC  identity-linked  {"method":"email"}`,
    "  2026-12-12 12:00:00 UTC  account-made  {}",
  ]);
});

test("grant on an account with no paid time warns that it will lock, asks, and on yes writes a grant to the end of that day in UTC", async () => {
  expect(await run("grant", "jane.roe@gmail.com", "--until", "2027-01-31", "--note", "pilot")).toBe(0);

  const until = Date.UTC(2027, 0, 31, 23, 59, 59) / 1000;
  expect(said[0]).toBe(
    "Jane.Roe@gmail.com has had no paid time. Once it has, the account locks 7 days after its paid time ends: after this grant, on 2027-02-07 23:59:59 UTC, unless it pays. That includes the documents it added while free.",
  );
  expect(asked).toEqual(["Give the grant?"]);
  expect(said.at(-1)).toBe("Jane.Roe@gmail.com is paid until 2027-01-31 23:59:59 UTC.");
  expect(paidUntil(db, id)).toBe(until);
  expect(stateOf(db, id, now)).toBe("paid");
  expect(db.prepare("select source, note from entitlements").all()).toEqual([{ source: "grant", note: "pilot" }]);
  expect(recent(db, id, 1)).toEqual([{ at: now, kind: "grant", detail: `{"until":${until}}` }]);

  await run("show", "jane.roe@gmail.com");
  expect(said).toContain("Paid until: 2027-01-31 23:59:59 UTC, locks 2027-02-07 23:59:59 UTC");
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
  expect(said).toEqual(["Jane.Roe@gmail.com is paid until 2027-03-01 23:59:59 UTC."]);
  expect(paidUntil(db, id)).toBe(Date.UTC(2027, 5, 30, 23, 59, 59) / 1000);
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

  expect(said).toEqual(["No account has the address nobody@example.com.", "No account has the address nobody@example.com.", "No account has the address nobody@example.com."]);
  expect(db.prepare("select count(*) as n from entitlements").get()).toEqual({ n: 0 });
});

test.each([
  [[]],
  [["show"]],
  [["show", "a@example.com", "b@example.com"]],
  [["delete", "a@example.com"]],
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
])("%o prints the usage, exits 2 and writes nothing", async (args) => {
  expect(await run(...args)).toBe(2);

  expect(said[0]).toMatch(/^Usage:/);
  expect(paidUntil(db, id)).toBeUndefined();
});
