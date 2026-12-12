import { Hono, type Context } from "hono";
import Stripe from "stripe";
import type { StripeAccess, StripeSettings } from "./config";
import type { Db } from "./db";
import { record } from "./events";
import type { Account } from "./identity";
import type { sessions } from "./session";

// Payment through Stripe (docs/designs/accounts-and-offline.md, Technical Plan, section 7). One
// function, `syncCustomer`, reads a customer's present state from Stripe and writes what it finds;
// the webhook, the return from checkout and the check-in all call it, and nothing else writes
// paid-until from Stripe.

/** The API version the server is written against; server/README.md says what it was checked against. */
const apiVersion = "2026-11-18.endive";

/** A Stripe client for the API version above, at Stripe's own address or at `apiBase`. */
export function stripeClient({ secretKey, apiBase }: StripeAccess): Stripe {
  const address = apiBase === undefined ? {} : { protocol: apiBase.protocol === "http:" ? "http" : "https", host: apiBase.hostname, ...(apiBase.port !== "" && { port: apiBase.port }) } as const;
  return new Stripe(secretKey, { apiVersion, telemetry: false, maxNetworkRetries: 1, timeout: 20_000, ...address });
}

/** The statuses of a subscription that has ended and will never charge again. */
const ended: readonly Stripe.Subscription.Status[] = ["canceled", "incomplete_expired"];

export const isLive = (subscription: Stripe.Subscription) => !ended.includes(subscription.status);

/** Set to end: at the end of its period, or at a date. */
const setToEnd = (subscription: Stripe.Subscription) => subscription.cancel_at_period_end || subscription.cancel_at !== null;

/** The end of the paid time an invoice bought: the latest end of its subscription lines' periods, or undefined for an invoice with none. */
async function paidThrough(stripe: Stripe, invoice: Stripe.Invoice): Promise<number | undefined> {
  const lines = invoice.lines.has_more && invoice.id !== undefined ? await stripe.invoices.listLineItems(invoice.id, { limit: 100 }).autoPagingToArray({ limit: 10_000 }) : invoice.lines.data;
  const ends = lines.filter((line) => line.parent?.type === "subscription_item_details").map((line) => line.period.end);
  return ends.length === 0 ? undefined : Math.max(...ends);
}

/** Finalized and not paid: Stripe may still take payment for it. */
const isUnpaid = (invoice: Stripe.Invoice) => invoice.status === "open" || invoice.status === "uncollectible";

/** A charge failed when the newest invoice is still unpaid after Stripe tried to take it. */
const chargeFailed = (newest: Stripe.Invoice | undefined) => newest !== undefined && isUnpaid(newest) && newest.attempt_count > 0;

/** The subscription an invoice bills, if any. */
function subscriptionOf(invoice: Stripe.Invoice): string | undefined {
  const subscription = invoice.parent?.subscription_details?.subscription;
  return typeof subscription === "string" ? subscription : subscription?.id;
}

/**
 * Voids the unpaid invoices of subscriptions that have ended, so Stripe's portal has nothing left
 * to offer "Pay now" on: paying one late would buy what is left of a period that has passed, with no
 * subscription behind it. Stripe's dashboard offers no setting that does this. An invoice of a live
 * subscription, which Stripe may still be retrying, is left alone, as is a paid one. When a void
 * fails, the invoice is read again: another sync may have voided it first; otherwise it is as it was,
 * for the next sync to try again. The answer is the invoices as they now stand, newest first.
 */
async function voidEndedInvoices(stripe: Stripe, subscriptions: readonly Stripe.Subscription[], invoices: readonly Stripe.Invoice[]): Promise<readonly Stripe.Invoice[]> {
  const endedIds = new Set(subscriptions.filter((subscription) => !isLive(subscription)).map(({ id }) => id));
  return Promise.all(
    invoices.map(async (invoice) => {
      const { id } = invoice;
      const subscription = subscriptionOf(invoice);
      if (!isUnpaid(invoice) || id === undefined || subscription === undefined || !endedIds.has(subscription)) return invoice;
      return stripe.invoices.voidInvoice(id).catch(() => stripe.invoices.retrieve(id).catch(() => invoice));
    }),
  );
}

/** What a sync found that its caller acts on: the account, and whether the customer has a subscription that has not ended. */
interface Synced {
  readonly accountId: string;
  readonly live: boolean;
}

const accountOfCustomer = (db: Db, customer: string) => db.prepare<[string], { readonly id: string }>("select id from accounts where stripe_customer = ?").get(customer)?.id;

/**
 * Brings the account of `customer` up to date with Stripe, from Stripe's present state, so calling
 * it twice, late or in any order gives the same result: an entitlement for each paid invoice,
 * whether the latest charge failed, and whether the current subscription will renew. First it voids
 * the unpaid invoices of subscriptions that have ended, the one thing it writes to Stripe. Undefined
 * for a customer no account has.
 */
