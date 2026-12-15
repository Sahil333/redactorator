import { decodeJwt } from "jose";
import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { storedSubscriptions } from "./paidTime";
import { day, paidUntil, stateOf } from "./plan";
import { signatureOf } from "./standins/razorpay";
import { publicUrl, razorpayKey, startTestServer, type TestServer } from "./testing";

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

const entitlementsOf = (accountId: string) =>
  server.db.prepare<[string], { readonly reference: string; readonly paid_until: number }>("select reference, paid_until from entitlements where account_id = ?").all(accountId);
/** How many API calls the stand-in has had so far. */
const callCount = async () => (await server.razorpay.calls()).length;

/** The hand-off page exactly as the design gives it, with the stand-in's values. */
const handOffPage = (subscription: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LocalGuard AI: payment</title>
<script src="/api/v1/billing/pay.js" defer></script>
</head>
<body>
<p id="going">Taking you to Razorpay to pay…</p>
<p id="back" hidden>The payment was not finished. <a href="/">Back to LocalGuard AI</a></p>
<form id="pay" method="post" action="${server.razorpayPages}v1/checkout/embedded">
<input type="hidden" name="key_id" value="rzp_test_unit">
<input type="hidden" name="subscription_id" value="${subscription}">
<input type="hidden" name="amount" value="129900">
<input type="hidden" name="currency" value="INR">
<input type="hidden" name="recurring" value="1">
<input type="hidden" name="name" value="LocalGuard AI">
<input type="hidden" name="description" value="Monthly plan">
<input type="hidden" name="callback_url" value="${publicUrl}/api/v1/billing/return/${subscription}">
<input type="hidden" name="cancel_url" value="${publicUrl}/api/v1/billing/cancelled/${subscription}">
<button>Continue to Razorpay</button>
</form>
</body>
</html>
`;

test("checkout stores a new subscription before it answers the hand-off page, and sends Razorpay only the plan, numbers, false and the account id", async () => {
  const { id, cookie } = await server.signedIn("first@example.com");

  const { page, subscription } = await server.checkout(cookie);

  expect(await page.text()).toBe(handOffPage(subscription));
  expect(page.headers.get("Content-Type")).toBe("text/html; charset=UTF-8");
  expect(page.headers.get("Cache-Control")).toBe("no-store");
  expect(storedSubscriptions(server.db, id)).toEqual([{ id: subscription, status: "created", expireBy: server.clock.now + 3600, createdAt: server.clock.now }]);
  expect(await server.razorpay.created()).toContainEqual({ plan_id: "plan_unit", total_count: 1200, quantity: 1, expire_by: server.clock.now + 3600, customer_notify: false, notes: { account: id } });
  expect(JSON.stringify(await server.razorpay.created())).not.toContain("first@example.com");
});

test("the hand-off page alone may post a form, to Razorpay's checkout only; it loads its script from our origin", async () => {
  const { cookie } = await server.signedIn("policy@example.com");

  const { page } = await server.checkout(cookie);

  expect(page.headers.get("Content-Security-Policy")).toBe(
    `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; style-src 'self'; base-uri 'none'; form-action ${new URL(server.razorpayPages).origin}; frame-ancestors 'none'`,
  );
  expect(page.headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
  const script = await server.app.request("/api/v1/billing/pay.js");
  expect(script.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
  expect(await script.text()).toBe(`const [entry] = performance.getEntriesByType("navigation");
if (entry?.type === "back_forward") {
  document.getElementById("going").hidden = true;
  document.getElementById("back").hidden = false;
} else {
  document.getElementById("pay").submit();
}
`);
  expect(script.headers.get("Content-Security-Policy")).toContain("form-action 'none'");
});

test("a second checkout reuses the unfinished subscription while more than 10 minutes of its hour remain, and makes another after", async () => {
  const { id, cookie } = await server.signedIn("again@example.com");
  const { subscription } = await server.checkout(cookie);
  const start = server.clock.now;
  try {
    expect((await server.checkout(cookie)).subscription).toBe(subscription);
    server.clock.now = start + 49 * 60;
    expect((await server.checkout(cookie)).subscription).toBe(subscription);
    server.clock.now = start + 50 * 60;
    const next = (await server.checkout(cookie)).subscription;
    expect(next).not.toBe(subscription);
    expect(storedSubscriptions(server.db, id).map(({ id: each }) => each)).toEqual([next, subscription]);
  } finally {
    server.clock.now = start;
  }
});

test("two checkouts at the same moment get the same subscription", async () => {
  const { id, cookie } = await server.signedIn("two-tabs@example.com");

  const [first, second] = await Promise.all([server.checkout(cookie), server.checkout(cookie)]);

  expect(first.subscription).toBe(second.subscription);
  expect(storedSubscriptions(server.db, id)).toHaveLength(1);
});

test("of two checkouts at the same moment, the one Razorpay did not answer does not hold up the other, which answers the hand-off page", async () => {
  const { cookie } = await server.signedIn("queued@example.com");
  await server.razorpay.tooMany(3, "0");

  const checkout = () => server.app.request("/api/v1/billing/checkout", { headers: { Cookie: cookie } });
  const answers = await Promise.all([checkout(), checkout()]);

  expect(answers.map(({ status, headers }) => (status === 200 ? "hand-off page" : headers.get("Location"))).toSorted()).toEqual(["/?refused=payment-unavailable", "hand-off page"]);
});

test("journey 1: paying comes back as paid at once, by a 303 with no cookie needed, and the app checks in as paid with no event", async () => {
  const { id, cookie, checkIn } = await server.signedIn("payer@example.com");

  const { subscription, to } = await server.pay(cookie);

  expect(to).toBe("/?payment=paid");
  expect(await (await checkIn()).json()).toMatchObject({ state: "paid" });
  const [entitlement] = entitlementsOf(id);
  expect(entitlement?.reference).toMatch(/^inv_/);
  expect(entitlement?.paid_until).toBeGreaterThan(server.clock.now + 27 * day);
  expect(storedSubscriptions(server.db, id)[0]).toMatchObject({ id: subscription, status: "active" });
  expect(recent(server.db, id, 20).some(({ kind }) => kind === "razorpay")).toBe(false);
});

test("a paid account with a live subscription is sent back to the app, not to a second payment", async () => {
  const { id, cookie } = await server.signedIn("subscribed@example.com");
  await server.pay(cookie);

  expect(await server.navigate("/api/v1/billing/checkout", cookie)).toBe("/");
  expect(storedSubscriptions(server.db, id)).toHaveLength(1);
});

test("an account whose subscription Razorpay still reads `created` with its invoice paid, as for a few seconds after paying, is not sent to pay again", async () => {
  const { id, cookie } = await server.signedIn("just-paid@example.com");
  const { subscription } = await server.pay(cookie);
  await server.razorpay.setStatus(subscription, "created");

  expect(await server.navigate("/api/v1/billing/checkout", cookie)).toBe("/");
  expect(await server.navigate("/api/v1/billing/portal", cookie)).toBe(`${server.razorpayPages}subscriptions/${subscription}`);
  expect(storedSubscriptions(server.db, id)).toHaveLength(1);
});

test("a live subscription none of whose invoices is paid yet sends the account back as still confirming", async () => {
  const { cookie } = await server.signedIn("confirming@example.com");
  const { subscription } = await server.checkout(cookie);
  await server.razorpay.setStatus(subscription, "authenticated");

  expect(await server.navigate("/api/v1/billing/checkout", cookie)).toBe("/?payment=confirming");
});

test("journey 7: a lapsed account's live subscription is cancelled at once, with its unpaid invoices, before a new one is made, and paying opens it as paid again", async () => {
  const { id, cookie, checkIn } = await server.signedIn("lapsed@example.com");
  const old = await server.pay(cookie, { start: server.clock.now - 40 * day, end: server.clock.now - 10 * day });
  await server.razorpay.renew(old.subscription, { start: server.clock.now - 10 * day, end: server.clock.now + 20 * day, paid: false });
  expect(stateOf(server.db, id, server.clock.now)).toBe("lapsed");

  const { subscription } = await server.checkout(cookie);

  expect(subscription).not.toBe(old.subscription);
  expect(await server.razorpay.subscription(old.subscription)).toMatchObject({ status: "cancelled", invoices: ["cancelled", "paid"] });
  expect(storedSubscriptions(server.db, id).map(({ status }) => status)).toEqual(["created", "cancelled"]);
  expect(recent(server.db, id, 20).filter(({ kind }) => kind === "cancelled")).toEqual([{ at: server.clock.now, kind: "cancelled", detail: '{"why":"lapsed"}' }]);

  expect(await server.returnFrom(subscription, await server.razorpay.pay(subscription))).toBe("/?payment=paid");
  expect(await (await checkIn()).json()).toMatchObject({ state: "paid" });
});

test("the return finds the account from the subscription in its path: with the session cookie or without, it does the same", async () => {
  const { id, cookie } = await server.signedIn("cookie@example.com");
  const { subscription } = await server.checkout(cookie);
  const fields = await server.razorpay.pay(subscription);

  expect(await server.returnFrom(subscription, fields, cookie)).toBe("/?payment=paid");
  expect(paidUntil(server.db, id)).toBeDefined();

  const other = await server.signedIn("no-cookie@example.com");
  const second = await server.checkout(other.cookie);
  expect(await server.returnFrom(second.subscription, await server.razorpay.pay(second.subscription))).toBe("/?payment=paid");
  expect(paidUntil(server.db, other.id)).toBeDefined();
});

test("a failure Razorpay posts back, unsigned and naming no subscription, sends the browser on as failed and leaves the account free", async () => {
  const { id, cookie } = await server.signedIn("failed@example.com");
  const { subscription } = await server.checkout(cookie);

  expect(await server.returnFrom(subscription, await server.razorpay.fail(subscription))).toBe("/?payment=failed");

  expect(stateOf(server.db, id, server.clock.now)).toBe("free");
  // "Try again" reuses the same subscription.
  expect((await server.checkout(cookie)).subscription).toBe(subscription);
});

test("a forged success, with a signature not made with the key secret, is sent to the app with no read and changes nothing", async () => {
  const { id, cookie } = await server.signedIn("forged@example.com");
  const { subscription } = await server.checkout(cookie);
  const before = await callCount();

  const to = await server.returnFrom(subscription, { razorpay_payment_id: "pay_Forged00000000", razorpay_subscription_id: subscription, razorpay_signature: signatureOf(`pay_Forged00000000|${subscription}`, "not-the-secret") });

  expect(to).toBe("/");
  expect(await callCount()).toBe(before);
  expect(stateOf(server.db, id, server.clock.now)).toBe("free");
});

test("a body whose subscription differs from the path's is nothing: no read, back to the app", async () => {
  const { cookie } = await server.signedIn("mismatch@example.com");
  const { subscription } = await server.checkout(cookie);
  const other = await server.signedIn("mismatch-other@example.com");
  const theirs = await server.checkout(other.cookie);
  const fields = await server.razorpay.pay(theirs.subscription);
  const before = await callCount();

  expect(await server.returnFrom(subscription, fields)).toBe("/");
  expect(await callCount()).toBe(before);
  expect(stateOf(server.db, other.id, server.clock.now)).toBe("free");
});

test("a signed post whose payment Razorpay does not show as paid reads 3 times, 2 seconds apart, and sends the browser on as still confirming: a valid signature changes nothing by itself", { timeout: 15_000 }, async () => {
  const { id, cookie } = await server.signedIn("signed-unpaid@example.com");
  const { subscription } = await server.checkout(cookie);
  const paymentId = "pay_NotPaid0000000";
  const before = (await server.razorpay.calls()).filter((call) => call === `GET /v1/subscriptions/${subscription}`).length;
  const started = Date.now();

  const to = await server.returnFrom(subscription, { razorpay_payment_id: paymentId, razorpay_subscription_id: subscription, razorpay_signature: signatureOf(`${paymentId}|${subscription}`, razorpayKey.keySecret) });

  expect(to).toBe("/?payment=confirming");
  expect(Date.now() - started).toBeGreaterThanOrEqual(4_000);
  expect((await server.razorpay.calls()).filter((call) => call === `GET /v1/subscriptions/${subscription}`).length - before).toBe(3);
  expect(stateOf(server.db, id, server.clock.now)).toBe("free");
});

test("a payment Razorpay confirms only after the return comes back as still confirming, and the check-in that follows the confirmation finds it paid", { timeout: 15_000 }, async () => {
  const { id, cookie, checkIn } = await server.signedIn("confirmed-later@example.com");
  const { subscription } = await server.checkout(cookie);
  await server.razorpay.confirmed(subscription, false);

  expect(await server.returnFrom(subscription, await server.razorpay.pay(subscription))).toBe("/?payment=confirming");
  expect(await (await checkIn()).json()).toMatchObject({ state: "free" });

  await server.razorpay.confirmed(subscription, true);
  expect(await (await checkIn()).json()).toMatchObject({ state: "paid" });
  expect(stateOf(server.db, id, server.clock.now)).toBe("paid");
});

test("a replayed success reads Razorpay again and finds what is true; within 10 seconds of the first it does not read again", async () => {
  const { id, cookie } = await server.signedIn("replayed@example.com");
  const { subscription } = await server.checkout(cookie);
  const fields = await server.razorpay.pay(subscription);
  await server.returnFrom(subscription, fields);
  const start = server.clock.now;
  try {
    const before = await callCount();
    expect(await server.returnFrom(subscription, fields)).toBe("/?payment=paid");
    expect(await server.returnFrom(subscription, await server.razorpay.fail(subscription).catch(() => ({ "error[code]": "BAD_REQUEST_ERROR" })))).toBe("/?payment=failed");
    expect(await callCount()).toBe(before);

    server.clock.now = start + 10;
    expect(await server.returnFrom(subscription, fields)).toBe("/?payment=paid");
    expect(await callCount()).toBeGreaterThan(before);
    expect(entitlementsOf(id)).toHaveLength(1);
  } finally {
    server.clock.now = start;
  }
});

test("a signed return naming a new payment is read at once, even within 10 seconds of another", async () => {
  const { cookie } = await server.signedIn("new-payment@example.com");
  const { subscription } = await server.checkout(cookie);
  await server.returnFrom(subscription, { "error[code]": "BAD_REQUEST_ERROR" });
  const before = await callCount();

  expect(await server.returnFrom(subscription, await server.razorpay.pay(subscription))).toBe("/?payment=paid");
  expect(await callCount()).toBeGreaterThan(before);
});

test("an unsigned post, nothing at all, or a subscription the server does not have is sent to the app with no read", async () => {
  const { cookie } = await server.signedIn("nothing@example.com");
  const { subscription } = await server.checkout(cookie);
  const before = await callCount();

  expect(await server.returnFrom(subscription, {})).toBe("/");
  expect(await server.returnFrom(subscription, { razorpay_payment_id: "pay_1", razorpay_subscription_id: subscription })).toBe("/");
  expect(await server.returnFrom("sub_Unknown0000000", { "error[code]": "BAD_REQUEST_ERROR" })).toBe("/");
  const oversized = await server.app.request(`/api/v1/billing/return/${subscription}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `error[code]=X&pad=${"x".repeat(9_000)}` });
  expect(oversized.headers.get("Location")).toBe("/");
  expect(await callCount()).toBe(before);
});

