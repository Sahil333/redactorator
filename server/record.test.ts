import { decodeProtectedHeader, jwtVerify } from "jose";
import { beforeEach, expect, test } from "vitest";
import { openDatabase, type Db } from "./db";
import { recent } from "./events";
import { accountFor } from "./identity";
import { issueRecord } from "./record";
import { recordKeyPair } from "./testing";

const day = 24 * 60 * 60;
const at = 1_800_000_000;
const key = recordKeyPair();
let db: Db;
let id: string;

beforeEach(() => {
  db = openDatabase(":memory:");
  const account = accountFor(db, { subject: "email|1", email: "jane@example.com", proven: true, method: "email" }, at);
  if (account === "unproven") throw new Error("not made");
  id = account.id;
});

const entitle = (source: "grant" | "razorpay", until: number, reference: string) =>
  db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, ?, ?, ?, ?)").run(id, source, reference, until, at);

/** The record's claims, once its signature checks against the public key. */
const claimsOf = async (record: string) => (await jwtVerify(record, key.publicKey, { algorithms: ["ES256"], currentDate: new Date(at * 1000) })).payload;

test("a free record holds the account, its state, when it was issued and that it is good for 7 days, signed with the key's id and no expiry", async () => {
  const record = await issueRecord(db, key, id, "free", at);

  expect(decodeProtectedHeader(record)).toEqual({ alg: "ES256", kid: "unit-test" });
  expect(await claimsOf(record)).toEqual({ sub: id, state: "free", iat: at, good_until: at + 7 * day });
  expect(recent(db, id, 1)[0]).toMatchObject({ kind: "record", detail: JSON.stringify({ state: "free", good_until: at + 7 * day }) });
});

test("a paid record holds paid-until, a failed charge and whether the plan will renew, and is good until the lock date when that comes first", async () => {
  entitle("razorpay", at + 10 * day, "inv_1");

  expect(await claimsOf(await issueRecord(db, key, id, "paid", at))).toEqual({
    sub: id,
    state: "paid",
    iat: at,
    good_until: at + 17 * day,
    paid_until: at + 10 * day,
    charge_failed: false,
    will_not_renew: false,
  });

  db.prepare("update accounts set charge_failed_at = ?, will_not_renew = 1 where id = ?").run(at, id);
  expect(await claimsOf(await issueRecord(db, key, id, "paid", at))).toMatchObject({ charge_failed: true, will_not_renew: true });
});

test("a one-year grant's record is good for 38 days, and a grant that ends last never renews", async () => {
  entitle("razorpay", at + 20 * day, "inv_1");
  entitle("grant", at + 365 * day, "grant-1");

  expect(await claimsOf(await issueRecord(db, key, id, "paid", at))).toMatchObject({ good_until: at + 38 * day, paid_until: at + 365 * day, will_not_renew: true });
});

test("the record's signature checks against the public key only", async () => {
  const record = await issueRecord(db, key, id, "free", at);

  await expect(jwtVerify(record, recordKeyPair().publicKey)).rejects.toThrow();
  const [header, , signature] = record.split(".");
  const forged = `${header}.${Buffer.from(JSON.stringify({ sub: id, state: "paid", iat: at, good_until: at + 38 * day })).toString("base64url")}.${signature}`;
  await expect(jwtVerify(forged, key.publicKey)).rejects.toThrow();
});
