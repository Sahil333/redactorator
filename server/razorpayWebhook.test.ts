import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { recent } from "./events";
import { paidUntil } from "./plan";
import { signatureOf } from "./standins/razorpay";
import { startTestServer, webhookSecret, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

/** Posts `body` to the webhook as Razorpay would, signed with `secret`. */
const deliver = (body: string, secret = webhookSecret) =>
  server.app.request("/api/v1/razorpay/webhook", { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": signatureOf(body, secret) }, body });

/** A paying account with a renewal Razorpay has charged that no sync has read yet: its id and subscription. */
async function renewed(email: string) {
  const { id, cookie } = await server.signedIn(email);
  const { subscription } = await server.pay(cookie);
  const until = paidUntil(server.db, id) ?? 0;
  await server.razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: true });
  return { id, subscription, renewedTo: until + 30 * day };
}

const razorpayEvents = (accountId: string) => recent(server.db, accountId, 50).filter(({ kind }) => kind === "razorpay").map(({ detail }) => detail);

test("an event with a bad signature, or none, is answered 400 bad-signature and changes nothing", async () => {
  const { id, subscription, renewedTo } = await renewed("forged@example.com");
  const { body } = await server.razorpay.event(subscription, "subscription.charged");

  const wrong = await deliver(body, "another-secret");
  expect(wrong.status).toBe(400);
  expect(await wrong.json()).toEqual({ error: "bad-signature" });
  expect((await server.app.request("/api/v1/razorpay/webhook", { method: "POST", body })).status).toBe(400);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(paidUntil(server.db, id)).toBeLessThan(renewedTo);
});

test.each(["subscription.charged", "invoice.paid", "payment.captured", "refund.processed"])("%s leads to its subscription's account, which is synced after the answer and the event's type recorded", async (type) => {
  const { id, subscription, renewedTo } = await renewed(`${type}@example.com`);
  const { body } = await server.razorpay.event(subscription, type);

  expect((await deliver(body)).status).toBe(200);

  await vi.waitFor(() => expect(paidUntil(server.db, id)).toBe(renewedTo));
  expect(razorpayEvents(id)).toEqual([JSON.stringify({ type })]);
});

test("the answer comes before the sync ends: a sync slowed by Razorpay's rate limit finishes after it", async () => {
  const { id, subscription, renewedTo } = await renewed("slow@example.com");
  const { body } = await server.razorpay.event(subscription, "subscription.charged");
  await server.razorpay.tooMany(1, "1");

  const started = Date.now();
  expect((await deliver(body)).status).toBe(200);
  expect(Date.now() - started).toBeLessThan(500);
  expect(paidUntil(server.db, id)).toBeLessThan(renewedTo);

  await vi.waitFor(() => expect(paidUntil(server.db, id)).toBe(renewedTo), { timeout: 5_000 });
});

test("a repeated event writes nothing twice", async () => {
  const { id, subscription } = await renewed("repeated@example.com");
  const { body } = await server.razorpay.event(subscription, "invoice.paid");

  await deliver(body);
  await deliver(body);

  await vi.waitFor(() => expect(razorpayEvents(id)).toHaveLength(2));
  await vi.waitFor(() => expect(recent(server.db, id, 50).filter(({ kind }) => kind === "payment")).toHaveLength(2));
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(recent(server.db, id, 50).filter(({ kind }) => kind === "payment")).toHaveLength(2);
});

test("events out of order give the same result: a late failed-payment event after the paid retry leaves the charge cleared", async () => {
  const { id, cookie } = await server.signedIn("order@example.com");
  const { subscription } = await server.pay(cookie);
  const until = paidUntil(server.db, id) ?? 0;
  await server.razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: false });
  const failed = await server.razorpay.event(subscription, "payment.failed");
  await server.razorpay.renew(subscription, { start: until, end: until + 30 * day, paid: true });
  const paid = await server.razorpay.event(subscription, "payment.captured");
  const now = server.clock.now;
  try {
    // Past paid-until, where a failed charge would show.
    server.clock.now = until + day;
    await deliver(paid.body);
    await deliver(failed.body);

    await vi.waitFor(() => expect(razorpayEvents(id)).toHaveLength(2));
    await vi.waitFor(() => expect(paidUntil(server.db, id)).toBe(until + 30 * day));
    expect(server.db.prepare<[string], { readonly failed: number | null }>("select charge_failed_at as failed from accounts where id = ?").get(id)?.failed).toBeNull();
  } finally {
    server.clock.now = now;
  }
});

test("an event about a subscription the server does not have, one with no subscription to follow, or another kind is answered 200 and does nothing", async () => {
  const body = (event: object) => JSON.stringify({ entity: "event", ...event });
  expect((await deliver(body({ event: "subscription.charged", payload: { subscription: { entity: { id: "sub_Unknown0000000" } } } }))).status).toBe(200);
  expect((await deliver(body({ event: "invoice.paid", payload: { invoice: { entity: { id: "inv_1", subscription_id: null } } } }))).status).toBe(200);
  expect((await deliver(body({ event: "order.paid", payload: {} }))).status).toBe(200);
  expect((await deliver("not json")).status).toBe(200);
});

test("an event's body longer than 256 KiB is refused as unsigned", async () => {
  const body = JSON.stringify({ event: "subscription.charged", pad: "x".repeat(257 * 1024) });

  expect((await deliver(body)).status).toBe(400);
});
