import { createHmac, randomInt } from "node:crypto";
import { Hono, type Context } from "hono";
import { listen } from "./listen";

// A small imitation of Razorpay, standing in for it in the tests (docs/designs/payments-razorpay.md,
// Technical Plan, section 11): the API calls the server makes, Hosted Checkout's page with Pay, Fail
// and Cancel Payment, and a subscription's own page. It does what the test account showed, where
// that differs from Razorpay's documentation too: a subscription's dates move on whether or not a
// renewal is paid, a renewal's charge can stay `created` for minutes before it settles, a refund
// leaves its invoice paid, and a cancel at the cycle's end changes nothing.
// Its pages are served as `localhost` while the API is called at `127.0.0.1`, so a browser sees them
// as another site than the app's, as Razorpay's are. A test drives it through the controls under /test/.

const seconds = () => Math.floor(Date.now() / 1000);
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** An id of Razorpay's form: a prefix and 14 letters or digits. */
const newId = (prefix: string) => `${prefix}_${Array.from({ length: 14 }, () => alphabet[randomInt(alphabet.length)]).join("")}`;

/** India Standard Time's offset from UTC, in seconds. */
const ist = 19_800;
/** A month on from `at`, at midnight IST: where Razorpay ends a monthly period (E11). */
function monthOnAtMidnightIst(at: number): number {
  const day = new Date((at + ist) * 1000);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()) / 1000 - ist;
}

/** How long a subscription past its `expire_by` still reads `created` (E29). */
const expiresAfter = 11 * 60;

const statuses = ["created", "authenticated", "active", "pending", "halted", "paused", "cancelled", "completed", "expired"] as const;
type SubscriptionStatus = (typeof statuses)[number];

interface Subscription {
  readonly id: string;
  readonly planId: string;
  status: SubscriptionStatus;
  readonly expireBy: number | null;
  readonly notes: Readonly<Record<string, unknown>>;
  readonly createdAt: number;
  currentStart: number | null;
  currentEnd: number | null;
  endedAt: number | null;
  /** "Update Payment Method" presses on its page, each a ₹5 authorisation. */
  methodUpdates: number;
  /** Whether a press of "Update Payment Method" also pays its newest unpaid invoice, which a test asks for since what Razorpay does is not known (Q8). */
  methodPays: boolean;
  /** Whether Razorpay has not yet confirmed its first payment: its invoices read unpaid and it reads `created` until a test confirms it (Q10). */
  unconfirmed: boolean;
  /** How many reads after its first payment it still reads `created`, as Razorpay's do for a few seconds (E57); a test sets it. */
  settlingReads: number;
  /** When it first charges, if made to start later (Q6): until then it has no invoice, and its first payment is a ₹5 authorisation (E63). */
  readonly startAt: number | null;
  /** Whether that authorisation was taken. */
  authorised: boolean;
}

interface Invoice {
  readonly id: string;
  readonly subscriptionId: string;
  readonly orderId: string;
  status: "issued" | "paid" | "cancelled";
  billingStart: number | null;
  billingEnd: number | null;
  paymentId: string | null;
  paidAt: number | null;
  readonly amount: number;
  readonly createdAt: number;
}

interface Payment {
  readonly id: string;
  readonly orderId: string;
  readonly invoiceId: string;
  /** `created` while a renewal's charge settles (E22), then `captured` or `failed`. */
  status: "created" | "captured" | "failed";
  refundStatus: "partial" | "full" | null;
  readonly amount: number;
  readonly createdAt: number;
}

/** A visit to Hosted Checkout: the fields the hand-off page's form posted, and the subscription it pays when the form carried this stand-in's key. */
interface Visit {
  readonly fields: Readonly<Record<string, string>>;
  readonly paying: string | undefined;
}

interface StandInSettings {
  readonly keyId: string;
  readonly keySecret: string;
  /** The one plan it has, in rupees. */
  readonly planId: string;
  /** Where the controls send signed events: the server's webhook and its secret. */
  readonly webhook?: { readonly url: string; readonly secret: string };
  /** 4175 under Playwright, a free port (0) in a unit test. */
  readonly port: number;
}

/** The plan's price, ₹1,299 a month, as the design's placeholder (Q4). */
const planAmount = 129_900;
/** What Hosted Checkout takes as the first payment of a subscription that starts later: ₹5, refunded by itself (E63). */
const authorisation = 500;
/** How far ahead a subscription may start: less than 10 years (E64). */
const tenYears = 10 * 365 * 24 * 60 * 60;

/** The fields Create Subscription takes (E9, E39); any other is refused, in Razorpay's words. */
const creatable = new Set(["plan_id", "total_count", "quantity", "expire_by", "customer_notify", "notes", "start_at"]);

const refusal = (c: Context, description: string, status: 400 | 401 = 400) => c.json({ error: { code: "BAD_REQUEST_ERROR", description } }, status);
const noSuchId = (c: Context) => refusal(c, "The id provided does not exist");

