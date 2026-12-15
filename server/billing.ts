import { Hono, type Context } from "hono";
import type { RazorpaySettings } from "./config";
import type { Db } from "./db";
import { securityHeaders } from "./headers";
import { accountById } from "./identity";
import { limitedBody } from "./limitedBody";
import { accountOfSubscription, cancelPlan, payLinkLife, hasPaidInvoice, inAccountQueue, liveSubscriptionsOf, startsLater, storedSubscriptions, storeSubscription, syncAccount, type Log, type StoredSubscription } from "./paidTime";
import { payPage, payScript } from "./payPage";
import { paidUntil, stateOf } from "./plan";
import { authorisationAmount, checkoutReturnOf, isFinal, type CheckoutReturn, type Plan, type RazorpayClient } from "./razorpay";
import { requireOwnOrigin, type sessions } from "./session";

// Paying, coming back and managing the plan (docs/designs/payments-razorpay.md, Technical Plan,
// sections 1, 2 and 5). The app navigates to `billing/checkout`, which answers the hand-off page
// whose form posts the person on to Razorpay's Hosted Checkout. Razorpay posts them back to
// `billing/return/<subscription>`, which reads Razorpay with the server's own key and sends the
// browser on to the app. "Your plan" reads `billing/plan`, cancels through `billing/cancel`, and
// opens Razorpay's pages for the subscription and its invoices in a new tab.

const billingPaths = { return: "/api/v1/billing/return", cancelled: "/api/v1/billing/cancelled" } as const;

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
  /** The server's log, where a sync's settling timer writes that it failed. */
  readonly log: Log;
}

/**
 * Whether a live subscription needs nothing more of the person: an invoice of it is paid, or it
 * starts later, when the paid time already bought ends, and its authorisation is done (Q6).
 */
const settled = (db: Db, subscription: StoredSubscription, now: number): boolean => hasPaidInvoice(db, subscription.id) || startsLater(subscription, now);

/**
 * Whether the payment just made went through: the account is paid now by an invoice of the
 * subscription that has not been refunded, or the subscription is one that starts when the account's
 * paid time ends, its authorisation done (Q6).
 */
function paidBy(db: Db, accountId: string, subscriptionId: string, now: number): boolean {
  if (storedSubscriptions(db, accountId).some((stored) => stored.id === subscriptionId && startsLater(stored, now))) return true;
  const row = db.prepare<[string], { readonly n: number }>("select count(*) as n from entitlements where source = 'razorpay' and subscription = ? and refunded_at is null").get(subscriptionId);
  return (row?.n ?? 0) > 0 && stateOf(db, accountId, now) === "paid";
}

/** One payment of "Your plan": what an invoice bought, times in seconds since 1970, the amount in the currency's smallest unit. */
interface PlanPayment {
  readonly paidAt: number;
  readonly from: number;
  readonly until: number;
  readonly amount: number;
  readonly currency: string;
  readonly refunded: boolean;
  readonly invoice: string;
}

/**
 * The account's paid invoices, newest first, from the server's own rows. `until` is the period's
 * end as Razorpay billed it, which a refund or the owner's `end` does not change; a row stored before
 * it was kept falls back to its paid-until.
 */
const paymentsOf = (db: Db, accountId: string): readonly PlanPayment[] =>
  db
    .prepare<
      [string],
      {
        readonly reference: string;
        readonly paid_until: number;
        readonly created_at: number;
        readonly period_start: number | null;
        readonly period_end: number | null;
        readonly paid_at: number | null;
        readonly amount: number | null;
        readonly currency: string | null;
        readonly refunded_at: number | null;
      }
    >(
      "select reference, paid_until, created_at, period_start, period_end, paid_at, amount, currency, refunded_at from entitlements where account_id = ? and source = 'razorpay' order by coalesce(paid_at, created_at) desc, coalesce(period_start, 0) desc, id desc",
    )
    .all(accountId)
    .map((row) => {
      const paidAt = row.paid_at ?? row.created_at;
      return { paidAt, from: row.period_start ?? paidAt, until: row.period_end ?? row.paid_until, amount: row.amount ?? 0, currency: row.currency ?? "INR", refunded: row.refunded_at !== null, invoice: row.reference };
    });

/** Whether the invoice is one of the account's paid invoices: the only ones whose page the server opens for it. */
const ownsInvoice = (db: Db, accountId: string, invoiceId: string): boolean =>
  (db.prepare<[string, string], { readonly n: number }>("select count(*) as n from entitlements where account_id = ? and source = 'razorpay' and reference = ?").get(accountId, invoiceId)?.n ?? 0) > 0;

/**
 * `billing/checkout`, `billing/pay.js`, `billing/return/<subscription>`,
 * `billing/cancelled/<subscription>`, `billing/payment-method`, `billing/plan`, `billing/cancel` and
 * `billing/invoice/<id>`, under `/api/v1/billing`. Without a session the navigations go back to the
 * app, which shows its sign-in page, and the calls answer 401; the return and the cancelled route
 * need none. When Razorpay cannot be reached a navigation goes back to the app with
 * `?refused=payment-unavailable`.
 */
