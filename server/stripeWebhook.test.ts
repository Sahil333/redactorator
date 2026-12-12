import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { paidUntil } from "./plan";
import { signedEvent } from "./standins/stripe";
import { startTestServer, webhookSecret, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

/** Posts a signed event about `customer` to the webhook, as Stripe would; `secret` signs it. */
async function deliver(customer: string, type: string, secret = webhookSecret) {
  const { body, signature } = await signedEvent(secret, customer, type);
  return server.app.request("/api/v1/stripe/webhook", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": signature }, body });
}

test("an event with a bad signature, or none, is answered 400 and changes nothing", async () => {
  const { id, cookie } = await server.signedIn("forged@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, true, server.clock.now + 90 * day);

  expect((await deliver(customer, "invoice.paid", "whsec_other")).status).toBe(400);
  expect((await server.app.request("/api/v1/stripe/webhook", { method: "POST", body: "{}" })).status).toBe(400);
  expect(paidUntil(server.db, id)).toBeLessThan(server.clock.now + 90 * day);
});

test("an event is a reason to sync its customer, not the data: it writes what Stripe holds, and a repeated event changes nothing", async () => {
  const { id, cookie } = await server.signedIn("renewed@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, true, server.clock.now + 60 * day);

  expect((await deliver(customer, "invoice.paid")).status).toBe(200);
  expect((await deliver(customer, "invoice.paid")).status).toBe(200);

  expect(paidUntil(server.db, id)).toBe(server.clock.now + 60 * day);
  expect(recent(server.db, id, 20).filter(({ kind }) => kind === "payment")).toHaveLength(2);
  expect(recent(server.db, id, 20).filter(({ kind }) => kind === "stripe").map(({ detail }) => detail)).toEqual(['{"type":"invoice.paid"}', '{"type":"invoice.paid"}']);
});

test("events out of order give the same result: a late failed-payment event after the paid retry leaves the charge cleared", async () => {
  const { id, cookie } = await server.signedIn("order@example.com");
  const customer = await server.pay(cookie, id);
  const until = paidUntil(server.db, id) ?? 0;
  await server.stripe.invoice(customer, false, until + 30 * day);
  await server.stripe.invoice(customer, true, until + 30 * day);

  await deliver(customer, "invoice.paid");
  await deliver(customer, "invoice.payment_failed");

  expect(paidUntil(server.db, id)).toBe(until + 30 * day);
  expect(server.db.prepare<[string], { readonly failed: number | null }>("select charge_failed_at as failed from accounts where id = ?").get(id)?.failed).toBeNull();
});

test("an event about a customer the server does not know, as after an account was deleted, is answered 200 and does nothing", async () => {
  expect((await deliver("cus_deleted", "customer.subscription.deleted")).status).toBe(200);
});

test("an event about a customer Stripe no longer has, as one deleted in its dashboard, is answered 200 so Stripe stops sending it", async () => {
  const { id } = await server.signedIn("gone@example.com");
  server.db.prepare("update accounts set stripe_customer = 'cus_gone' where id = ?").run(id);

  expect((await deliver("cus_gone", "customer.deleted")).status).toBe(200);
});

test("when Stripe cannot be reached to sync, the webhook answers 500 so Stripe sends the event again", async () => {
  const unreachable = await startTestServer({ stripeBase: "http://127.0.0.1:9/" });
  try {
    const { id } = await unreachable.signedIn("later@example.com");
    unreachable.db.prepare("update accounts set stripe_customer = 'cus_later' where id = ?").run(id);
    const { body, signature } = await signedEvent(webhookSecret, "cus_later", "invoice.paid");
    const answer = await unreachable.app.request("/api/v1/stripe/webhook", { method: "POST", headers: { "Stripe-Signature": signature }, body });
    expect(answer.status).toBe(500);
  } finally {
    await unreachable.close();
  }
});