const escaped = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** A page that posts `fields` to `action` at once, as Razorpay's own page does on the way back. */
const postingPage = (action: string, fields: Readonly<Record<string, string>>) =>
  `<!doctype html><title>Stand-in: returning</title><form method="post" action="${escaped(action)}">${Object.entries(fields)
    .map(([name, value]) => `<input type="hidden" name="${escaped(name)}" value="${escaped(value)}">`)
    .join("")}<button>Return</button></form><script>document.forms[0].submit()</script>`;

/** What the checkout page shows as the amount: "₹NaN" without the amount and the currency, as Razorpay's does (E3). */
const payableOf = ({ amount, currency }: Readonly<Record<string, string>>) => (amount !== undefined && currency === "INR" ? `₹${(Number(amount) / 100).toLocaleString("en-IN")}` : "₹NaN");

/** What a test sent to a control, each field taken only when it is of its type. */
async function controlOf(c: Context) {
  const sent: unknown = await c.req.json().catch(() => ({}));
  const field = (name: string): unknown => (typeof sent === "object" && sent !== null ? Reflect.get(sent, name) : undefined);
  const number = (name: string) => {
    const value = field(name);
    return typeof value === "number" ? value : undefined;
  };
  const flag = (name: string) => {
    const value = field(name);
    return typeof value === "boolean" ? value : undefined;
  };
  const type = field("type");
  const status = field("status");
  return { status: statuses.find((each) => each === status), start: number("start"), end: number("end"), settlesIn: number("settlesIn"), paid: flag("paid"), full: flag("full"), refused: flag("refused"), confirmed: flag("confirmed"), times: number("times"), retryAfter: field("retryAfter"), type: typeof type === "string" ? type : undefined };
}

export const signatureOf = (message: string, secret: string) => createHmac("sha256", secret).update(message).digest("hex");