test("a signed return for a subscription a restored database lost stores it again for the account its notes name", async () => {
  const { id, cookie } = await server.signedIn("restored@example.com");
  const { subscription } = await server.checkout(cookie);
  server.db.prepare("delete from razorpay_subscriptions where id = ?").run(subscription);

  expect(await server.returnFrom(subscription, await server.razorpay.pay(subscription))).toBe("/?payment=paid");

  expect(storedSubscriptions(server.db, id).map(({ id: each }) => each)).toEqual([subscription]);
  expect(stateOf(server.db, id, server.clock.now)).toBe("paid");
});

test("Cancel Payment's return sends the browser on as cancelled, reads nothing, and the subscription stays to reuse", async () => {
  const { cookie } = await server.signedIn("left@example.com");
  const { subscription } = await server.checkout(cookie);
  const before = await callCount();

  const answer = await server.app.request(`/api/v1/billing/cancelled/${subscription}`);

  expect(answer.status).toBe(303);
  expect(answer.headers.get("Location")).toBe("/?payment=cancelled");
  expect(await callCount()).toBe(before);
  expect((await server.checkout(cookie)).subscription).toBe(subscription);
});

test("for R1 the portal sends a paying account to its subscription's own page on Razorpay, and an account with no live subscription to checkout", async () => {
  const { cookie } = await server.signedIn("portal@example.com");
  expect(await server.navigate("/api/v1/billing/portal", cookie)).toBe("/api/v1/billing/checkout");

  const { subscription } = await server.pay(cookie);

  expect(await server.navigate("/api/v1/billing/portal", cookie)).toBe(`${server.razorpayPages}subscriptions/${subscription}`);
});

