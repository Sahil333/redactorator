import { createHmac, timingSafeEqual } from "node:crypto";
import type { RazorpayAccess } from "./config";

// The only file that speaks Razorpay's API (docs/designs/payments-razorpay.md, Technical Plan,
// sections 3 and 10): its addresses, field names and signatures. Every call is a plain HTTPS request
// with the key id and secret; every answer read is checked here and given back as a narrow type.

/** Razorpay's own API address, when no other is set. */
const razorpayApi = "https://api.razorpay.com";
/** Where the hand-off page's form posts: Razorpay's Hosted Checkout. */
export const razorpayCheckout = "https://api.razorpay.com/v1/checkout/embedded";

/** No answer from Razorpay that the server can use: a time-out, a network failure, a 5xx, a third 429, or an answer it cannot read. */
export class RazorpayUnavailable extends Error {}

/** Razorpay answered, and refused: a 4xx other than 429, with its own words. */
export class RazorpayRefused extends Error {
  constructor(readonly status: number, readonly description: string) {
    super(`Razorpay refused (${status}): ${description}`);
  }
}

const subscriptionStatuses = ["created", "authenticated", "active", "pending", "halted", "paused", "cancelled", "completed", "expired"] as const;
export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

/** Statuses in which a subscription can still charge. */
const liveStatuses: readonly SubscriptionStatus[] = ["authenticated", "active", "pending", "halted", "paused"];
export const isLive = (status: SubscriptionStatus): boolean => liveStatuses.includes(status);

/** Statuses a subscription never leaves. */
const finalStatuses: readonly SubscriptionStatus[] = ["cancelled", "completed", "expired"];
export const isFinal = (status: SubscriptionStatus): boolean => finalStatuses.includes(status);

export const isSubscriptionStatus = (value: unknown): value is SubscriptionStatus => subscriptionStatuses.some((status) => status === value);

export interface Subscription {
  readonly id: string;
  readonly planId: string;
  readonly status: SubscriptionStatus;
  readonly expireBy: number | undefined;
  /** `notes.account`: the account the server made it for. */
  readonly account: string | undefined;
  /** Razorpay's page for the subscription; never stored, since it shows the person's details. */
  readonly shortUrl: string;
  /** When it first charges: later than now for one made to start when paid time already bought ends (Q6). */
  readonly startAt: number | undefined;
  /** When Razorpay made it. */
  readonly createdAt: number;
}

const invoiceStatuses = ["draft", "issued", "partially_paid", "paid", "cancelled", "expired", "deleted"] as const;

export interface Invoice {
  readonly id: string;
  readonly status: (typeof invoiceStatuses)[number];
  readonly subscriptionId: string | undefined;
  readonly paymentId: string | undefined;
  readonly orderId: string | undefined;
  readonly billingStart: number | undefined;
  readonly billingEnd: number | undefined;
  readonly paidAt: number | undefined;
  readonly amountPaid: number;
  readonly currency: string;
  readonly createdAt: number;
  /** Razorpay's page for the invoice, which shows it and offers a download (E65); never stored. */
  readonly shortUrl: string | undefined;
}

const paymentStatuses = ["created", "authorized", "captured", "refunded", "failed"] as const;

interface Payment {
  readonly status: (typeof paymentStatuses)[number];
  readonly fullyRefunded: boolean;
  readonly invoiceId: string | undefined;
}

export interface Plan {
  /** In the currency's smallest unit: paise for rupees. */
  readonly amount: number;
  readonly currency: string;
}

/** What a body says about one field, read without trusting its shape. */
type Read = (name: string) => unknown;

function readerOf(value: unknown): Read {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new RazorpayUnavailable("Razorpay's answer is not an object");
  return (name) => Reflect.get(value, name);
}

function text(read: Read, name: string): string {
  const value = read(name);
  if (typeof value !== "string" || value === "") throw new RazorpayUnavailable(`Razorpay's answer has no ${name}`);
  return value;
}

function optionalText(read: Read, name: string): string | undefined {
  const value = read(name);
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value !== "string") throw new RazorpayUnavailable(`Razorpay's ${name} is not text`);
  return value;
}

function count(read: Read, name: string): number {
  const value = read(name);
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new RazorpayUnavailable(`Razorpay's ${name} is not a whole number`);
  return value;
}