export async function startRazorpayStandIn({ keyId, keySecret, planId, webhook, port }: StandInSettings) {
  const subscriptions = new Map<string, Subscription>();
  const invoices: Invoice[] = [];
  const payments = new Map<string, Payment>();
  const visits = new Map<string, Visit>();
  /** The bodies of Create Subscription, for a test that the server sent only what it should. */
  const created: unknown[] = [];
  /** Each API call, as its method and path, for a test that a route made none. */
  const calls: string[] = [];
  /** The renewal charges still settling, each with when it settles and how. */
  const unsettled: { readonly payment: Payment; readonly invoice: Invoice; readonly succeeds: boolean; readonly start: number; readonly end: number; readonly at: number }[] = [];
  /** The next API calls a test has answered 429, or not at all. */
  const trouble: { tooMany: number; retryAfter: string | undefined; silent: number } = { tooMany: 0, retryAfter: undefined, silent: 0 };
  /** The subscriptions whose next cancel is refused, as Razorpay refuses one in the seconds after a first payment (E57). */
  const busy = new Set<string>();
  /** Cancels a test holds back, each answered once the test lets it go: done, or refused. */
  const held = new Map<string, { readonly arrived: PromiseWithResolvers<void>; readonly release: PromiseWithResolvers<boolean> }>();
  let pages = "";

  const subscriptionOf = (id: string) => {
    const subscription = subscriptions.get(id);
    // Past its expire_by a subscription refuses payment at once, but reads `created` for some minutes more.
    if (subscription?.status === "created" && subscription.expireBy !== null && seconds() > subscription.expireBy + expiresAfter) subscription.status = "expired";
    return subscription;
  };
  const invoicesOf = (subscriptionId: string) => invoices.filter((invoice) => invoice.subscriptionId === subscriptionId).toReversed();

  const subscriptionShape = (s: Subscription) => ({
    id: s.id,
    entity: "subscription",
    plan_id: s.planId,
    // A card subscription has no customer (E14).
    customer_id: null,
    status: s.unconfirmed ? "created" : s.status,
    current_start: s.currentStart,
    current_end: s.currentEnd,
    ended_at: s.endedAt,
    quantity: 1,
    notes: Object.keys(s.notes).length === 0 ? [] : s.notes,
    charge_at: s.currentEnd,
    total_count: 1200,
    customer_notify: false,
    created_at: s.createdAt,
    expire_by: s.expireBy,
    // Null until paid unless set at creation; then the first payment's time (E63).
    start_at: s.startAt ?? s.currentStart,
    short_url: `${pages}subscriptions/${s.id}`,
    has_scheduled_changes: false,
  });
  /** The invoice as Razorpay reads it: a paid one of a subscription whose payment is not yet confirmed reads as issued, with no period. */
  const invoiceShape = (invoice: Invoice) => {
    const held = invoice.status === "paid" && subscriptions.get(invoice.subscriptionId)?.unconfirmed === true;
    const i = held ? { ...invoice, status: "issued", billingStart: null, billingEnd: null, paymentId: null, paidAt: null } : invoice;
    return {
      id: i.id,
      entity: "invoice",
      customer_id: null,
      order_id: i.orderId,
      subscription_id: i.subscriptionId,
      payment_id: i.paymentId,
      status: i.status,
      issued_at: i.createdAt,
      paid_at: i.paidAt,
      cancelled_at: null,
      amount: i.amount,
      amount_paid: i.status === "paid" ? i.amount : 0,
      amount_due: i.status === "paid" ? 0 : i.amount,
      currency: "INR",
      short_url: `${pages}invoices/${i.id}`,
      billing_start: i.billingStart,
      billing_end: i.billingEnd,
      type: "invoice",
      created_at: i.createdAt,
    };
  };
  const paymentShape = (p: Payment) => ({
    id: p.id,
    entity: "payment",
    amount: p.amount,
    currency: "INR",
    status: p.status,
    order_id: p.orderId,
    invoice_id: p.invoiceId,
    method: "card",
    amount_refunded: p.refundStatus === "full" ? p.amount : p.refundStatus === "partial" ? 100 : 0,
    refund_status: p.refundStatus,
    captured: p.status === "captured",
    created_at: p.createdAt,
  });
  const collection = (items: readonly unknown[]) => ({ entity: "collection", count: items.length, items });
  /** The page of `items` a list's `skip` and `count` ask for: 10 from the start unless they say otherwise. */
  const page = <T,>(c: Context, items: readonly T[]) => {
    const skip = Number(c.req.query("skip") ?? 0);
    return items.slice(skip, skip + Number(c.req.query("count") ?? 10));
  };

  function issueInvoice(subscription: Subscription, billingStart: number | null, billingEnd: number | null): Invoice {
    const invoice: Invoice = { id: newId("inv"), subscriptionId: subscription.id, orderId: newId("order"), status: "issued", billingStart, billingEnd, paymentId: null, paidAt: null, amount: planAmount, createdAt: seconds() };
    invoices.push(invoice);
    return invoice;
  }

  /** Ends a charge: a captured payment pays its invoice, with its period; a failed one leaves it issued. */
  function settled(payment: Payment, invoice: Invoice, succeeds: boolean, billingStart: number, billingEnd: number): void {
    payment.status = succeeds ? "captured" : "failed";
    if (succeeds) Object.assign(invoice, { status: "paid", paymentId: payment.id, paidAt: seconds(), billingStart, billingEnd });
  }

  /** Charges `invoice`, at once, or `created` until `settlesIn` seconds have passed, as a renewal's charge settles (E22). */
  function charge(invoice: Invoice, succeeds: boolean, start: number, end: number, settlesIn?: number): Payment {
    const payment: Payment = { id: newId("pay"), orderId: invoice.orderId, invoiceId: invoice.id, status: "created", refundStatus: null, amount: invoice.amount, createdAt: seconds() };
    payments.set(payment.id, payment);
    if (settlesIn === undefined) settled(payment, invoice, succeeds, start, end);
    else unsettled.push({ payment, invoice, succeeds, start, end, at: seconds() + settlesIn });
    return payment;
  }

  function settleDue(subscription?: string): void {
    for (const each of unsettled.filter(({ invoice, at }) => (subscription === undefined ? at <= seconds() : invoice.subscriptionId === subscription))) {
      unsettled.splice(unsettled.indexOf(each), 1);
      settled(each.payment, each.invoice, each.succeeds, each.start, each.end);
    }
  }

  /** Counts one read of a subscription still settling after its first payment; at the last it turns `active`, or `authenticated` for one that starts later. */
  function settle(subscription: Subscription): void {
    if (subscription.settlingReads === 0 || subscription.status !== "created" || (subscription.currentStart === null && !subscription.authorised)) return;
    subscription.settlingReads -= 1;
    if (subscription.settlingReads === 0) subscription.status = subscription.authorised ? "authenticated" : "active";
  }

  /** Whether the subscription's first payment may be taken now: it is unpaid and its link has not expired. */
  const payable = (subscription: Subscription | undefined): subscription is Subscription =>
    subscription?.status === "created" && (subscription.expireBy === null || seconds() <= subscription.expireBy);

  /** Whether it starts later: its first payment is then only the authorisation. */
  const startsLater = (subscription: Subscription) => subscription.startAt !== null && subscription.startAt > seconds();

  /** The amount Hosted Checkout expects for the subscription's first payment, in paise: the plan's, or the authorisation for one that starts later (E63). */
  const expectedAmount = (subscription: Subscription) => (startsLater(subscription) ? authorisation : planAmount);

  /**
   * The first payment of a subscription, as Hosted Checkout takes it: the subscription active from
   * now to midnight IST a month on, its first invoice paid for that period unless a test names
   * another, and the three signed fields Razorpay posts back.
   */
  function pay(subscription: Subscription, period: { readonly start?: number | undefined; readonly end?: number | undefined } = {}) {
    if (startsLater(subscription)) return authorise(subscription);
    const now = seconds();
    const end = monthOnAtMidnightIst(now);
    Object.assign(subscription, { status: subscription.settlingReads > 0 ? "created" : "active", currentStart: now, currentEnd: end });
    const invoice = invoicesOf(subscription.id).find(({ status }) => status === "issued") ?? issueInvoice(subscription, null, null);
    const payment = charge(invoice, true, period.start ?? now, period.end ?? end);
    return { razorpay_payment_id: payment.id, razorpay_subscription_id: subscription.id, razorpay_signature: signatureOf(`${payment.id}|${subscription.id}`, keySecret) };
  }

  /**
   * The first payment of a subscription that starts later: a ₹5 authorisation, never captured and
   * refunded by itself, so no invoice is issued or paid; the subscription is `authenticated` until it
   * first charges (E63). The three signed fields, as for any first payment.
   */
  function authorise(subscription: Subscription) {
    subscription.status = subscription.settlingReads > 0 ? "created" : "authenticated";
    subscription.authorised = true;
    const paymentId = newId("pay");
    return { razorpay_payment_id: paymentId, razorpay_subscription_id: subscription.id, razorpay_signature: signatureOf(`${paymentId}|${subscription.id}`, keySecret) };
  }

  /** The unsigned fields of a first payment that failed, naming no subscription (E6). */
  const failure = (description: string, metadata: object) => ({
    "error[code]": "BAD_REQUEST_ERROR",
    "error[description]": description,
    "error[source]": "gateway",
    "error[step]": "payment_authorization",
    "error[reason]": "payment_failed",
    "error[metadata]": JSON.stringify(metadata),
  });

  /** A first payment the bank refused: the subscription stays `created`, and the fields Razorpay posts back are unsigned and name no subscription (E6). */
  function fail(subscription: Subscription) {
    const invoice = invoicesOf(subscription.id).find(({ status }) => status === "issued") ?? issueInvoice(subscription, null, null);
    const payment = charge(invoice, false, 0, 0);
    return failure("Payment failed", { payment_id: payment.id, order_id: payment.orderId });
  }

  /** A form whose amount is not the one expected, as the plan's for a subscription that starts later: refused when the person pays (E63). */
  const tampered = () => failure("The amount does not match with the expected amount for the transaction. It might have been tampered.", {});

  const app = new Hono();

  // The API: Basic authentication with the key, and the trouble a test asked for.
  app.use("/v1/*", async (c, next) => {
    if (c.req.path === "/v1/checkout/embedded") return next();
    if (c.req.header("Authorization") !== `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`) return refusal(c, "Authentication failed", 401);
    calls.push(`${c.req.method} ${c.req.path}`);
    settleDue();
    if (trouble.silent > 0) {
      trouble.silent -= 1;
      // Answers only after the caller's 10-second limit has ended the call.
      await new Promise((resolve) => setTimeout(resolve, 11_000));
      return c.body(null, 504);
    }
    if (trouble.tooMany > 0) {
      trouble.tooMany -= 1;
      return c.json({ error: { code: "BAD_REQUEST_ERROR", description: "Too many requests" } }, 429, trouble.retryAfter === undefined ? {} : { "Retry-After": trouble.retryAfter });
    }
    return next();
  });

  app.get("/v1/plans/:id", (c) => (c.req.param("id") === planId ? c.json({ id: planId, entity: "plan", period: "monthly", interval: 1, item: { amount: planAmount, currency: "INR" } }) : noSuchId(c)));

  app.post("/v1/subscriptions", async (c) => {
    const body: unknown = await c.req.json().catch(() => ({}));
    const fields = typeof body === "object" && body !== null ? Object.entries(body) : [];
    const unknown = fields.find(([name]) => !creatable.has(name));
    if (unknown !== undefined) return refusal(c, `${unknown[0]} is/are not required and should not be sent`);
    const field = new Map(fields);
    if (field.get("plan_id") !== planId) return noSuchId(c);
    const startAt = field.get("start_at");
    if (typeof startAt === "number" && startAt >= seconds() + tenYears) return refusal(c, "start_at must be less than 10 year/s from now.");
    created.push(body);
    const notes = field.get("notes");
    const expireBy = field.get("expire_by");
    const subscription: Subscription = {
      id: newId("sub"),
      planId,
      status: "created",
      expireBy: typeof expireBy === "number" ? expireBy : null,
      notes: typeof notes === "object" && notes !== null ? Object.fromEntries(Object.entries(notes)) : {},
      createdAt: seconds(),
      currentStart: null,
      currentEnd: null,
      endedAt: null,
      methodUpdates: 0,
      methodPays: false,
      unconfirmed: false,
      settlingReads: 0,
      startAt: typeof startAt === "number" ? startAt : null,
      authorised: false,
    };
    subscriptions.set(subscription.id, subscription);
    // Its first invoice is issued at once, with no period until it is paid (E12); one that starts later has none until it does (E63).
    if (subscription.startAt === null) issueInvoice(subscription, null, null);
    return c.json(subscriptionShape(subscription));
  });
  // Subscriptions are listed by plan; a customer or a note is refused as a filter (E15).
  app.get("/v1/subscriptions", (c) => {
    const refused = Object.keys(c.req.query()).map((name) => name.replace(/^notes.*$/, "notes")).find((name) => name === "customer_id" || name === "notes");
    if (refused !== undefined) return refusal(c, `${refused} is/are not required and should not be sent`);
    const plan = c.req.query("plan_id");
    const listed = [...subscriptions.keys()].flatMap((id) => subscriptionOf(id) ?? []).filter((s) => plan === undefined || s.planId === plan);
    return c.json(collection(page(c, listed.toReversed()).map(subscriptionShape)));
  });
  app.get("/v1/subscriptions/:id", (c) => {
    const subscription = subscriptionOf(c.req.param("id"));
    if (subscription === undefined) return noSuchId(c);
    const shape = subscriptionShape(subscription);
    settle(subscription);
    return c.json(shape);
  });
  app.post("/v1/subscriptions/:id/cancel", async (c) => {
    const subscription = subscriptionOf(c.req.param("id"));
    if (subscription === undefined) return noSuchId(c);
    const holding = held.get(subscription.id);
    if (holding !== undefined) {
      holding.arrived.resolve();
      const refused = await holding.release.promise;
      held.delete(subscription.id);
      if (refused) busy.add(subscription.id);
    }
    const body: unknown = await c.req.json().catch(() => ({}));
    const atCycleEnd: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "cancel_at_cycle_end") : undefined;
    // Answered 200, and nothing readable changes (E17).
    if (atCycleEnd === true || atCycleEnd === 1) return c.json(subscriptionShape(subscription));
    if (["cancelled", "completed", "expired"].includes(subscription.status)) return refusal(c, `Subscription is not cancellable in ${subscription.status} status.`);
    if (busy.delete(subscription.id)) return refusal(c, "Request failed because another subscription operation is in progress");
    Object.assign(subscription, { status: "cancelled", endedAt: seconds() });
    return c.json(subscriptionShape(subscription));
  });

  app.get("/v1/invoices", (c) => {
    const subscription = c.req.query("subscription_id");
    if (subscription === undefined) return refusal(c, "The subscription id field is required.");
    return c.json(collection(page(c, invoicesOf(subscription)).map(invoiceShape)));
  });
  app.get("/v1/invoices/:id", (c) => {
    const invoice = invoices.find(({ id }) => id === c.req.param("id"));
    return invoice === undefined ? noSuchId(c) : c.json(invoiceShape(invoice));
  });
  // An issued invoice can be cancelled; a paid one cannot (E19).
  app.post("/v1/invoices/:id/cancel", (c) => {
    const invoice = invoices.find(({ id }) => id === c.req.param("id"));
    if (invoice === undefined) return noSuchId(c);
    if (invoice.status !== "issued") return refusal(c, `Operation not allowed for Invoice in ${invoice.status} status.`);
    invoice.status = "cancelled";
    return c.json(invoiceShape(invoice));
  });
  app.get("/v1/payments/:id", (c) => {
    const payment = payments.get(c.req.param("id"));
    return payment === undefined ? noSuchId(c) : c.json(paymentShape(payment));
  });
  app.get("/v1/orders/:id/payments", (c) => c.json(collection([...payments.values()].filter(({ orderId }) => orderId === c.req.param("id")).map(paymentShape))));

  // Hosted Checkout: a form posted from the hand-off page, which Razorpay's page shows with the amount it was sent.
  app.post("/v1/checkout/embedded", async (c) => {
    const posted = await c.req.parseBody();
    const fields: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(posted).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : [])));
    const id = newId("visit");
    visits.set(id, { fields, paying: fields.key_id === keyId ? fields.subscription_id : undefined });
    const button = (action: string, label: string) => `<form method="post" action="/checkout/${id}/${action}"><button>${label}</button></form>`;
    return c.html(
      `<!doctype html><title>Stand-in checkout</title><h1>${escaped(fields.name ?? "")}</h1><p>${escaped(fields.description ?? "")}</p><p>Amount payable is ${payableOf(fields)}</p>${button("pay", "Pay")}${button("fail", "Fail")}${button("cancel", "Cancel Payment")}`,
    );
  });
  /** The fields of the visit a button of the checkout page names, and the subscription it pays. */
  const visitOf = (id: string) => {
    const visit = visits.get(id);
    return { fields: visit?.fields, subscription: subscriptionOf(visit?.paying ?? "") };
  };
  // A subscription past its expire_by refuses payment with no more than this (E29).
  const wentWrong = (c: Context) => c.html("<!doctype html><title>Stand-in checkout</title><p>Something went wrong</p>", 400);
  app.post("/checkout/:visit/pay", (c) => {
    const { fields, subscription } = visitOf(c.req.param("visit"));
    if (fields?.callback_url === undefined || !payable(subscription)) return wentWrong(c);
    return c.html(postingPage(fields.callback_url, Number(fields.amount) === expectedAmount(subscription) ? pay(subscription) : tampered()));
  });
  app.post("/checkout/:visit/fail", (c) => {
    const { fields, subscription } = visitOf(c.req.param("visit"));
    if (fields?.callback_url === undefined || !payable(subscription)) return wentWrong(c);
    return c.html(postingPage(fields.callback_url, fail(subscription)));
  });
  // "Cancel Payment" goes to `cancel_url` by GET, with nothing added (E7).
  app.post("/checkout/:visit/cancel", (c) => {
    const cancelUrl = visitOf(c.req.param("visit")).fields?.cancel_url;
    return cancelUrl === undefined ? wentWrong(c) : c.redirect(cancelUrl, 303);
  });

  // The subscription's own page, its `short_url`: it never sends the person back (E9).
  app.get("/subscriptions/:id", (c) => {
    const subscription = subscriptionOf(c.req.param("id"));
    if (subscription === undefined) return c.text("No such subscription", 404);
    const live = ["authenticated", "active", "pending", "halted", "paused"].includes(subscription.status);
    return c.html(
      `<!doctype html><title>Stand-in subscription</title><h1>Stand-in subscription</h1><p>Your subscription is ${escaped(subscription.status)}</p>${
        live ? `<form method="post" action="/subscriptions/${subscription.id}/payment-method"><button>Update Payment Method</button></form>` : ""
      }`,
    );
  });
  // An invoice's own page, its `short_url`: the invoice, readable with no sign-in, and a download (E65).
  app.get("/invoices/:id", (c) => {
    const invoice = invoices.find(({ id }) => id === c.req.param("id"));
    if (invoice === undefined) return c.text("No such invoice", 404);
    return c.html(
      `<!doctype html><title>Stand-in invoice</title><h1>Stand-in invoice</h1><p>Invoice ID: ${escaped(invoice.id)}</p><p>Amount paid ₹${(invoice.status === "paid" ? invoice.amount / 100 : 0).toLocaleString("en-IN")}</p><a href="#download">Download Invoice</a>`,
    );
  });
  // "Update Payment Method" takes a ₹5 authorisation (E21), and pays the newest unpaid invoice if a test asked.
  app.post("/subscriptions/:id/payment-method", (c) => {
    const subscription = subscriptionOf(c.req.param("id"));
    if (subscription === undefined) return c.text("No such subscription", 404);
    subscription.methodUpdates += 1;
    const [newest] = invoicesOf(subscription.id);
    if (subscription.methodPays && newest?.status === "issued" && newest.billingStart !== null && newest.billingEnd !== null) charge(newest, true, newest.billingStart, newest.billingEnd);
    return c.html("<!doctype html><title>Stand-in subscription</title><p>Your payment method is updated.</p>");
  });

  // The tests' controls.
  const controlled = (c: Context) => subscriptionOf(c.req.param("id") ?? "");
  // Pays or fails a subscription's first payment as the checkout page would, and answers the fields Razorpay would post back.
  app.post("/test/subscriptions/:id/pay", async (c) => {
    const subscription = controlled(c);
    if (!payable(subscription)) return c.text("Not payable", 400);
    const { start, end } = await controlOf(c);
    return c.json(pay(subscription, { start, end }));
  });
  app.post("/test/subscriptions/:id/fail", (c) => {
    const subscription = controlled(c);
    return payable(subscription) ? c.json(fail(subscription)) : c.text("Not payable", 400);
  });
  // A renewal: a new invoice for the period from `start` to `end`, charged with success or failure,
  // at once or after `settlesIn` seconds. The subscription's own dates move on either way (E13).
  app.post("/test/subscriptions/:id/renew", async (c) => {
    const subscription = controlled(c);
    const { start, end, paid, settlesIn } = await controlOf(c);
    if (subscription === undefined || start === undefined || end === undefined || paid === undefined) return c.text("A renewal needs a subscription, start, end and paid", 400);
    Object.assign(subscription, { currentStart: start, currentEnd: end });
    const invoice = issueInvoice(subscription, start, end);
    charge(invoice, paid, start, end, settlesIn);
    return c.json({ invoice: invoice.id });
  });
  // An invoice for the next period, issued with its dates before it is charged (E13).
  app.post("/test/subscriptions/:id/issue", async (c) => {
    const subscription = controlled(c);
    const { start, end } = await controlOf(c);
    if (subscription === undefined || start === undefined || end === undefined) return c.text("An invoice needs a subscription, start and end", 400);
    return c.json({ invoice: issueInvoice(subscription, start, end).id });
  });
  // Has the subscription's next cancel refused, as in the seconds after its first payment (E57).
  app.post("/test/subscriptions/:id/refuse-cancel", (c) => {
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    busy.add(subscription.id);
    return c.body(null, 204);
  });
  // Holds the subscription's next cancel until a test lets it go, done or refused; answered once it has arrived.
  app.post("/test/subscriptions/:id/hold-cancel", (c) => {
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    held.set(subscription.id, { arrived: Promise.withResolvers<void>(), release: Promise.withResolvers<boolean>() });
    return c.body(null, 204);
  });
  // Waits until the held cancel has arrived, then lets it go: refused when `refused` is true, as Razorpay refuses one in the seconds after a first payment (E57).
  app.post("/test/subscriptions/:id/release-cancel", async (c) => {
    const holding = held.get(c.req.param("id"));
    if (holding === undefined) return c.text("No cancel is held", 400);
    const { refused } = await controlOf(c);
    await holding.arrived.promise;
    holding.release.resolve(refused === true);
    return c.body(null, 204);
  });
  app.get("/test/subscriptions/:id/invoices", (c) => c.json(invoicesOf(c.req.param("id")).map(({ id }) => id)));
  app.post("/test/subscriptions/:id/settle", (c) => {
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    settleDue(subscription.id);
    return c.body(null, 204);
  });
  // Refunds the payment of the subscription's newest paid invoice, fully or in part; the invoice stays paid (E16).
  app.post("/test/subscriptions/:id/refund", async (c) => {
    const subscription = controlled(c);
    const { full } = await controlOf(c);
    const paid = subscription === undefined ? undefined : invoicesOf(subscription.id).find(({ status }) => status === "paid");
    const payment = paid?.paymentId === null || paid === undefined ? undefined : payments.get(paid.paymentId);
    if (payment === undefined) return c.text("Nothing paid to refund", 400);
    payment.refundStatus = full === false ? "partial" : "full";
    return c.body(null, 204);
  });
  // Has the subscription, once paid, read `created` for the next `times` reads, as Razorpay's do for a few seconds after the first payment (E57).
  app.post("/test/subscriptions/:id/settling", async (c) => {
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    subscription.settlingReads = (await controlOf(c)).times ?? 1;
    return c.body(null, 204);
  });
  // Sets the subscription's status, as Razorpay's test mode cannot: `authenticated`, `pending`, `halted` and the rest.
  app.post("/test/subscriptions/:id/status", async (c) => {
    const subscription = controlled(c);
    const { status } = await controlOf(c);
    if (subscription === undefined || status === undefined) return c.text("A status needs a subscription and a status", 400);
    subscription.status = status;
    return c.body(null, 204);
  });
  // Has "Update Payment Method" on the subscription's page pay its newest unpaid invoice too.
  app.post("/test/subscriptions/:id/method-pays", (c) => {
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    subscription.methodPays = true;
    return c.body(null, 204);
  });
  // Holds back Razorpay's confirmation of the subscription's first payment (`confirmed` false), or gives it (true).
  // Only the API's reads change; the checkout page and the subscription's page still see the payment.
  app.post("/test/subscriptions/:id/unconfirmed", async (c) => {
    const subscription = controlled(c);
    const { confirmed } = await controlOf(c);
    if (subscription === undefined || confirmed === undefined) return c.text("A confirmation needs a subscription and confirmed", 400);
    subscription.unconfirmed = !confirmed;
    return c.body(null, 204);
  });
  app.get("/test/subscriptions/:id", (c) => {
    settleDue();
    const subscription = controlled(c);
    if (subscription === undefined) return c.text("No such subscription", 404);
    return c.json({ status: subscription.status, methodUpdates: subscription.methodUpdates, invoices: invoicesOf(subscription.id).map(({ status }) => status), authorised: subscription.authorised });
  });
  // The next `times` API calls are answered 429, with `retryAfter` as the header when it is text.
  app.post("/test/too-many", async (c) => {
    const { times, retryAfter } = await controlOf(c);
    Object.assign(trouble, { tooMany: times ?? 1, retryAfter: typeof retryAfter === "string" ? retryAfter : undefined });
    return c.body(null, 204);
  });
  // The next `times` API calls are never answered.
  app.post("/test/silent", async (c) => {
    trouble.silent = (await controlOf(c)).times ?? 1;
    return c.body(null, 204);
  });
  app.get("/test/created", (c) => c.json(created));
  app.get("/test/calls", (c) => c.json(calls));

  /** The newest invoice of the subscription, and its newest payment, paid or not. */
  function newestOf(subscription: Subscription) {
    const [invoice] = invoicesOf(subscription.id);
    return { invoice, payment: [...payments.values()].findLast(({ invoiceId }) => invoiceId === invoice?.id) };
  }

  /** The entity an event's payload carries for `kind`, for the subscription (E56). */
  function entityFor(kind: string, subscription: Subscription): object {
    const { invoice, payment } = newestOf(subscription);
    const entities = new Map<string, () => object | undefined>([
      ["subscription", () => subscriptionShape(subscription)],
      ["invoice", () => (invoice === undefined ? undefined : invoiceShape(invoice))],
      ["payment", () => (payment === undefined ? undefined : paymentShape(payment))],
      ["refund", () => (payment === undefined ? undefined : { id: newId("rfnd"), entity: "refund", payment_id: payment.id, amount: payment.amount, currency: "INR", status: "processed" })],
    ]);
    return entities.get(kind)?.() ?? {};
  }

  /** An event of `type` about `subscription`, as Razorpay's body for it. */
  function eventAbout(type: string, subscription: Subscription) {
    const kind = type.split(".")[0] ?? "other";
    return JSON.stringify({ entity: "event", account_id: "acc_StandIn0000000", event: type, contains: [kind], payload: { [kind]: { entity: entityFor(kind, subscription) } }, created_at: seconds() });
  }

  // A signed event of `type` about the subscription: answered as its body and signature, and sent to the server's webhook when one is set.
  app.post("/test/subscriptions/:id/events", async (c) => {
    const subscription = controlled(c);
    const { type } = await controlOf(c);
    if (subscription === undefined || type === undefined) return c.text("An event needs a subscription and a type", 400);
    const body = eventAbout(type, subscription);
    if (webhook === undefined) return c.json({ body });
    const answer = await fetch(webhook.url, { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": signatureOf(body, webhook.secret) }, body });
    return c.json({ body, status: answer.status });
  });

  const listening = await listen(app, port);
  // Its pages, under another site's name than the app's `127.0.0.1`.
  pages = listening.origin.replace("//127.0.0.1:", "//localhost:");
  return { base: listening.origin, pages, close: listening.close };
}

/** The fields Razorpay posts back after a first payment: signed, or a failure's. */
type Returned = Readonly<Record<string, string>>;

/** The stand-in's controls at `base`, for a test in any process. */
export function razorpayControls(base: string) {
  const send = async (method: string, path: string, body?: object) => {
    const answer = await fetch(new URL(`test/${path}`, base), { method, headers: { "Content-Type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    if (!answer.ok) throw new Error(`The Razorpay stand-in answered ${answer.status} to ${method} ${path}`);
    return answer;
  };
  const json = async (method: string, path: string, body?: object): Promise<unknown> => (await send(method, path, body)).json();
  const fields = async (method: string, path: string, body?: object): Promise<Returned> => {
    const read = await json(method, path, body);
    return typeof read === "object" && read !== null ? Object.fromEntries(Object.entries(read).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : []))) : {};
  };
  return {
    /** Pays the subscription's first payment, for the period from `start` to `end` when given: the fields Razorpay posts back. */
    pay: (subscription: string, period: { readonly start?: number; readonly end?: number } = {}) => fields("POST", `subscriptions/${subscription}/pay`, period),
    /** Fails the subscription's first payment: the unsigned fields Razorpay posts back. */
    fail: (subscription: string) => fields("POST", `subscriptions/${subscription}/fail`),
    /** A renewal of the subscription for the period from `start` to `end`, paid or failed, at once or after `settlesIn` seconds. */
    renew: (subscription: string, renewal: { readonly start: number; readonly end: number; readonly paid: boolean; readonly settlesIn?: number }) => send("POST", `subscriptions/${subscription}/renew`, renewal),
    settle: (subscription: string) => send("POST", `subscriptions/${subscription}/settle`),
    /** Issues an invoice for the period from `start` to `end`, not charged. */
    issue: (subscription: string, period: { readonly start: number; readonly end: number }) => send("POST", `subscriptions/${subscription}/issue`, period),
    /** Holds the subscription's next cancel until `releaseCancel`. */
    holdCancel: (subscription: string) => send("POST", `subscriptions/${subscription}/hold-cancel`),
    /** Lets a held cancel go once it has arrived: done, or refused as in the seconds after a first payment. */
    releaseCancel: (subscription: string, outcome: "done" | "refused") => send("POST", `subscriptions/${subscription}/release-cancel`, { refused: outcome === "refused" }),
    /** Has the subscription's next cancel refused, as Razorpay refuses one in the seconds after a first payment. */
    refuseCancel: (subscription: string) => send("POST", `subscriptions/${subscription}/refuse-cancel`),
    /** The ids of the subscription's invoices, newest first. */
    invoices: async (subscription: string): Promise<readonly string[]> => {
      const read = await json("GET", `subscriptions/${subscription}/invoices`);
      return Array.isArray(read) ? read.filter((id) => typeof id === "string") : [];
    },
    /** Has the subscription, once paid, read `created` for its next `times` reads (E57). */
    settling: (subscription: string, times: number) => send("POST", `subscriptions/${subscription}/settling`, { times }),
    setStatus: (subscription: string, status: SubscriptionStatus) => send("POST", `subscriptions/${subscription}/status`, { status }),
    /** Has "Update Payment Method" on the subscription's page pay its newest unpaid invoice too. */
    methodPays: (subscription: string) => send("POST", `subscriptions/${subscription}/method-pays`),
    /** Has Razorpay hold back its confirmation of the subscription's first payment (`confirmed` false), or give it (true). */
    confirmed: (subscription: string, confirmed: boolean) => send("POST", `subscriptions/${subscription}/unconfirmed`, { confirmed }),
    /** Refunds the subscription's newest paid invoice, fully unless `full` is false. */
    refund: (subscription: string, full = true) => send("POST", `subscriptions/${subscription}/refund`, { full }),
    /** The subscription's status, its invoices' statuses newest first, how often its payment method was updated, and whether a ₹5 authorisation was taken for it. */
    subscription: (subscription: string) => json("GET", `subscriptions/${subscription}`),
    /** Has the next `times` API calls answered 429, with `retryAfter` as the header if given. */
    tooMany: (times: number, retryAfter?: string) => send("POST", "too-many", { times, retryAfter }),
    /** Has the next `times` API calls never answered. */
    silent: (times: number) => send("POST", "silent", { times }),
    /** The bodies of every Create Subscription so far. */
    created: () => json("GET", "created"),
    /** Every API call so far, as "METHOD path". */
    calls: async (): Promise<readonly string[]> => {
      const read = await json("GET", "calls");
      return Array.isArray(read) ? read.filter((call) => typeof call === "string") : [];
    },
    /** A signed event of `type` about the subscription: its body, and the server's status when the stand-in has a webhook to send it to. */
    event: async (subscription: string, type: string): Promise<{ readonly body: string; readonly status: number | undefined }> => {
      const read = await json("POST", `subscriptions/${subscription}/events`, { type });
      const body: unknown = typeof read === "object" && read !== null ? Reflect.get(read, "body") : undefined;
      const status: unknown = typeof read === "object" && read !== null ? Reflect.get(read, "status") : undefined;
      return { body: typeof body === "string" ? body : "", status: typeof status === "number" ? status : undefined };
    },
  };
}
