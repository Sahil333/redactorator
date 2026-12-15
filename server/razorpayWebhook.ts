import { Hono } from "hono";
import type { Db } from "./db";
import { razorpayEventTypeOf, record } from "./events";
import { limitedBody } from "./limitedBody";
import { accountOfSubscription, inAccountQueue, syncAccount } from "./paidTime";
import { eventOf, signatureValid, type EventReference, type RazorpayClient } from "./razorpay";

// Events from Razorpay (docs/designs/payments-razorpay.md, Technical Plan, section 6). An event is
// only a reason to sync one account; what it says is never written, so a repeated, late or
// out-of-order event changes nothing the next sync would not.

/** An event's body is no longer than this. */
const eventLimit = 256 * 1024;

interface WebhookSettings {
  readonly db: Db;
  readonly razorpay: RazorpayClient;
  readonly webhookSecret: string;
  readonly now: () => number;
  /** The server's log, where a sync's settling timer writes that it failed. */
  readonly log: (line: string) => void;
}

/**
 * `POST /api/v1/razorpay/webhook`. A good signature is answered 200 at once, and the rest runs after
 * the answer: Razorpay counts no answer within 5 seconds as a failure and switches off an endpoint
 * that keeps failing (E31), and a sync slowed by its rate limit can take longer. A bad signature
 * is answered 400.
 */
export function razorpayWebhookRoutes({ db, razorpay, webhookSecret, now, log }: WebhookSettings): Hono {
  /** The subscription an event leads to, reading through its payment and invoice where it names those. */
  async function subscriptionOf(reference: EventReference): Promise<string | undefined> {
    if (reference.kind === "subscription") return reference.id;
    if (reference.kind === "invoice") return reference.subscriptionId;
    const invoiceId = reference.kind === "payment" ? reference.invoiceId : (await razorpay.payment(reference.paymentId)).invoiceId;
    return invoiceId === undefined ? undefined : (await razorpay.invoice(invoiceId)).subscriptionId;
  }

  /** Syncs the account the event leads to, in its queue. A sync that fails is not retried here: the check-in, the return and the owner's sync read again. */
  async function afterAnswer(type: string, reference: EventReference): Promise<void> {
    const subscriptionId = await subscriptionOf(reference);
    const accountId = subscriptionId === undefined ? undefined : accountOfSubscription(db, subscriptionId);
    if (accountId === undefined) return;
    await inAccountQueue(accountId, async () => {
      record(db, accountId, now(), "razorpay", { type: razorpayEventTypeOf(type) });
      await syncAccount(db, razorpay, accountId, now(), { log });
    });
  }

  const routes = new Hono();
  routes.post("/webhook", async (c) => {
    const body = await limitedBody(c.req.raw, eventLimit);
    if (body === undefined || !signatureValid(body, c.req.header("X-Razorpay-Signature") ?? "", webhookSecret)) return c.json({ error: "bad-signature" }, 400);
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.toString("utf8"));
    } catch {
      return c.body(null, 200);
    }
    const event = eventOf(parsed);
    if (event?.reference !== undefined) void afterAnswer(event.type, event.reference).catch(() => undefined);
    return c.body(null, 200);
  });
  return routes;
}
