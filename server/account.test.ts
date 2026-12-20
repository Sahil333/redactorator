import { createServer, type Socket } from "node:net";
import { jwtVerify } from "jose";
import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { inAccountQueue, sweepAccounts } from "./paidTime";
import { paidUntil } from "./plan";
import { razorpayClient } from "./razorpay";
import { publicUrl, razorpaySettings, startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

const grant = (accountId: string, until: number) =>
  server.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', ?, ?, 0)").run(accountId, `grant-${until}`, until);

/** The check-in's answer, with its record's claims once the record's signature checks with the key of `on`, the shared server unless a test names its own. */
async function answerOf(checkIn: () => Promise<Response>, at = server.clock.now, on = server) {
  const body: unknown = await (await checkIn()).json();
  const { record, ...answer } = typeof body === "object" && body !== null ? Object.fromEntries(Object.entries(body)) : {};
  const claims = typeof record === "string" ? (await jwtVerify(record, on.recordKey.publicKey, { currentDate: new Date(at * 1000) })).payload : undefined;
  return { answer, claims };
}

test("with no session the check-in answers 401 signed-out", async () => {
  const answer = await server.app.request("/api/v1/account");

  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "signed-out" });
});

test("each state's answer holds the account's id, the state, the address and the tour, a free account's documents left, the signed record of a free or paid account, and nothing else", async () => {
  const { id, checkIn } = await server.signedIn("Sam@example.com");
  expect(id).toMatch(/^acct-[a-z2-7]{20}$/);
  const now = server.clock.now;
  try {
    expect(await answerOf(checkIn)).toEqual({ answer: { id, state: "free", email: "Sam@example.com", tour: "new", remaining: 10 }, claims: { sub: id, state: "free", iat: now, good_until: now + 7 * day } });

    grant(id, now + 2 * day);
    expect(await answerOf(checkIn)).toMatchObject({ answer: { id, state: "paid", email: "Sam@example.com" }, claims: { sub: id, state: "paid", paid_until: now + 2 * day, good_until: now + 9 * day } });

    server.clock.now = now + 9 * day;
    expect(await answerOf(checkIn, now + 9 * day)).toMatchObject({ answer: { id, state: "paid", email: "Sam@example.com" }, claims: { state: "paid" } });

    server.clock.now = now + 9 * day + 1;
    expect(await answerOf(checkIn)).toEqual({ answer: { id, state: "lapsed", email: "Sam@example.com", tour: "new" }, claims: undefined });
  } finally {
    server.clock.now = now;
  }
});

test("a free account's documents left are 10 less those it has counted, and never below 0", async () => {
  const { id, checkIn } = await server.signedIn("lee@example.com");
  const count = (n: number) => {
    for (let i = 0; i < n; i++) server.db.prepare("insert into counted (account_id, document_id, at) values (?, ?, 0)").run(id, crypto.randomUUID());
  };

  count(3);
  expect((await answerOf(checkIn)).answer).toMatchObject({ state: "free", remaining: 7 });

  count(8);
  expect((await answerOf(checkIn)).answer).toMatchObject({ state: "free", remaining: 0 });
});

test("a change of state is logged once, at the check-in that sees it", async () => {
  const { id, checkIn } = await server.signedIn("ria@example.com");

  await checkIn();
  grant(id, server.clock.now + day);
  await checkIn();
  await checkIn();

  expect(recent(server.db, id, 10).filter(({ kind }) => kind === "state")).toEqual([{ at: server.clock.now, kind: "state", detail: '{"to":"paid"}' }]);
});

test("between paid-until and the lock date, with a live subscription, the check-in syncs first, so a renewal whose event was missed counts; before paid-until it does not ask", async () => {
  const { id, cookie, checkIn } = await server.signedIn("missed@example.com");
  const { subscription } = await server.pay(cookie);
  const until = paidUntil(server.db, id) ?? 0;
  const now = server.clock.now;
  await server.razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: true });
  try {
    // Past the checkout's 75 minutes, and before paid-until: no call.
    server.clock.now = now + 2 * 60 * 60;
    const before = (await server.razorpay.calls()).length;
    await checkIn();
    expect((await server.razorpay.calls()).length).toBe(before);
    expect(paidUntil(server.db, id)).toBe(until);

    // A month on, the first session has ended.
    server.clock.now = until + day;
    const later = await server.signedIn("missed@example.com");
    expect((await answerOf(later.checkIn, until + day)).claims).toMatchObject({ paid_until: until + 30 * day });
  } finally {
    server.clock.now = now;
  }
});

