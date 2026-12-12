import { afterAll, beforeAll, expect, test } from "vitest";
import { storedCustomer, syncCustomer, stripeClient } from "./billing";
import { recent } from "./events";
import { paidUntil } from "./plan";
import { startTestServer, stripeSettings, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

const sync = (customer: string) => syncCustomer(server.db, stripeClient(stripeSettings(server.stripeBase)), customer, server.clock.now);
const row = (accountId: string) =>
  server.db.prepare<[string], { readonly charge_failed_at: number | null; readonly will_not_renew: number }>("select charge_failed_at, will_not_renew from accounts where id = ?").get(accountId);
const entitlementsOf = (accountId: string) => server.db.prepare<[string], { readonly reference: string; readonly paid_until: number }>("select reference, paid_until from entitlements where account_id = ?").all(accountId);

test("checkout stores a new customer on the account before going to Stripe, and a second checkout uses the same one", async () => {
  const { id, cookie } = await server.signedIn("first@example.com");

  const to = await server.navigate("/api/v1/billing/checkout", cookie);

  expect(to).toMatch(new RegExp(`^${server.stripeBase}checkout/cs_test_`));
  const customer = storedCustomer(server.db, id);
  expect(customer).toMatch(/^cus_/);
  await server.navigate("/api/v1/billing/checkout", cookie);
  expect(storedCustomer(server.db, id)).toBe(customer);
});

test("the return from checkout syncs before it sends the browser to the app, which therefore checks in as paid with no webhook", async () => {
  const { id, cookie, checkIn } = await server.signedIn("payer@example.com");

  await server.pay(cookie, id);

  expect(await (await checkIn()).json()).toMatchObject({ state: "paid" });
  const [entitlement] = entitlementsOf(id);
  expect(entitlement?.reference).toMatch(/^in_/);
  expect(entitlement?.paid_until).toBeGreaterThan(server.clock.now + 27 * day);
  expect(recent(server.db, id, 20).some(({ kind }) => kind === "stripe")).toBe(false);
});

test("an account whose subscription has not ended is sent to the portal, not to a second checkout; the portal returns through billing/return", async () => {
  const { id, cookie } = await server.signedIn("subscribed@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, false, server.clock.now + 60 * day);

  const to = await server.navigate("/api/v1/billing/checkout", cookie);

  expect(to).toMatch(new RegExp(`^${server.stripeBase}portal/bps_`));
  expect(await (await fetch(to)).text()).toContain(`Customer ${customer}`);
  expect(await server.navigate("/api/v1/billing/portal", cookie)).toMatch(/portal\/bps_/);
});

test("a plan cancelled in the portal comes back through billing/return and will not renew", async () => {
  const { id, cookie, checkIn } = await server.signedIn("leaving@example.com");
  await server.pay(cookie, id);
  const portal = await server.navigate("/api/v1/billing/portal", cookie);

  const back = (await fetch(`${portal}/cancel`, { redirect: "manual" })).headers.get("Location") ?? "";
  expect(await server.navigate(new URL(back).pathname, cookie)).toBe("/");

  expect(row(id)?.will_not_renew).toBe(1);
  expect(await (await checkIn()).json()).toMatchObject({ state: "paid" });
});

test("the portal sends an account with no Stripe customer to checkout", async () => {
  const { cookie } = await server.signedIn("granted@example.com");

  expect(await server.navigate("/api/v1/billing/portal", cookie)).toBe("/api/v1/billing/checkout");
});

test("with no session, checkout, the return and the portal send the browser back to the app", async () => {
  for (const path of ["/api/v1/billing/checkout", "/api/v1/billing/return", "/api/v1/billing/portal"]) expect(await server.navigate(path, "")).toBe("/");
});

test("syncCustomer: a paid invoice is an entitlement to its period's end, written once however often it is synced", async () => {
  const { id, cookie } = await server.signedIn("twice@example.com");
  const customer = await server.pay(cookie, id);

  await sync(customer);
  await sync(customer);

  expect(entitlementsOf(id)).toHaveLength(1);
  expect(recent(server.db, id, 20).filter(({ kind }) => kind === "payment")).toHaveLength(1);
});

test("syncCustomer: a failed charge is marked and leaves paid-until where it was; a paid retry clears it and moves paid-until", async () => {
  const { id, cookie } = await server.signedIn("failed@example.com");
  const customer = await server.pay(cookie, id);
  const until = paidUntil(server.db, id) ?? 0;

  await server.stripe.invoice(customer, false, until + 30 * day);
  await sync(customer);
  expect(row(id)?.charge_failed_at).toBe(server.clock.now);
  expect(paidUntil(server.db, id)).toBe(until);

  await server.stripe.invoice(customer, true, until + 30 * day);
  await sync(customer);
  expect(row(id)?.charge_failed_at).toBeNull();
  expect(paidUntil(server.db, id)).toBe(until + 30 * day);
});

test("syncCustomer: a subscription set to cancel, or cancelled, will not renew; a new subscription after it will", async () => {
  const { id, cookie } = await server.signedIn("cancels@example.com");
  const customer = await server.pay(cookie, id);
  expect(row(id)?.will_not_renew).toBe(0);

  await server.stripe.changeSubscriptions(customer, { cancelAtPeriodEnd: true });
  expect(await sync(customer)).toEqual({ accountId: id, live: true });
  expect(row(id)?.will_not_renew).toBe(1);

  await server.stripe.changeSubscriptions(customer, { status: "canceled" });
  expect(await sync(customer)).toEqual({ accountId: id, live: false });
  expect(row(id)?.will_not_renew).toBe(1);

  await server.pay(cookie, id);
  expect(row(id)?.will_not_renew).toBe(0);
  expect(entitlementsOf(id)).toHaveLength(2);
});

test("syncCustomer does nothing for a customer no account has", async () => {
  expect(await sync("cus_nobody")).toBeUndefined();
});

test("a new customer is made on the test clock when one is set", async () => {
  const clocked = await startTestServer({ testClock: "clock_unit" });
  try {
    const { id, cookie } = await clocked.signedIn("clocked@example.com");
    await clocked.navigate("/api/v1/billing/checkout", cookie);
    expect(await clocked.stripe.customer(storedCustomer(clocked.db, id) ?? "")).toMatchObject({ exists: true, testClock: "clock_unit" });
  } finally {
    await clocked.close();
  }
});

test("when Stripe cannot be reached, checkout and the portal send the browser back to the app saying so, and the return still goes to the app", async () => {
  // Nothing listens on the discard port.
  const unreachable = await startTestServer({ stripeBase: "http://127.0.0.1:9/" });
  try {
    const { id, cookie } = await unreachable.signedIn("unreachable@example.com");
    expect(await unreachable.navigate("/api/v1/billing/checkout", cookie)).toBe("/?refused=payment-unavailable");
    unreachable.db.prepare("update accounts set stripe_customer = 'cus_somewhere' where id = ?").run(id);
    expect(await unreachable.navigate("/api/v1/billing/portal", cookie)).toBe("/?refused=payment-unavailable");
    expect(await unreachable.navigate("/api/v1/billing/return", cookie)).toBe("/");
  } finally {
    await unreachable.close();
  }
});

/** The statuses of the customer's invoices in the stand-in, newest first. */
async function invoiceStatuses(customer: string): Promise<unknown> {
  const held: unknown = await server.stripe.customer(customer);
  return typeof held === "object" && held !== null ? Reflect.get(held, "invoices") : undefined;
}

test("syncCustomer voids the unpaid invoice of a subscription that has ended, so nothing is left to pay late; paid time stays, the failed charge clears, and a new subscription starts clean", async () => {
  const { id, cookie } = await server.signedIn("voided@example.com");
  const customer = await server.pay(cookie, id);
  const until = paidUntil(server.db, id) ?? 0;
  await server.stripe.invoice(customer, false, until + 30 * day);
  await sync(customer);
  expect(row(id)?.charge_failed_at).toBe(server.clock.now);

  // Stripe's retries end and it cancels the subscription.
  await server.stripe.changeSubscriptions(customer, { status: "canceled" });
  await sync(customer);

  expect(await invoiceStatuses(customer)).toEqual([{ status: "void" }, { status: "paid" }]);
  expect(paidUntil(server.db, id)).toBe(until);
  expect(row(id)).toEqual({ charge_failed_at: null, will_not_renew: 1 });
  await sync(customer);
  expect(await invoiceStatuses(customer)).toEqual([{ status: "void" }, { status: "paid" }]);

  await server.pay(cookie, id);
  expect(row(id)).toEqual({ charge_failed_at: null, will_not_renew: 0 });
  expect(await invoiceStatuses(customer)).toEqual([{ status: "paid" }, { status: "void" }, { status: "paid" }]);
});

test("syncCustomer leaves alone the unpaid invoice of a subscription Stripe is still retrying, and never voids a paid one", async () => {
  const { id, cookie } = await server.signedIn("retrying@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, false, (paidUntil(server.db, id) ?? 0) + 30 * day);
  await server.stripe.changeSubscriptions(customer, { status: "past_due" });

  await sync(customer);

  expect(await invoiceStatuses(customer)).toEqual([{ status: "open" }, { status: "paid" }]);
  expect(row(id)?.charge_failed_at).toBe(server.clock.now);
});

test("a void Stripe refuses does not fail the sync, which writes the rest; the next sync voids the invoice", async () => {
  const { id, cookie } = await server.signedIn("refused@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, false, (paidUntil(server.db, id) ?? 0) + 30 * day);
  await server.stripe.changeSubscriptions(customer, { status: "canceled" });
  await server.stripe.refuseVoids(customer, "refuse");

  expect(await sync(customer)).toEqual({ accountId: id, live: false });

  expect(await invoiceStatuses(customer)).toEqual([{ status: "open" }, { status: "paid" }]);
  expect(row(id)).toEqual({ charge_failed_at: server.clock.now, will_not_renew: 1 });
  await server.stripe.refuseVoids(customer, undefined);
  await sync(customer);
  expect(await invoiceStatuses(customer)).toEqual([{ status: "void" }, { status: "paid" }]);
  expect(row(id)?.charge_failed_at).toBeNull();
});

test("a void that fails because the invoice was voided meanwhile, as by another sync, reads the invoice again, so the failed charge still clears", async () => {
  const { id, cookie } = await server.signedIn("voided-meanwhile@example.com");
  const customer = await server.pay(cookie, id);
  await server.stripe.invoice(customer, false, (paidUntil(server.db, id) ?? 0) + 30 * day);
  await server.stripe.changeSubscriptions(customer, { status: "canceled" });
  await server.stripe.refuseVoids(customer, "after-voiding");

  await sync(customer);

  expect(await invoiceStatuses(customer)).toEqual([{ status: "void" }, { status: "paid" }]);
  expect(row(id)?.charge_failed_at).toBeNull();
});