function optionalCount(read: Read, name: string): number | undefined {
  const value = read(name);
  return value === null || value === undefined ? undefined : count(read, name);
}

function oneOf<T extends string>(read: Read, name: string, words: readonly T[]): T {
  const value = read(name);
  const word = words.find((each) => each === value);
  if (word === undefined) throw new RazorpayUnavailable(`Razorpay's ${name} is not one the server knows`);
  return word;
}

function subscriptionOf(value: unknown): Subscription {
  const read = readerOf(value);
  const notes = read("notes");
  // Razorpay gives an empty list, not an object, for no notes.
  const account: unknown = typeof notes === "object" && notes !== null && !Array.isArray(notes) ? Reflect.get(notes, "account") : undefined;
  return {
    id: text(read, "id"),
    planId: text(read, "plan_id"),
    status: oneOf(read, "status", subscriptionStatuses),
    expireBy: optionalCount(read, "expire_by"),
    account: typeof account === "string" ? account : undefined,
    shortUrl: text(read, "short_url"),
    startAt: optionalCount(read, "start_at"),
    createdAt: count(read, "created_at"),
  };
}

function invoiceOf(value: unknown): Invoice {
  const read = readerOf(value);
  return {
    id: text(read, "id"),
    status: oneOf(read, "status", invoiceStatuses),
    subscriptionId: optionalText(read, "subscription_id"),
    paymentId: optionalText(read, "payment_id"),
    orderId: optionalText(read, "order_id"),
    billingStart: optionalCount(read, "billing_start"),
    billingEnd: optionalCount(read, "billing_end"),
    paidAt: optionalCount(read, "paid_at"),
    amountPaid: count(read, "amount_paid"),
    currency: text(read, "currency"),
    createdAt: count(read, "created_at"),
    shortUrl: optionalText(read, "short_url"),
  };
}

function paymentOf(value: unknown): Payment {
  const read = readerOf(value);
  return { status: oneOf(read, "status", paymentStatuses), fullyRefunded: read("refund_status") === "full", invoiceId: optionalText(read, "invoice_id") };
}

function planOf(value: unknown): Plan {
  const item = readerOf(readerOf(value)("item"));
  return { amount: count(item, "amount"), currency: text(item, "currency") };
}

/** The items of a collection answer. */
function itemsOf(value: unknown): readonly unknown[] {
  const items = readerOf(value)("items");
  if (!Array.isArray(items)) throw new RazorpayUnavailable("Razorpay's list has no items");
  return items;
}

/** The longest a call waits for an answer. */
const callLimitMs = 10_000;
/** How many times a call is sent again after a 429. */
const retriesAfter429 = 2;
/** The wait after a 429 when Razorpay names none, and the longest wait the server accepts. */
const defaultRetryAfter = 2;
const longestRetryAfter = 10;
/** The most items Razorpay gives in one page of a list. */
const pageSize = 100;

/** The seconds a 429's `Retry-After` asks for, in whole seconds, within the limits above. */
function retryAfterOf(header: string | null): number {
  if (header === null || !/^\d+$/.test(header.trim())) return defaultRetryAfter;
  return Math.min(Number(header.trim()), longestRetryAfter);
}

const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Razorpay's own words for a refusal: `error.description`. */
function descriptionOf(read: unknown): string {
  const error: unknown = typeof read === "object" && read !== null ? Reflect.get(read, "error") : undefined;
  const description: unknown = typeof error === "object" && error !== null ? Reflect.get(error, "description") : undefined;
  return typeof description === "string" ? description : "no description";
}

/** The JSON body of an answer to `call` that is not a 429; a refusal, in Razorpay's words, or no answer for a 5xx or a body that is not JSON. */
async function bodyOf(answer: Response, call: string): Promise<unknown> {
  if (answer.status >= 500) {
    await answer.body?.cancel();
    throw new RazorpayUnavailable(`Razorpay answered ${answer.status} to ${call}`);
  }
  let read: unknown;
  try {
    read = await answer.json();
  } catch {
    throw new RazorpayUnavailable(`Razorpay's answer to ${call} is not JSON`);
  }
  if (answer.ok) return read;
  throw new RazorpayRefused(answer.status, descriptionOf(read));
}

