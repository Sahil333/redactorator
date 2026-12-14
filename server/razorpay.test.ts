import { Hono } from "hono";
import { afterAll, beforeAll, expect, test } from "vitest";
import { checkoutReturnOf, checkoutSignatureValid, eventOf, razorpayClient, RazorpayRefused, RazorpayUnavailable, webhookSignatureValid } from "./razorpay";
import { listen } from "./standins/listen";
import { razorpayControls, startRazorpayStandIn } from "./standins/razorpay";

// Vectors made with openssl, apart from the code: `printf '%s' '<message>' | openssl dgst -sha256 -hmac '<secret>'`.
const checkoutVector = { paymentId: "pay_29QQoUBi66xm2f", subscriptionId: "sub_00000000000001", secret: "test-key-secret-vector", signature: "d1f585bca167c250b55efd08f29cf6c6bcd2618ae692b0734e5f44e7cda7c16a" };
const webhookVector = { body: '{"event":"subscription.charged"}', secret: "test-webhook-secret", signature: "3b44948f95b75594201f008e3ca494950466ed2858f88599d877653008df6be8" };

const keyId = "rzp_test_unit";
const keySecret = "unit-key-secret";
let standIn: Awaited<ReturnType<typeof startRazorpayStandIn>>;
let controls: ReturnType<typeof razorpayControls>;
const client = () => razorpayClient({ keyId, keySecret, apiBase: new URL(standIn.base) });

beforeAll(async () => {
  standIn = await startRazorpayStandIn({ keyId, keySecret, planId: "plan_unit", port: 0 });
  controls = razorpayControls(standIn.base);
});

afterAll(() => standIn.close());

test("the checkout's signature checks against a known vector, and a wrong one, one of another length or another subscription's does not", () => {
  const { paymentId, subscriptionId, secret, signature } = checkoutVector;
  expect(checkoutSignatureValid({ paymentId, subscriptionId }, signature, secret)).toBe(true);
  expect(checkoutSignatureValid({ paymentId, subscriptionId }, signature.replace(/^d/, "e"), secret)).toBe(false);
  expect(checkoutSignatureValid({ paymentId, subscriptionId }, signature.slice(1), secret)).toBe(false);
  expect(checkoutSignatureValid({ paymentId, subscriptionId: "sub_00000000000002" }, signature, secret)).toBe(false);
  expect(checkoutSignatureValid({ paymentId, subscriptionId }, signature, "another-secret")).toBe(false);
});

test("an event's signature checks over the raw body", () => {
  const { body, secret, signature } = webhookVector;
  expect(webhookSignatureValid(Buffer.from(body), signature, secret)).toBe(true);
  expect(webhookSignatureValid(Buffer.from(`${body} `), signature, secret)).toBe(false);
  expect(webhookSignatureValid(Buffer.from(body), "", secret)).toBe(false);
});

test("the checkout's post is signed only with all three fields, the path's subscription and a good signature; error fields make a failure; anything else is nothing", () => {
  const { paymentId, subscriptionId, secret, signature } = checkoutVector;
  const signed = new URLSearchParams({ razorpay_payment_id: paymentId, razorpay_subscription_id: subscriptionId, razorpay_signature: signature });
  expect(checkoutReturnOf(signed, subscriptionId, secret)).toEqual({ kind: "signed", paymentId });
  expect(checkoutReturnOf(signed, "sub_00000000000002", secret)).toEqual({ kind: "nothing" });
  expect(checkoutReturnOf(new URLSearchParams({ ...Object.fromEntries(signed), razorpay_signature: "0".repeat(64) }), subscriptionId, secret)).toEqual({ kind: "nothing" });
  expect(checkoutReturnOf(new URLSearchParams({ razorpay_payment_id: paymentId, razorpay_subscription_id: subscriptionId }), subscriptionId, secret)).toEqual({ kind: "nothing" });
  expect(checkoutReturnOf(new URLSearchParams({ "error[code]": "BAD_REQUEST_ERROR", "error[description]": "Payment failed" }), subscriptionId, secret)).toEqual({ kind: "failure" });
  expect(checkoutReturnOf(new URLSearchParams(), subscriptionId, secret)).toEqual({ kind: "nothing" });
});

test("an event names its subscription, invoice, payment or refund as section 6 lists; another type or a shape without the id names nothing", () => {
  const event = (type: string, kind: string, entity: object) => ({ entity: "event", event: type, payload: { [kind]: { entity } } });
  expect(eventOf(event("subscription.charged", "subscription", { id: "sub_1" }))).toEqual({ type: "subscription.charged", reference: { kind: "subscription", id: "sub_1" } });
  expect(eventOf(event("invoice.paid", "invoice", { id: "inv_1", subscription_id: "sub_1" }))).toEqual({ type: "invoice.paid", reference: { kind: "invoice", subscriptionId: "sub_1" } });
  expect(eventOf(event("payment.failed", "payment", { id: "pay_1", invoice_id: "inv_1" }))).toEqual({ type: "payment.failed", reference: { kind: "payment", invoiceId: "inv_1" } });
  expect(eventOf(event("refund.processed", "refund", { id: "rfnd_1", payment_id: "pay_1" }))).toEqual({ type: "refund.processed", reference: { kind: "refund", paymentId: "pay_1" } });
  expect(eventOf(event("order.paid", "order", { id: "order_1" }))).toEqual({ type: "order.paid", reference: undefined });
  expect(eventOf(event("invoice.paid", "invoice", { id: "inv_1", subscription_id: null }))).toEqual({ type: "invoice.paid", reference: undefined });
  expect(eventOf({ event: "subscription.charged", payload: [] })).toEqual({ type: "subscription.charged", reference: undefined });
  expect(eventOf([])).toBeUndefined();
});