test("while a checkout is in progress the check-in syncs first, so a payment whose return never came counts", async () => {
  const { cookie, checkIn } = await server.signedIn("closed-tab@example.com");
  const { subscription } = await server.checkout(cookie);
  // Paid on Razorpay's page, and the tab closed before Razorpay sent it back.
  await server.razorpay.pay(subscription);

  expect((await answerOf(checkIn)).answer).toMatchObject({ state: "paid" });
});

test("a subscription with no paid invoice is synced at every check-in, however old, until a sync finds it ended; a grant's window with no live subscription makes no call", async () => {
  const { id, cookie, checkIn } = await server.signedIn("old-checkout@example.com");
  const { subscription } = await server.checkout(cookie);
  const now = server.clock.now;
  const readsSince = async (from: number) => (await server.razorpay.calls()).slice(from).filter((call) => call === `GET /v1/subscriptions/${subscription}`).length;
  try {
    grant(id, now);
    server.clock.now = now + 3 * 60 * 60;
    await server.razorpay.setStatus(subscription, "expired");
    let before = (await server.razorpay.calls()).length;
    await checkIn();
    expect(await readsSince(before)).toBe(1);

    before = (await server.razorpay.calls()).length;
    await checkIn();
    expect((await server.razorpay.calls()).length).toBe(before);
  } finally {
    server.clock.now = now;
  }
});

test("a payment whose return never came and whose event was missed is found by the sweep hours later, and the app is paid at its next check-in without a call", async () => {
  const { cookie, checkIn } = await server.signedIn("closed-tab-late@example.com");
  const { subscription } = await server.checkout(cookie);
  await server.razorpay.pay(subscription);
  const now = server.clock.now;
  try {
    server.clock.now = now + 2 * 60 * 60;
    await sweepAccounts(server.db, razorpayClient(razorpaySettings(server.razorpayBase)), server.clock.now, () => {});

    const before = (await server.razorpay.calls()).length;
    expect((await answerOf(checkIn)).answer).toMatchObject({ state: "paid" });
    expect((await server.razorpay.calls()).length).toBe(before);
  } finally {
    server.clock.now = now;
  }
});