test("the payment method sends a paying account to its live subscription's own page on Razorpay, and an account with none live back to the app", async () => {
  const { cookie } = await server.signedIn("payment-method@example.com");
  expect(await server.navigate("/api/v1/billing/payment-method", cookie)).toBe("/");
  const unpaid = await server.checkout(cookie);
  expect(await server.navigate("/api/v1/billing/payment-method", cookie)).toBe("/");

  const { subscription } = await server.pay(cookie);
  expect(subscription).toBe(unpaid.subscription);

  expect(await server.navigate("/api/v1/billing/payment-method", cookie)).toBe(`${server.razorpayPages}subscriptions/${subscription}`);
  // Stored as live, but Razorpay reads it cancelled: there is no page to change how one pays.
  await server.razorpay.setStatus(subscription, "cancelled");
  expect(await server.navigate("/api/v1/billing/payment-method", cookie)).toBe("/");
});

test("Razorpay's page for the subscription, reached through the payment method, takes an update; one that pays the failed renewal shows at the next check-in", async () => {
  const { id, cookie, checkIn } = await server.signedIn("method-pays@example.com");
  const now = server.clock.now;
  const { subscription } = await server.pay(cookie, { start: now - 31 * day, end: now - day });
  await server.razorpay.renew(subscription, { start: now - day, end: now + 29 * day, paid: false });
  expect(await server.navigate("/api/v1/billing/payment-method", cookie)).toBe(`${server.razorpayPages}subscriptions/${subscription}`);
  const update = () => fetch(new URL(`subscriptions/${subscription}/payment-method`, server.razorpayPages), { method: "POST" });

  expect((await update()).status).toBe(200);
  expect(await server.razorpay.subscription(subscription)).toMatchObject({ methodUpdates: 1, invoices: ["issued", "paid"] });
  await server.razorpay.methodPays(subscription);
  expect((await update()).status).toBe(200);
  const answer: unknown = await (await checkIn()).json();

  expect(await server.razorpay.subscription(subscription)).toMatchObject({ methodUpdates: 2, invoices: ["paid", "paid"] });
  expect(answer).toMatchObject({ id, state: "paid" });
  const record = typeof answer === "object" && answer !== null ? Reflect.get(answer, "record") : undefined;
  expect(decodeJwt(typeof record === "string" ? record : "")).toMatchObject({ paid_until: now + 29 * day, charge_failed: false });
});