test("a subscription is created with only the plan, the count, the quantity, its hour, no notification and the account id, and is read back", async () => {
  const expireBy = Math.floor(Date.now() / 1000) + 3600;
  const made = await client().createSubscription({ planId: "plan_unit", accountId: "acct-unit", expireBy });

  expect(made).toMatchObject({ planId: "plan_unit", status: "created", expireBy, account: "acct-unit" });
  expect(made.shortUrl).toBe(`${standIn.pages}subscriptions/${made.id}`);
  expect(await controls.created()).toContainEqual({ plan_id: "plan_unit", total_count: 1200, quantity: 1, expire_by: expireBy, customer_notify: false, notes: { account: "acct-unit" } });
  expect(await client().subscription(made.id)).toEqual(made);
  expect(await client().plan("plan_unit")).toEqual({ amount: 129_900, currency: "INR" });
});

test("a refusal is Razorpay's own words, and a wrong key is refused", async () => {
  await expect(client().subscription("sub_nothing0000000")).rejects.toEqual(new RazorpayRefused(400, "The id provided does not exist"));
  await expect(razorpayClient({ keyId, keySecret: "wrong", apiBase: new URL(standIn.base) }).plan("plan_unit")).rejects.toBeInstanceOf(RazorpayRefused);
});

test("a 429 is sent again after the seconds Retry-After gives, at most twice more; a third 429 is no answer", async () => {
  await controls.tooMany(2, "1");
  const started = Date.now();
  expect(await client().plan("plan_unit")).toEqual({ amount: 129_900, currency: "INR" });
  expect(Date.now() - started).toBeGreaterThanOrEqual(2_000);

  await controls.tooMany(3, "0");
  await expect(client().plan("plan_unit")).rejects.toBeInstanceOf(RazorpayUnavailable);
});

test("a 429 with no Retry-After waits 2 seconds", async () => {
  await controls.tooMany(1);
  const started = Date.now();
  await client().plan("plan_unit");
  expect(Date.now() - started).toBeGreaterThanOrEqual(2_000);
});

test("a call Razorpay does not answer within 10 seconds is no answer", { timeout: 20_000 }, async () => {
  await controls.silent(1);
  const started = Date.now();
  await expect(client().plan("plan_unit")).rejects.toBeInstanceOf(RazorpayUnavailable);
  expect(Date.now() - started).toBeGreaterThanOrEqual(9_900);
  expect(Date.now() - started).toBeLessThan(11_000);
});

test("nothing listening is no answer", async () => {
  // Nothing listens on the discard port.
  await expect(razorpayClient({ keyId, keySecret, apiBase: new URL("http://127.0.0.1:9/") }).plan("plan_unit")).rejects.toBeInstanceOf(RazorpayUnavailable);
});

test.each([
  ["a 500", () => new Response("{}", { status: 500 })],
  ["a body that is not JSON", () => new Response("<html>", { status: 200 })],
  ["a status the server does not know", () => Response.json({ id: "sub_1", plan_id: "plan_1", status: "dormant", short_url: "https://x" })],
  ["a missing field", () => Response.json({ id: "sub_1", status: "active", short_url: "https://x" })],
  ["a field of the wrong type", () => Response.json({ id: "sub_1", plan_id: "plan_1", status: "active", expire_by: "soon", short_url: "https://x" })],
])("%s is no answer the server can use", async (_name, answer) => {
  const odd = new Hono().all("*", answer);
  const listening = await listen(odd, 0);
  try {
    await expect(razorpayClient({ keyId, keySecret, apiBase: new URL(listening.origin) }).subscription("sub_1")).rejects.toBeInstanceOf(RazorpayUnavailable);
  } finally {
    await listening.close();
  }
});

test("a list of more than 100 invoices is read a page at a time", async () => {
  const pages: string[] = [];
  const many = new Hono().get("/v1/invoices", (c) => {
    pages.push(c.req.query("skip") ?? "");
    const skip = Number(c.req.query("skip"));
    const items = Array.from({ length: skip === 0 ? 100 : 3 }, (_unused, n) => ({ id: `inv_${skip + n}`, status: "paid", amount_paid: 1, currency: "INR", created_at: 1 }));
    return c.json({ entity: "collection", count: items.length, items });
  });
  const listening = await listen(many, 0);
  try {
    expect(await razorpayClient({ keyId, keySecret, apiBase: new URL(listening.origin) }).invoicesOf("sub_1")).toHaveLength(103);
    expect(pages).toEqual(["0", "100"]);
  } finally {
    await listening.close();
  }
});