test("when Razorpay does not answer within 5 seconds, the check-in that syncs answers from what the server has", { timeout: 20_000 }, async () => {
  const sockets: Socket[] = [];
  const silent = createServer((socket) => void sockets.push(socket)).listen(0, "127.0.0.1");
  await new Promise((listening) => silent.once("listening", listening));
  const address = silent.address();
  const slow = await startTestServer({ razorpayBase: `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/` });
  try {
    const { id, checkIn } = await slow.signedIn("slow@example.com");
    slow.db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Slow000000000', ?, 'plan_unit', 'active', 0)").run(id);
    slow.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at, subscription) values (?, 'razorpay', 'inv_Slow000000000', ?, 0, 'sub_Slow000000000')").run(id, slow.clock.now - day);

    const started = Date.now();
    const answer = await (await checkIn()).json();

    expect(answer).toMatchObject({ state: "paid" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(4_900);
    expect(Date.now() - started).toBeLessThan(8_000);
  } finally {
    for (const socket of sockets) socket.destroy();
    silent.close();
    await slow.close();
  }
});

test("G7: a lapsed account's check-in answers lapsed without waiting for Razorpay, and the sync after it cancels the live subscription and its unpaid invoices", { timeout: 30_000 }, async () => {
  const { id, cookie } = await server.signedIn("lapsing@example.com");
  const { subscription } = await server.pay(cookie);
  const until = paidUntil(server.db, id) ?? 0;
  await server.razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: false });
  const now = server.clock.now;
  try {
    server.clock.now = until + 7 * day + 1;
    // The first session has ended by now.
    const { checkIn } = await server.signedIn("lapsing@example.com");
    // Razorpay does not answer the first call of the sync that follows.
    await server.razorpay.silent(1);
    const started = Date.now();
    expect((await answerOf(checkIn)).answer).toEqual({ id, state: "lapsed", email: "lapsing@example.com", tour: "new" });
    expect(Date.now() - started).toBeLessThan(2_000);
    await inAccountQueue(id, async () => undefined);
    expect(await server.razorpay.subscription(subscription)).toMatchObject({ status: "active" });
    expect(server.logged.filter((line) => line.includes(" check-in: "))).toEqual([expect.stringMatching(new RegExp(`^\\S+ check-in: ${id} not synced: No answer from Razorpay to GET /v1/subscriptions/${subscription}$`))]);

    // The next check-in tries again, and this time Razorpay answers.
    expect((await answerOf(checkIn)).answer).toMatchObject({ state: "lapsed" });
    await inAccountQueue(id, async () => undefined);
    expect(await server.razorpay.subscription(subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
    expect(recent(server.db, id, 20).filter(({ kind }) => kind === "cancelled")).toEqual([{ at: until + 7 * day + 1, kind: "cancelled", detail: '{"why":"lapsed"}' }]);

    // With nothing live left, a check-in makes no call.
    const before = (await server.razorpay.calls()).length;
    await checkIn();
    expect((await server.razorpay.calls()).length).toBe(before);
  } finally {
    server.clock.now = now;
  }
});

test("while a lapsed account pays again, its check-in reads Razorpay once, before answering, and leaves the new subscription alone", async () => {
  const { id } = await server.signedIn("paying-again@example.com");
  grant(id, server.clock.now - 8 * day);
  const { cookie, checkIn } = await server.signedIn("paying-again@example.com");
  const { subscription } = await server.checkout(cookie);
  // Razorpay reads it live before its first invoice reads paid.
  await server.razorpay.setStatus(subscription, "authenticated");
  const before = (await server.razorpay.calls()).length;

  expect((await answerOf(checkIn)).answer).toMatchObject({ state: "lapsed" });
  await inAccountQueue(id, async () => undefined);

  expect((await server.razorpay.calls()).slice(before).filter((call) => call === `GET /v1/subscriptions/${subscription}`)).toHaveLength(1);
  expect(await server.razorpay.subscription(subscription)).toMatchObject({ status: "authenticated" });
});

test("a check-in whose sync fails, as for an unfinished subscription Razorpay does not recognise, answers from what it has and writes one line to the server's log", async () => {
  const { id, checkIn } = await server.signedIn("unknown-subscription@example.com");
  server.db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Unknown0000001', ?, 'plan_unit', 'created', ?)").run(id, server.clock.now);

  expect((await answerOf(checkIn)).answer).toMatchObject({ state: "free" });

  expect(server.logged.filter((line) => line.includes(` check-in: ${id} `))).toEqual([expect.stringMatching(/ not synced: Razorpay refused \(400\): The id provided does not exist$/)]);
});

test("with payment off a new account's check-in answers it paid with a record good for 38 days, logs no change of state, and makes no call to Razorpay", async () => {
  const off = await startTestServer({ paymentOff: true });
  try {
    const { id, checkIn } = await off.signedIn("open@example.com");
    // A checkout left unfinished, which a check-in with payment on would sync with Razorpay first.
    off.db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Open000000000', ?, 'plan_unit', 'created', ?)").run(id, off.clock.now);
    const now = off.clock.now;
    const before = (await off.razorpay.calls()).length;

    expect(await answerOf(checkIn, now, off)).toEqual({
      answer: { id, state: "paid", email: "open@example.com", tour: "new" },
      claims: { sub: id, iat: now, state: "paid", good_until: now + 38 * day, paid_until: now + 38 * day, charge_failed: false, will_not_renew: false },
    });
    expect(recent(off.db, id, 20).filter(({ kind }) => kind === "state")).toEqual([]);
    expect((await off.razorpay.calls()).length).toBe(before);
  } finally {
    await off.close();
  }
});

test("the tour's call records the account's answer to the offer, and a hidden tour button stays hidden", async () => {
  const { cookie, checkIn } = await server.signedIn("tour@example.com");
  const tourOf = async () => (await answerOf(checkIn)).answer.tour;
  expect(await tourOf()).toBe("new");

  expect((await server.post("/api/v1/account/tour", { tour: "answered" }, cookie)).status).toBe(204);
  expect(await tourOf()).toBe("answered");

  expect((await server.post("/api/v1/account/tour", { tour: "hidden" }, cookie)).status).toBe(204);
  expect(await tourOf()).toBe("hidden");

  expect((await server.post("/api/v1/account/tour", { tour: "answered" }, cookie)).status).toBe(204);
  expect(await tourOf()).toBe("hidden");
});

test("the tour's call refuses another origin, no session and any body but one tour state, and changes nothing", async () => {
  const { cookie, checkIn } = await server.signedIn("tour-refused@example.com");
  const send = (body: string, headers: Record<string, string>) =>
    server.app.request("/api/v1/account/tour", { method: "POST", body, headers: { "Content-Type": "application/json", ...headers } });

  expect((await send('{"tour":"answered"}', { Cookie: cookie, Origin: "http://elsewhere.test" })).status).toBe(403);
  expect((await send('{"tour":"answered"}', { Origin: publicUrl })).status).toBe(401);
  for (const body of ['{"tour":"new"}', '{"tour":"answered","more":1}', '["answered"]', "not json", "{}"])
    expect((await send(body, { Cookie: cookie, Origin: publicUrl })).status).toBe(400);

  expect((await answerOf(checkIn)).answer.tour).toBe("new");
});