export async function syncCustomer(db: Db, stripe: Stripe, customer: string, now: number): Promise<Synced | undefined> {
  if (accountOfCustomer(db, customer) === undefined) return undefined;
  const [subscriptions, listed] = await Promise.all([
    stripe.subscriptions.list({ customer, status: "all", limit: 100 }).autoPagingToArray({ limit: 10_000 }),
    // Newest first.
    stripe.invoices.list({ customer, limit: 100 }).autoPagingToArray({ limit: 10_000 }),
  ]);
  const invoices = await voidEndedInvoices(stripe, subscriptions, listed);
  const paid = await Promise.all(invoices.filter(({ status }) => status === "paid").map(async (invoice) => ({ reference: invoice.id, until: await paidThrough(stripe, invoice) })));
  const live = subscriptions.filter(isLive);
  // With a live subscription that renews, the plan renews; with none live, the latest one ended or was cancelled.
  const willNotRenew = live.length > 0 ? live.every(setToEnd) : subscriptions.length > 0;
  return db
    .transaction(() => {
      // The account may have been deleted while Stripe answered.
      const accountId = accountOfCustomer(db, customer);
      if (accountId === undefined) return undefined;
      const insert = db.prepare("insert or ignore into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'stripe', ?, ?, ?)");
      for (const { reference, until } of paid) {
        if (reference !== undefined && until !== undefined && insert.run(accountId, reference, until, now).changes > 0) record(db, accountId, now, "payment", { until });
      }
      db.prepare("update accounts set charge_failed_at = case when ? then coalesce(charge_failed_at, ?) end, will_not_renew = ? where id = ?").run(
        chargeFailed(invoices[0]) ? 1 : 0,
        now,
        willNotRenew ? 1 : 0,
        accountId,
      );
      return { accountId, live: live.length > 0 };
    })
    .immediate();
}

/** The account's Stripe customer, if it has one yet. */
export const storedCustomer = (db: Db, accountId: string): string | undefined =>
  db.prepare<[string], { readonly customer: string | null }>("select stripe_customer as customer from accounts where id = ?").get(accountId)?.customer ?? undefined;

/** The account's Stripe customer, made and stored before anything else the first time it is needed; another tab's, if one stored it first. */
async function customerOf(db: Db, stripe: Stripe, account: Account, testClock: string | undefined): Promise<string> {
  const existing = storedCustomer(db, account.id);
  if (existing !== undefined) return existing;
  const made = await stripe.customers.create({ metadata: { account: account.id }, ...(testClock !== undefined && { test_clock: testClock }) });
  db.prepare("update accounts set stripe_customer = ? where id = ? and stripe_customer is null").run(made.id, account.id);
  return storedCustomer(db, account.id) ?? made.id;
}

/** Where the browser goes for payment and comes back: the app navigates to these, never calls them. */
const billingPaths = { checkout: "/api/v1/billing/checkout", return: "/api/v1/billing/return" } as const;

interface BillingSettings {
  readonly db: Db;
  readonly stripe: Stripe;
  readonly settings: StripeSettings;
  readonly publicUrl: string;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/**
 * `billing/checkout`, `billing/return` and `billing/portal`, page navigations under
 * `/api/v1/billing`. Without a session each goes back to the app, which shows its sign-in page.
 * When Stripe cannot be reached the browser goes back to the app with `?refused=payment-unavailable`.
 */
export function billingRoutes({ db, stripe, settings, publicUrl, session, now }: BillingSettings): Hono {
  const routes = new Hono();
  const unavailable = (c: Context) => c.redirect("/?refused=payment-unavailable", 302);

  const portal = async (c: Context, customer: string) => {
    const opened = await stripe.billingPortal.sessions.create({ customer, return_url: `${publicUrl}${billingPaths.return}` });
    return c.redirect(opened.url, 302);
  };

  routes.get("/checkout", async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.redirect("/", 302);
    try {
      const customer = await customerOf(db, stripe, account, settings.testClock);
      // A subscription Stripe is still retrying is fixed in the portal; a second checkout would charge twice.
      if ((await syncCustomer(db, stripe, customer, now()))?.live === true) return await portal(c, customer);
      const checkout = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer,
        line_items: [{ price: settings.priceId, quantity: 1 }],
        success_url: `${publicUrl}${billingPaths.return}`,
        cancel_url: `${publicUrl}/`,
      });
      return checkout.url === null ? unavailable(c) : c.redirect(checkout.url, 302);
    } catch {
      return unavailable(c);
    }
  });

  // The app opens as paid at once: it does not wait for the webhook.
  routes.get("/return", async (c) => {
    const account = await session.accountOf(c);
    const customer = account === undefined ? undefined : storedCustomer(db, account.id);
    if (customer !== undefined) await syncCustomer(db, stripe, customer, now()).catch(() => undefined);
    return c.redirect("/", 302);
  });

  routes.get("/portal", async (c) => {
    const account = await session.accountOf(c);
    if (account === undefined) return c.redirect("/", 302);
    // An account that never paid through Stripe, such as one with a grant only, has only checkout to manage.
    const customer = storedCustomer(db, account.id);
    if (customer === undefined) return c.redirect(billingPaths.checkout, 302);
    try {
      return await portal(c, customer);
    } catch {
      return unavailable(c);
    }
  });

  return routes;
}
