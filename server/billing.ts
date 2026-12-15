import { Hono, type Context } from "hono";
import type { RazorpaySettings } from "./config";
import type { Db } from "./db";
import { record } from "./events";
import { securityHeaders } from "./headers";
import { accountById } from "./identity";
import { limitedBody } from "./limitedBody";
import { accountOfSubscription, cancelAtOnce, payLinkLife, hasPaidInvoice, inAccountQueue, liveSubscriptionsOf, storedSubscriptions, storeSubscription, syncAccount } from "./paidTime";
import { payPage, payScript } from "./payPage";
import { stateOf } from "./plan";
import { checkoutReturnOf, isFinal, type CheckoutReturn, type Plan, type RazorpayClient } from "./razorpay";
import type { sessions } from "./session";

// Paying and coming back (docs/designs/payments-razorpay.md, Technical Plan, sections 1 and 2). The
// app navigates to `billing/checkout`, which answers the hand-off page whose form posts the person
// on to Razorpay's Hosted Checkout. Razorpay posts them back to `billing/return/<subscription>`,
// which reads Razorpay with the server's own key and sends the browser on to the app.

const billingPaths = { checkout: "/api/v1/billing/checkout", return: "/api/v1/billing/return", cancelled: "/api/v1/billing/cancelled" } as const;

/** How much of a pay link's life must be left to reuse its subscription. */
const reuseMargin = 10 * 60;
/** The return's form body is no longer than this; a longer one is read as empty. */
const returnLimit = 8 * 1024;
/** How often, and how far apart, a signed return reads Razorpay while the payment is not yet shown paid (Q18). */
const returnReads = 3;
const returnPauseMs = 2_000;
/** A return for a subscription another return synced this recently does not read again, unless it is a new signed payment. */
const floodWindow = 10;

interface BillingSettings {
  readonly db: Db;
  readonly razorpay: RazorpayClient;
  readonly settings: RazorpaySettings;
  readonly publicUrl: string;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/** Whether the account is paid now by an invoice of the subscription that has not been refunded. */
function paidBy(db: Db, accountId: string, subscriptionId: string, now: number): boolean {
  const row = db.prepare<[string], { readonly n: number }>("select count(*) as n from entitlements where source = 'razorpay' and subscription = ? and refunded_at is null").get(subscriptionId);
  return (row?.n ?? 0) > 0 && stateOf(db, accountId, now) === "paid";
}

/**
 * `billing/checkout`, `billing/pay.js`, `billing/return/<subscription>`,
 * `billing/cancelled/<subscription>`, `billing/payment-method` and, until "Your plan" replaces it,
 * `billing/portal`, under `/api/v1/billing`. Without a session checkout, the payment method and the
 * portal go back to the app, which shows its sign-in page; the return and the cancelled route need
 * none. When Razorpay cannot be reached the browser goes back to the app with
 * `?refused=payment-unavailable`.
 */
export function billingRoutes({ db, razorpay, settings, publicUrl, session, now }: BillingSettings): Hono {
  const routes = new Hono();
  const unavailable = (c: Context) => c.redirect("/?refused=payment-unavailable", 302);

  // Read the first time it is needed and kept for the server's life: the price lives in Razorpay's dashboard alone.
  let plan: Promise<Plan> | undefined;
  const planOf = () =>
    (plan ??= razorpay.plan(settings.planId).catch((error: unknown) => {
      plan = undefined;
      throw error;
    }));

  /** In the account's queue: brings it up to date, decides, and answers the hand-off page for a subscription stored before the person leaves. */
  async function checkout(c: Context, accountId: string): Promise<Response> {
    const at = now();
    await syncAccount(db, razorpay, accountId, at);
    const live = liveSubscriptionsOf(db, accountId);
    if (stateOf(db, accountId, at) !== "lapsed") {
      // Nothing to buy: a payment still being confirmed would be paid twice, and a failing renewal is fixed from its warning.
      if (live.length > 0) return c.redirect(live.every(({ id }) => hasPaidInvoice(db, id)) ? "/" : "/?payment=confirming", 302);
    } else {
      // A lapsed account never keeps a subscription that could charge.
      for (const { id } of live) {
        await cancelAtOnce(db, razorpay, accountId, id, at);
        record(db, accountId, at, "cancelled", { why: "lapsed" });
      }
    }
    const { amount, currency } = await planOf();
    // A second tab, a "Try again" or a quick second visit reuses an unfinished subscription with time left.
    const unfinished = storedSubscriptions(db, accountId).find(({ id, status, expireBy }) => status === "created" && expireBy !== undefined && expireBy > at + reuseMargin && !hasPaidInvoice(db, id));
    let subscriptionId = unfinished?.id;
    if (subscriptionId === undefined) {
      const made = await razorpay.createSubscription({ planId: settings.planId, accountId, expireBy: at + payLinkLife });
      // Subscriptions cannot be listed by customer or note (E15): one not stored here could not be found again.
      storeSubscription(db, accountId, made, at);
      subscriptionId = made.id;
    }
    const page = payPage({
      checkoutUrl: settings.checkoutUrl.href,
      keyId: settings.keyId,
      subscriptionId,
      amount,
      currency,
      callbackUrl: `${publicUrl}${billingPaths.return}/${subscriptionId}`,
      cancelUrl: `${publicUrl}${billingPaths.cancelled}/${subscriptionId}`,
    });
    return c.html(page, 200, securityHeaders(undefined, settings.checkoutUrl.origin));
  }

  routes.get("/checkout", async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.redirect("/", 302);
    try {
      return await inAccountQueue(account.id, () => checkout(c, account.id));
    } catch {
      return unavailable(c);
    }
  });