test("with no session, checkout, the payment method and the portal send the browser back to the app", async () => {
  for (const path of ["/api/v1/billing/checkout", "/api/v1/billing/payment-method", "/api/v1/billing/portal"]) expect(await server.navigate(path, "")).toBe("/");
});

test("when Razorpay cannot be reached, checkout, the payment method and the portal send the browser back saying so, and a signed return goes on as still confirming", async () => {
  // Nothing listens on the discard port.
  const unreachable = await startTestServer({ razorpayBase: "http://127.0.0.1:9/" });
  try {
    const { id, cookie } = await unreachable.signedIn("unreachable@example.com");
    expect(await unreachable.navigate("/api/v1/billing/checkout", cookie)).toBe("/?refused=payment-unavailable");
    expect(storedSubscriptions(unreachable.db, id)).toEqual([]);
    unreachable.db.prepare("insert into razorpay_subscriptions (id, account_id, plan_id, status, created_at) values ('sub_Somewhere00000', ?, 'plan_unit', 'active', 0)").run(id);
    expect(await unreachable.navigate("/api/v1/billing/payment-method", cookie)).toBe("/?refused=payment-unavailable");
    expect(await unreachable.navigate("/api/v1/billing/portal", cookie)).toBe("/?refused=payment-unavailable");
    const paymentId = "pay_Somewhere00000";
    const signed = { razorpay_payment_id: paymentId, razorpay_subscription_id: "sub_Somewhere00000", razorpay_signature: signatureOf(`${paymentId}|sub_Somewhere00000`, razorpayKey.keySecret) };
    expect(await unreachable.returnFrom("sub_Somewhere00000", signed)).toBe("/?payment=confirming");
  } finally {
    await unreachable.close();
  }
});