/** What the server sends Razorpay to create a subscription; nothing about a person but the random account id. */
export interface NewSubscription {
  readonly planId: string;
  readonly accountId: string;
  readonly expireBy: number;
  /** When it first charges, if not at once: for a person whose paid time has not yet ended (Q6). */
  readonly startAt?: number;
}

/**
 * What Hosted Checkout takes for a subscription that starts later: a ₹5 authorisation, which
 * Razorpay refunds by itself. It refuses the plan's amount for one ("The amount does not match with
 * the expected amount for the transaction"), for cards and UPI alike (E63).
 */
export const authorisationAmount = 500;

/** A Razorpay client for the key in `access`, at Razorpay's own address or at `apiBase`. */
export function razorpayClient({ keyId, keySecret, apiBase }: RazorpayAccess) {
  const base = apiBase?.origin ?? razorpayApi;
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;

  /** One sending of a call: Razorpay's answer, whatever its status. */
  async function send(method: "GET" | "POST", path: string, body: object | undefined): Promise<Response> {
    try {
      return await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: authorization, ...(body !== undefined && { "Content-Type": "application/json" }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(callLimitMs),
      });
    } catch {
      throw new RazorpayUnavailable(`No answer from Razorpay to ${method} ${path}`);
    }
  }

  /** One call, sent again after a 429 as Razorpay asks; the answer's JSON body. */
  async function request(method: "GET" | "POST", path: string, body?: object): Promise<unknown> {
    for (let retries = 0; ; retries += 1) {
      const answer = await send(method, path, body);
      if (answer.status !== 429) return bodyOf(answer, `${method} ${path}`);
      await answer.body?.cancel();
      if (retries === retriesAfter429) throw new RazorpayUnavailable(`Razorpay answered 429 to ${method} ${path}`);
      await pause(retryAfterOf(answer.headers.get("Retry-After")));
    }
  }

  /** Every item of a list, a page at a time. */
  async function all(path: string): Promise<readonly unknown[]> {
    const items: unknown[] = [];
    for (;;) {
      const page = itemsOf(await request("GET", `${path}&count=${pageSize}&skip=${items.length}`));
      items.push(...page);
      if (page.length < pageSize) return items;
    }
  }

  return {
    /** Creates a subscription to the plan, for a hundred years of months, which Razorpay will not notify the person of. */
    createSubscription: async ({ planId, accountId, expireBy, startAt }: NewSubscription) =>
      subscriptionOf(
        await request("POST", "/v1/subscriptions", {
          plan_id: planId,
          total_count: 1200,
          quantity: 1,
          expire_by: expireBy,
          customer_notify: false,
          notes: { account: accountId },
          ...(startAt !== undefined && { start_at: startAt }),
        }),
      ),
    /**
     * Every subscription of the plan, whoever made it: the only way to list subscriptions, since Razorpay refuses a filter by customer or note (E15).
     */
    subscriptionsOfPlan: async (planId: string) => (await all(`/v1/subscriptions?plan_id=${encodeURIComponent(planId)}`)).map(subscriptionOf),
    subscription: async (subscriptionId: string) => subscriptionOf(await request("GET", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`)),
    /** Every invoice of the subscription. */
    invoicesOf: async (subscriptionId: string) => (await all(`/v1/invoices?subscription_id=${encodeURIComponent(subscriptionId)}`)).map(invoiceOf),
    invoice: async (invoiceId: string) => invoiceOf(await request("GET", `/v1/invoices/${encodeURIComponent(invoiceId)}`)),
    payment: async (paymentId: string) => paymentOf(await request("GET", `/v1/payments/${encodeURIComponent(paymentId)}`)),
    /** The payments of an order: the only way to list an invoice's payments, since listing by invoice does not filter. */
    orderPayments: async (orderId: string) => itemsOf(await request("GET", `/v1/orders/${encodeURIComponent(orderId)}/payments`)).map(paymentOf),
    /** Cancels at once: Razorpay's cancel at the cycle's end leaves no trace and did not stop a renewal. */
    cancelSubscription: async (subscriptionId: string) => subscriptionOf(await request("POST", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, { cancel_at_cycle_end: false })),
    cancelInvoice: async (invoiceId: string) => invoiceOf(await request("POST", `/v1/invoices/${encodeURIComponent(invoiceId)}/cancel`)),
    plan: async (planId: string) => planOf(await request("GET", `/v1/plans/${encodeURIComponent(planId)}`)),
  };
}

export type RazorpayClient = ReturnType<typeof razorpayClient>;

/**
 * Whether `signature` is the hexadecimal HMAC-SHA256 of `message` keyed with `secret`, compared in
 * constant time: an event's `X-Razorpay-Signature` over its raw body, with the webhook's secret (E31).
 */
export function signatureValid(message: string | Buffer, signature: string, secret: string): boolean {
  const expected = Buffer.from(createHmac("sha256", secret).update(message).digest("hex"));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The checkout's signature on a payment of a subscription: over `<payment id>|<subscription id>`, with the key secret. */
export const checkoutSignatureValid = ({ paymentId, subscriptionId }: { readonly paymentId: string; readonly subscriptionId: string }, signature: string, keySecret: string): boolean =>
  signatureValid(`${paymentId}|${subscriptionId}`, signature, keySecret);

/** What Razorpay's checkout posted back: a signed payment, a failure, or nothing the server can use. */
export type CheckoutReturn = { readonly kind: "signed"; readonly paymentId: string } | { readonly kind: "failure" } | { readonly kind: "nothing" };

/**
 * Reads the checkout's form post for the subscription named in the return's path. Signed means the
 * three fields are there, the subscription id in them is the path's, and the signature checks.
 * The error fields are never read beyond telling a failure from the rest: they are not signed.
 */
export function checkoutReturnOf(form: URLSearchParams, subscriptionId: string, keySecret: string): CheckoutReturn {
  const paymentId = form.get("razorpay_payment_id");
  const signature = form.get("razorpay_signature");
  if (paymentId !== null && signature !== null && form.get("razorpay_subscription_id") === subscriptionId) {
    return checkoutSignatureValid({ paymentId, subscriptionId }, signature, keySecret) ? { kind: "signed", paymentId } : { kind: "nothing" };
  }
  return form.has("error[code]") ? { kind: "failure" } : { kind: "nothing" };
}

/** What an event names that leads to a subscription: the subscription itself, or an invoice, payment or refund to read through. */
export type EventReference =
  | { readonly kind: "subscription"; readonly id: string }
  | { readonly kind: "invoice"; readonly subscriptionId: string }
  | { readonly kind: "payment"; readonly invoiceId: string }
  | { readonly kind: "refund"; readonly paymentId: string };

const subscriptionEvents = ["authenticated", "activated", "charged", "pending", "halted", "cancelled", "completed", "updated", "paused", "resumed"].map((name) => `subscription.${name}`);

/** The entity of `kind` in an event's payload: `payload.<kind>.entity`. */
function entityIn(event: Read, kind: string): Read | undefined {
  try {
    return readerOf(readerOf(readerOf(event("payload"))(kind))("entity"));
  } catch {
    return undefined;
  }
}

/** The event's type and what it names, for the events that matter (section 6); undefined for any other, or one with nothing to follow. */
export function eventOf(body: unknown): { readonly type: string; readonly reference: EventReference | undefined } | undefined {
  let event: Read;
  try {
    event = readerOf(body);
  } catch {
    return undefined;
  }
  const type = event("event");
  if (typeof type !== "string") return undefined;
  const named = (kind: string, field: string) => {
    const value = entityIn(event, kind)?.(field);
    return typeof value === "string" && value !== "" ? value : undefined;
  };
  const reference = (): EventReference | undefined => {
    if (subscriptionEvents.includes(type)) return wrap(named("subscription", "id"), (id) => ({ kind: "subscription", id }));
    if (type === "invoice.paid" || type === "invoice.expired") return wrap(named("invoice", "subscription_id"), (subscriptionId) => ({ kind: "invoice", subscriptionId }));
    if (type === "payment.captured" || type === "payment.failed") return wrap(named("payment", "invoice_id"), (invoiceId) => ({ kind: "payment", invoiceId }));
    if (type === "refund.processed") return wrap(named("refund", "payment_id"), (paymentId) => ({ kind: "refund", paymentId }));
    return undefined;
  };
  return { type, reference: reference() };
}

const wrap = <T,>(value: string | undefined, make: (value: string) => T): T | undefined => (value === undefined ? undefined : make(value));
