import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import Stripe from "stripe";
import { listen } from "./listen";

// A small imitation of the Stripe calls the server makes, standing in for Stripe in the tests
// (docs/designs/accounts-and-offline.md, Technical Plan, section 11), in the shapes of the API
// version the server pins. Its checkout page completes at once; its portal page can cancel at the
// period's end. A test sets a customer's subscriptions and invoices through the controls under
// /test/, and sends a signed event to the server's webhook from there.

const day = 24 * 60 * 60;
const seconds = () => Math.floor(Date.now() / 1000);
const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("hex")}`;

interface Subscription {
  readonly id: string;
  readonly customer: string;
  status: Stripe.Subscription.Status;
  cancelAtPeriodEnd: boolean;
  /** When a subscription cancelled in the portal ends: Stripe's portal sets this, not `cancel_at_period_end`. */
  cancelAt: number | null;
  readonly created: number;
}

interface Invoice {
  readonly id: string;
  readonly customer: string;
  readonly subscription: string | undefined;
  /** Paid; open after a failed charge; or void once voided. */
  status: "paid" | "open" | "void";
  readonly periodStart: number;
  readonly periodEnd: number;
  readonly created: number;
}

/** A page this stand-in shows in place of Stripe's: a checkout or a portal for one customer. */
interface Visit {
  readonly customer: string;
  readonly back: string;
}

const list = <T,>(url: string, data: readonly T[]) => ({ object: "list", url, has_more: false, data });

function subscriptionShape({ id, customer, status, cancelAtPeriodEnd, cancelAt, created }: Subscription) {
  return { id, object: "subscription", customer, status, cancel_at_period_end: cancelAtPeriodEnd, cancel_at: cancelAt, created, ended_at: status === "canceled" ? created : null };
}

function invoiceShape({ id, customer, subscription, status, periodStart, periodEnd, created }: Invoice) {
  const line = {
    id: newId("il"),
    object: "line_item",
    period: { start: periodStart, end: periodEnd },
    parent: { type: "subscription_item_details", subscription_item_details: { subscription: subscription ?? null, subscription_item: newId("si"), proration: false } },
  };
  return {
    id,
    object: "invoice",
    customer,
    created,
    status,
    attempted: true,
    attempt_count: status === "paid" ? 0 : 1,
    parent: subscription === undefined ? null : { type: "subscription_details", subscription_details: { subscription } },
    lines: list(`/v1/invoices/${id}/lines`, [line]),
  };
}

/** A month on from `start`, as a monthly price's period. */
const monthAfter = (start: number) => {
  const date = new Date(start * 1000);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return Math.floor(date.getTime() / 1000);
};

const statuses: readonly Stripe.Subscription.Status[] = ["active", "canceled", "incomplete", "incomplete_expired", "past_due", "paused", "trialing", "unpaid"];

/** What a test sent to a control, each field taken only when it is of its type. */
async function controlOf(c: Context) {
  const sent: unknown = await c.req.json();
  const field = (name: string): unknown => (typeof sent === "object" && sent !== null ? Reflect.get(sent, name) : undefined);
  const paid = field("paid");
  const periodEnd = field("periodEnd");
  const cancelAtPeriodEnd = field("cancelAtPeriodEnd");
  const type = field("type");
  const refuse = field("refuse");
  return {
    status: statuses.find((status) => status === field("status")),
    cancelAtPeriodEnd: typeof cancelAtPeriodEnd === "boolean" ? cancelAtPeriodEnd : undefined,
    paid: typeof paid === "boolean" ? paid : undefined,
    periodEnd: typeof periodEnd === "number" ? periodEnd : undefined,
    type: typeof type === "string" ? type : undefined,
    refuse: voidRefusals.find((each) => each === refuse),
  };
}

/** How the stand-in refuses a test's void: as Stripe would an invoice it cannot void, or after another caller voided it first. */
const voidRefusals = ["refuse", "after-voiding"] as const;
type VoidRefusal = (typeof voidRefusals)[number];

interface StandInSettings {
  readonly secretKey: string;
  /** Where the controls send signed events: the server's webhook and its signing secret. */
  readonly webhook?: { readonly url: string; readonly secret: string };
  /** `127.0.0.1:4175` under Playwright, a free port (0) in a unit test. */
  readonly port: number;
}

const webhooks = new Stripe("sk_test_stand_in").webhooks;

/** An event of `type` about `customer`'s invoice, with the signature header the server checks. */
export async function signedEvent(secret: string, customer: string, type: string): Promise<{ readonly body: string; readonly signature: string }> {
  const body = JSON.stringify({ id: newId("evt"), object: "event", type, created: seconds(), livemode: false, data: { object: { id: newId("in"), object: "invoice", customer } } });
  return { body, signature: await webhooks.generateTestHeaderStringAsync({ payload: body, secret }) };
}

export async function startStripeStandIn({ secretKey, webhook, port }: StandInSettings): Promise<{ readonly base: string; readonly close: () => Promise<void> }> {
  const customers = new Map<string, { readonly testClock: string | undefined }>();
  const deletedCustomers = new Set<string>();
  const subscriptions: Subscription[] = [];
  const invoices: Invoice[] = [];
  const visits = new Map<string, Visit>();
  // Customers whose invoices a test has Stripe refuse to void.
  const voidsRefused = new Map<string, VoidRefusal>();
  let base = "";

  const app = new Hono();
  app.use("/v1/*", async (c, next) => {
    if (c.req.header("Authorization") !== `Bearer ${secretKey}`) return c.json({ error: { type: "invalid_request_error", message: "Invalid API key" } }, 401);
    await next();
  });
  const form = async (c: Context) => {
    const body = await c.req.parseBody();
    return (name: string) => (typeof body[name] === "string" ? body[name] : undefined);
  };
  const ofCustomer = <T extends { readonly customer: string }>(rows: readonly T[], customer: string | undefined) => rows.filter((row) => row.customer === customer).toReversed();

  app.post("/v1/customers", async (c) => {
    const field = await form(c);
    const id = newId("cus");
    customers.set(id, { testClock: field("test_clock") });
    return c.json({ id, object: "customer", test_clock: field("test_clock") ?? null });
  });
  // Asking about a customer Stripe does not know is an error.
  const noSuchCustomer = (c: Context) => c.json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such customer" } }, 404);
  // Stripe still answers a deleted customer, as deleted.
  app.get("/v1/customers/:id", (c) => {
    const id = c.req.param("id");
    const customer = customers.get(id);
    if (customer !== undefined) return c.json({ id, object: "customer", test_clock: customer.testClock ?? null });
    return deletedCustomers.has(id) ? c.json({ id, object: "customer", deleted: true }) : noSuchCustomer(c);
  });
  // Deleting a customer cancels its subscriptions at once.
  app.delete("/v1/customers/:id", (c) => {
    const id = c.req.param("id");
    if (!customers.delete(id)) return noSuchCustomer(c);
    deletedCustomers.add(id);
    for (const subscription of ofCustomer(subscriptions, id)) subscription.status = "canceled";
    return c.json({ id, object: "customer", deleted: true });
  });
  // Stripe still lists a deleted customer's subscriptions (seen in test mode in slice 7).
  app.get("/v1/subscriptions", (c) => {
    const customer = c.req.query("customer") ?? "";
    if (!customers.has(customer) && !deletedCustomers.has(customer)) return noSuchCustomer(c);
    const all = ofCustomer(subscriptions, customer);
    // As Stripe lists them: every one, only the cancelled ones, or by default those not cancelled.
    const asked = c.req.query("status");
    const listed = asked === "all" ? all : all.filter(({ status }) => (asked === "canceled") === (status === "canceled"));
    return c.json(list("/v1/subscriptions", listed.map(subscriptionShape)));
  });
  app.delete("/v1/subscriptions/:id", (c) => {
    const subscription = subscriptions.find(({ id }) => id === c.req.param("id"));
    if (subscription === undefined) return c.json({ error: { type: "invalid_request_error", message: "No such subscription" } }, 404);
    subscription.status = "canceled";
    return c.json(subscriptionShape(subscription));
  });
  app.get("/v1/invoices", (c) => (!customers.has(c.req.query("customer") ?? "") ? noSuchCustomer(c) : c.json(list("/v1/invoices", ofCustomer(invoices, c.req.query("customer")).map(invoiceShape)))));

  app.get("/v1/invoices/:id", (c) => {
    const invoice = invoices.find(({ id }) => id === c.req.param("id"));
    return invoice === undefined ? c.json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such invoice" } }, 404) : c.json(invoiceShape(invoice));
  });
  // Stripe voids only a finalized invoice that is not paid, and a void cannot be undone.
  app.post("/v1/invoices/:id/void", (c) => {
    const invoice = invoices.find(({ id }) => id === c.req.param("id"));
    const refused = invoice === undefined ? undefined : voidsRefused.get(invoice.customer);
    if (invoice?.status === "open" && refused === "after-voiding") invoice.status = "void";
    if (invoice === undefined || invoice.status !== "open" || refused !== undefined) return c.json({ error: { type: "invalid_request_error", message: "This invoice cannot be voided" } }, 400);
    invoice.status = "void";
    return c.json(invoiceShape(invoice));
  });

  const visit = async (c: Context, kind: "checkout" | "portal", backField: string) => {
    const field = await form(c);
    const customer = field("customer");
    const back = field(backField);
    if (customer === undefined || !customers.has(customer) || back === undefined) return c.json({ error: { type: "invalid_request_error", message: "No such customer" } }, 400);
    const id = newId(kind === "checkout" ? "cs_test" : "bps");
    visits.set(id, { customer, back });
    return c.json({ id, object: kind === "checkout" ? "checkout.session" : "billing_portal.session", customer, url: `${base}${kind}/${id}` });
  };
  app.post("/v1/checkout/sessions", (c) => visit(c, "checkout", "success_url"));
  app.post("/v1/billing_portal/sessions", (c) => visit(c, "portal", "return_url"));

  // Paying completes at once: a new subscription and its first invoice, paid for a month from now. No event is sent.
  app.get("/checkout/:id", (c) => {
    const paying = visits.get(c.req.param("id"));
    if (paying === undefined) return c.text("No such checkout", 404);
    const now = seconds();
    const subscription: Subscription = { id: newId("sub"), customer: paying.customer, status: "active", cancelAtPeriodEnd: false, cancelAt: null, created: now };
    subscriptions.push(subscription);
    invoices.push({ id: newId("in"), customer: paying.customer, subscription: subscription.id, status: "paid", periodStart: now, periodEnd: monthAfter(now), created: now });
    return c.redirect(paying.back, 302);
  });
  app.get("/portal/:id", (c) => {
    const id = c.req.param("id");
    const visiting = visits.get(id);
    if (visiting === undefined) return c.text("No such portal session", 404);
    return c.html(
      `<!doctype html><title>Stand-in portal</title><h1>Stand-in portal</h1><p>Customer ${visiting.customer}</p><a href="${visiting.back}">Return</a> <a href="/portal/${id}/cancel">Cancel plan</a>`,
    );
  });
  app.get("/portal/:id/cancel", (c) => {
    const visiting = visits.get(c.req.param("id"));
    if (visiting === undefined) return c.text("No such portal session", 404);
    // As Stripe's own portal does: the plan ends when its paid period does.
    const periodEnd = Math.max(seconds(), ...ofCustomer(invoices, visiting.customer).map(({ periodEnd }) => periodEnd));
    for (const subscription of ofCustomer(subscriptions, visiting.customer).filter(({ status }) => status !== "canceled")) subscription.cancelAt = periodEnd;
    return c.redirect(visiting.back, 302);
  });

  // The tests' controls.
  app.post("/test/customers/:customer/subscriptions", async (c) => {
    const { status, cancelAtPeriodEnd } = await controlOf(c);
    const subscription: Subscription = { id: newId("sub"), customer: c.req.param("customer"), status: status ?? "active", cancelAtPeriodEnd: cancelAtPeriodEnd ?? false, cancelAt: null, created: seconds() };
    subscriptions.push(subscription);
    return c.json({ id: subscription.id });
  });
  app.patch("/test/customers/:customer/subscriptions", async (c) => {
    const { status, cancelAtPeriodEnd } = await controlOf(c);
    for (const subscription of subscriptions.filter(({ customer }) => customer === c.req.param("customer"))) {
      if (status !== undefined) subscription.status = status;
      if (cancelAtPeriodEnd !== undefined) subscription.cancelAtPeriodEnd = cancelAtPeriodEnd;
    }
    return c.body(null, 204);
  });
  app.post("/test/customers/:customer/invoices", async (c) => {
    const { paid, periodEnd } = await controlOf(c);
    if (paid === undefined || periodEnd === undefined) return c.text("An invoice needs paid and periodEnd", 400);
    const customer = c.req.param("customer");
    const subscription = ofCustomer(subscriptions, customer)[0]?.id;
    invoices.push({ id: newId("in"), customer, subscription, status: paid ? "paid" : "open", periodStart: periodEnd - 30 * day, periodEnd, created: seconds() });
    return c.body(null, 204);
  });
  app.post("/test/customers/:customer/refuse-voids", async (c) => {
    const { refuse } = await controlOf(c);
    if (refuse === undefined) voidsRefused.delete(c.req.param("customer"));
    else voidsRefused.set(c.req.param("customer"), refuse);
    return c.body(null, 204);
  });
  app.get("/test/customers/:customer", (c) => {
    const customer = c.req.param("customer");
    return c.json({
      exists: customers.has(customer),
      testClock: customers.get(customer)?.testClock ?? null,
      subscriptions: ofCustomer(subscriptions, customer).map(subscriptionShape),
      invoices: ofCustomer(invoices, customer).map(({ status }) => ({ status })),
    });
  });
  app.post("/test/customers/:customer/events", async (c) => {
    if (webhook === undefined) return c.text("No webhook to send to", 400);
    const { type } = await controlOf(c);
    if (type === undefined) return c.text("An event needs a type", 400);
    const { body, signature } = await signedEvent(webhook.secret, c.req.param("customer"), type);
    const answer = await fetch(webhook.url, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": signature }, body });
    return c.json({ status: answer.status });
  });

  const listening = await listen(app, port);
  base = listening.origin;
  return { base, close: listening.close };
}

/** What a test sets for a customer's subscriptions through the stand-in's controls. */
interface SubscriptionControl {
  readonly status?: Stripe.Subscription.Status;
  readonly cancelAtPeriodEnd?: boolean;
}

/** The stand-in's controls at `base`, for a test in any process. */
export function standInControls(base: string) {
  const send = async (method: string, path: string, body?: object) => {
    const answer = await fetch(new URL(`test/customers/${path}`, base), { method, headers: { "Content-Type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    if (!answer.ok) throw new Error(`The Stripe stand-in answered ${answer.status} to ${method} ${path}`);
    return answer;
  };
  return {
    /** Gives `customer` a subscription. */
    subscribe: (customer: string, control: SubscriptionControl = {}) => send("POST", `${customer}/subscriptions`, control),
    /** Changes every subscription of `customer`. */
    changeSubscriptions: (customer: string, control: SubscriptionControl) => send("PATCH", `${customer}/subscriptions`, control),
    /** Gives `customer` an invoice for its newest subscription: paid, or open after a failed charge, for a period ending at `periodEnd`. */
    invoice: (customer: string, paid: boolean, periodEnd: number) => send("POST", `${customer}/invoices`, { paid, periodEnd }),
    /** Has Stripe refuse to void `customer`'s invoices in the way `refuse` names, or no longer refuse (undefined). */
    refuseVoids: (customer: string, refuse: VoidRefusal | undefined) => send("POST", `${customer}/refuse-voids`, { refuse }),
    /** Sends the server's webhook a signed event of `type` about `customer`; the answer is the server's status. */
    sendEvent: async (customer: string, type: string): Promise<number> => {
      const sent: unknown = await (await send("POST", `${customer}/events`, { type })).json();
      const status: unknown = typeof sent === "object" && sent !== null ? Reflect.get(sent, "status") : undefined;
      return typeof status === "number" ? status : 0;
    },
    /** Whether the customer exists, and its subscriptions as Stripe gives them, for a test to compare. */
    customer: async (customer: string): Promise<unknown> => (await send("GET", customer)).json(),
  };
}