export function billingRoutes({ db, razorpay, settings, publicUrl, session, now, log }: BillingSettings): Hono {
  const routes = new Hono();
  const unavailable = (c: Context) => c.redirect("/?refused=payment-unavailable", 302);

  // Read the first time it is needed and kept for the server's life: the price lives in Razorpay's dashboard alone.
  let plan: Promise<Plan> | undefined;
  const planOf = () =>
    (plan ??= razorpay.plan(settings.planId).catch((error: unknown) => {
      plan = undefined;
      throw error;
    }));

  /**
   * In the account's queue: brings it up to date, decides, and answers the hand-off page for a
   * subscription stored before the person leaves. The sync has cancelled a lapsed account's live
   * subscriptions, so any still live belong to an account not lapsed. While paid time already bought
   * has not ended, as after a cancel or on a grant, the subscription starts when it ends, so nothing
   * is paid twice, and the person pays now only its authorisation (Q6).
   */
  async function checkout(c: Context, accountId: string): Promise<Response> {
    const at = now();
    await syncAccount(db, razorpay, accountId, at, { log });
    const live = liveSubscriptionsOf(db, accountId);
    // Nothing to buy: a payment still being confirmed would be paid twice, and a failing renewal is fixed from its warning.
    if (live.length > 0) return c.redirect(live.every((each) => settled(db, each, at)) ? "/" : "/?payment=confirming", 302);
    const { amount, currency } = await planOf();
    const until = paidUntil(db, accountId);
    const startAt = until !== undefined && until > at ? until : undefined;
    // A second tab, a "Try again" or a quick second visit reuses an unfinished subscription with time left that starts when this one would.
    const unfinished = storedSubscriptions(db, accountId).find(
      ({ id, status, expireBy, startAt: starts }) => status === "created" && expireBy !== undefined && expireBy > at + reuseMargin && starts === startAt && !hasPaidInvoice(db, id),
    );
    let subscriptionId = unfinished?.id;
    if (subscriptionId === undefined) {
      const made = await razorpay.createSubscription({ planId: settings.planId, accountId, expireBy: at + payLinkLife, ...(startAt !== undefined && { startAt }) });
      // Subscriptions cannot be listed by customer or note (E15): one not stored here could not be found again.
      storeSubscription(db, accountId, made, at);
      subscriptionId = made.id;
    }
    const page = payPage({
      checkoutUrl: settings.checkoutUrl.href,
      keyId: settings.keyId,
      subscriptionId,
      amount: startAt === undefined ? amount : authorisationAmount,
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
      const answered = await syncAccount(db, razorpay, accountId, now(), { log }).then(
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

  // "Change how you pay", opened in a new tab: the live subscription's page on Razorpay, which offers
  // "Update Payment Method" (E21) and never sends the person back (E9); with none live, the app.
  routes.get("/payment-method", async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.redirect("/", 302);
    try {
      for (const { id } of liveSubscriptionsOf(db, account.id)) {
        const read = await razorpay.subscription(id);
        if (!isFinal(read.status)) return c.redirect(read.shortUrl, 302);
      }
    } catch {
      return unavailable(c);
    }
    return c.redirect("/", 302);
  });

  // "Your plan": whether a subscription is live, and the payments, from the server's own rows, with no call to Razorpay.
  routes.get("/plan", async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.json({ error: "signed-out" }, 401);
    // A lapsed account cannot open the app to ask.
    if (stateOf(db, account.id, now()) === "lapsed") return c.json({ error: "lapsed" }, 403);
    return c.json({ subscription: liveSubscriptionsOf(db, account.id).length > 0 ? "live" : "none", payments: paymentsOf(db, account.id) });
  });

  // "Cancel plan": at once, never at the cycle's end, in the account's queue; 204 also when nothing was live.
  routes.post("/cancel", requireOwnOrigin(publicUrl), async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.json({ error: "signed-out" }, 401);
    try {
      await inAccountQueue(account.id, () => cancelPlan(db, razorpay, account.id, now(), log));
    } catch {
      return c.json({ error: "payment-unavailable" }, 502);
    }
    return c.body(null, 204);
  });

  // "Invoice", opened in a new tab: Razorpay's page for one of the account's own paid invoices (E65).
  // Its address is never stored, since the page shows the person's details.
  routes.get("/invoice/:id", async (c) => {
    const account = await session.accountOf(c);
    const invoiceId = c.req.param("id");
    if (account === undefined || !ownsInvoice(db, account.id, invoiceId)) return c.redirect("/", 302);
    let page: string | undefined;
    try {
      page = (await razorpay.invoice(invoiceId)).shortUrl;
    } catch {
      return unavailable(c);
    }
    return c.redirect(page ?? "/", 302);
  });

  return routes;
}
