import { createServer, type Socket } from "node:net";
import { jwtVerify } from "jose";
import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { paidUntil } from "./plan";
import { startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

const grant = (accountId: string, until: number) =>
  server.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', ?, ?, 0)").run(accountId, `grant-${until}`, until);

/** The check-in's answer, with its record's claims once the record's signature checks. */
async function answerOf(checkIn: () => Promise<Response>, at = server.clock.now) {
  const body: unknown = await (await checkIn()).json();
  const { record, ...answer } = typeof body === "object" && body !== null ? Object.fromEntries(Object.entries(body)) : {};
  const claims = typeof record === "string" ? (await jwtVerify(record, server.recordKey.publicKey, { currentDate: new Date(at * 1000) })).payload : undefined;
  return { answer, claims };
}

test("with no session the check-in answers 401 signed-out", async () => {
  const answer = await server.app.request("/api/v1/account");

  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "signed-out" });
});

test("each state's answer holds the account's id, the state and the address, a free account's documents left, the signed record of a free or paid account, and nothing else", async () => {
  const { id, checkIn } = await server.signedIn("Sam@example.com");
  expect(id).toMatch(/^acct-[a-z2-7]{20}$/);
  const now = server.clock.now;
  try {
    expect(await answerOf(checkIn)).toEqual({ answer: { id, state: "free", email: "Sam@example.com", remaining: 10 }, claims: { sub: id, state: "free", iat: now, good_until: now + 7 * day } });

    grant(id, now + 2 * day);
    expect(await answerOf(checkIn)).toMatchObject({ answer: { id, state: "paid", email: "Sam@example.com" }, claims: { sub: id, state: "paid", paid_until: now + 2 * day, good_until: now + 9 * day } });

    server.clock.now = now + 9 * day;
    expect(await answerOf(checkIn, now + 9 * day)).toMatchObject({ answer: { id, state: "paid", email: "Sam@example.com" }, claims: { state: "paid" } });

    server.clock.now = now + 9 * day + 1;
    expect(await answerOf(checkIn)).toEqual({ answer: { id, state: "lapsed", email: "Sam@example.com" }, claims: undefined });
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

test("between paid-until and the lock date the check-in syncs with Stripe first, so a renewal whose event was missed counts; before paid-until it does not ask", async () => {
  const { id, cookie, checkIn } = await server.signedIn("missed@example.com");
  const customer = await server.pay(cookie, id);
  const until = paidUntil(server.db, id) ?? 0;
  const now = server.clock.now;
  await server.stripe.invoice(customer, true, until + 30 * day);
  try {
    server.clock.now = until - 1;
    await checkIn();
    expect(paidUntil(server.db, id)).toBe(until);

    // A month on, the first session has ended.
    server.clock.now = until + day;
    const later = await server.signedIn("missed@example.com");
    expect((await answerOf(later.checkIn, until + day)).claims).toMatchObject({ paid_until: until + 30 * day });
  } finally {
    server.clock.now = now;
  }
});

test("when Stripe does not answer within 5 seconds, the check-in in that window answers from what the server has", { timeout: 20_000 }, async () => {
  const sockets: Socket[] = [];
  const silent = createServer((socket) => void sockets.push(socket)).listen(0, "127.0.0.1");
  await new Promise((listening) => silent.once("listening", listening));
  const address = silent.address();
  const slow = await startTestServer({ stripeBase: `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}/` });
  try {
    const { id, checkIn } = await slow.signedIn("slow@example.com");
    slow.db.prepare("update accounts set stripe_customer = 'cus_slow' where id = ?").run(id);
    slow.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'stripe', 'in_slow', ?, 0)").run(id, slow.clock.now - day);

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
