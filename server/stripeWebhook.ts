import { Hono } from "hono";
import Stripe from "stripe";
import { syncCustomer } from "./billing";
import type { Db } from "./db";
import { record, stripeEventTypeOf } from "./events";

/** The customer an event is about: the customer itself, or the customer of its invoice, subscription or checkout. */
function customerIn(event: Stripe.Event): string | undefined {
  const object: unknown = event.data.object;
  if (typeof object !== "object" || object === null) return undefined;
  const customer: unknown = Reflect.get(object, "object") === "customer" ? Reflect.get(object, "id") : Reflect.get(object, "customer");
  if (typeof customer === "string") return customer;
  // An expanded customer.
  const id: unknown = typeof customer === "object" && customer !== null ? Reflect.get(customer, "id") : undefined;
  return typeof id === "string" ? id : undefined;
}

/**
 * `POST /api/v1/stripe/webhook`: an event Stripe signed is a reason to sync its customer, never the
 * data itself, so a repeated or late event changes nothing. A customer no account has, as after
 * the account was deleted, is answered 200 so Stripe stops sending it; a bad signature 400; and a
 * sync Stripe did not answer 500, so Stripe sends the event again later.
 */
export function stripeWebhookRoutes(db: Db, stripe: Stripe, webhookSecret: string, now: () => number): Hono {
  const routes = new Hono();
  routes.post("/webhook", async (c) => {
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(await c.req.text(), c.req.header("Stripe-Signature") ?? "", webhookSecret);
    } catch {
      return c.json({ error: "bad-signature" }, 400);
    }
    const customer = customerIn(event);
    if (customer === undefined) return c.body(null, 200);
    try {
      const synced = await syncCustomer(db, stripe, customer, now());
      if (synced !== undefined) record(db, synced.accountId, now(), "stripe", { type: stripeEventTypeOf(event.type) });
    } catch (error) {
      // A customer deleted in Stripe has nothing left to sync; only Stripe not answering is worth sending again.
      if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") return c.body(null, 200);
      return c.json({ error: "stripe-unreachable" }, 500);
    }
    return c.body(null, 200);
  });
  return routes;
}