  routes.get("/pay.js", (c) => c.body(payScript, 200, { "Content-Type": "text/javascript; charset=utf-8" }));

  /**
   * A signed return for a subscription the server does not have, as after a database restore lost
   * it: the subscription is read, and stored for the account its own notes name, if that account
   * exists. Only a signed return does this, so it cannot be used to probe.
   */
  async function recovered(subscriptionId: string): Promise<string | undefined> {
    const read = await razorpay.subscription(subscriptionId);
    if (read.account === undefined || accountById(db, read.account) === undefined) return undefined;
    storeSubscription(db, read.account, read, now());
    return read.account;
  }

  // The subscriptions a return synced within `floodWindow`, and the payment a signed one named; memory only.
  const recentReturns = new Map<string, { readonly at: number; readonly paymentId: string | undefined }>();

  /** Whether a return would only repeat one that synced the subscription within `floodWindow`: one that is not signed, or signed with the same payment. */
  function repeated(subscriptionId: string, paymentId: string | undefined, at: number): boolean {
    const last = recentReturns.get(subscriptionId);
    return last !== undefined && at - last.at < floodWindow && (paymentId === undefined || paymentId === last.paymentId);
  }

  /** Remembers a return whose sync Razorpay answered, for the next return of the subscription. */
  function remember(subscriptionId: string, paymentId: string | undefined, at: number): void {
    for (const [id, { at: synced }] of recentReturns) if (at - synced >= floodWindow) recentReturns.delete(id);
    recentReturns.set(subscriptionId, { at, paymentId });
  }

  /** Syncs the account; a signed return reads again, up to `returnReads` reads, until an invoice of the subscription shows paid. Whether Razorpay answered. */
  async function readUntilPaid(accountId: string, subscriptionId: string, signed: boolean): Promise<boolean> {
    for (let read = 1; ; read += 1) {
      const answered = await syncAccount(db, razorpay, accountId, now()).then(
        () => true,
        () => false,
      );
      if (!answered || !signed || read === returnReads || paidBy(db, accountId, subscriptionId, now())) return answered;
      await new Promise((resolve) => setTimeout(resolve, returnPauseMs));
    }
  }

  /** In the account's queue: reads Razorpay as the return's kind asks, and where the browser goes. */
  async function afterReturn(accountId: string, subscriptionId: string, returned: Exclude<CheckoutReturn, { kind: "nothing" }>): Promise<string> {
    const paymentId = returned.kind === "signed" ? returned.paymentId : undefined;
    const at = now();
    if (!repeated(subscriptionId, paymentId, at) && (await readUntilPaid(accountId, subscriptionId, paymentId !== undefined))) remember(subscriptionId, paymentId, at);
    if (returned.kind === "failure") return "/?payment=failed";
    return paidBy(db, accountId, subscriptionId, now()) ? "/?payment=paid" : "/?payment=confirming";
  }

  // A cross-site POST from Razorpay's page, which carries no session cookie (E4) and reads none:
  // the subscription in the path names the account. Paid time comes only from what the server reads.
  routes.post("/return/:subscription", async (c) => {
    const subscriptionId = c.req.param("subscription");
    const body = await limitedBody(c.req.raw, returnLimit);
    const returned = checkoutReturnOf(new URLSearchParams(body?.toString("utf8") ?? ""), subscriptionId, settings.keySecret);
    if (returned.kind === "nothing") return c.redirect("/", 303);
    const accountId = accountOfSubscription(db, subscriptionId) ?? (returned.kind === "signed" ? await recovered(subscriptionId).catch(() => undefined) : undefined);
    if (accountId === undefined) return c.redirect("/", 303);
    return c.redirect(await inAccountQueue(accountId, () => afterReturn(accountId, subscriptionId, returned)), 303);
  });

  // Razorpay's "Cancel Payment" comes here by GET with nothing added (E7); the subscription stays unfinished, to reuse.
  routes.get("/cancelled/:subscription", (c) => c.redirect("/?payment=cancelled", 303));

  /** The `short_url` of the account's live subscription, Razorpay's own page for it, as Razorpay reads it now; undefined when none is live. Throws when Razorpay does not answer. */
  async function livePage(accountId: string): Promise<string | undefined> {
    for (const { id } of liveSubscriptionsOf(db, accountId)) {
      const read = await razorpay.subscription(id);
      if (!isFinal(read.status)) return read.shortUrl;
    }
    return undefined;
  }

  /** A navigation to the live subscription's page on Razorpay, which never sends the person back (E9); `orElse` with none live. */
  const toLivePage = (orElse: string) => async (c: Context) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.redirect("/", 302);
    try {
      return c.redirect((await livePage(account.id)) ?? orElse, 302);
    } catch {
      return unavailable(c);
    }
  };

  // "Change how you pay", opened in a new tab: Razorpay's page offers "Update Payment Method" (E21).
  routes.get("/payment-method", toLivePage("/"));

  // For slice R1 only, until "Your plan" replaces it: "Manage plan" goes to the live subscription's
  // own page on Razorpay; with none, to checkout.
  routes.get("/portal", toLivePage(billingPaths.checkout));

  return routes;
}
