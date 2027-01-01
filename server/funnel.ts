import type { MiddlewareHandler } from "hono";
import type { Db } from "./db";
import { messageOf, type Log } from "./paidTime";
import { day } from "./plan";

// The sales funnel's steps the server knows (docs/designs/sales-funnel.md): totals only, never who.

const website = "https://localguardai.com";

/** What a visitor's browser says it did, each once (docs/designs/try-before-sign-in.md, section 6). */
export const visitorSteps = ["visitor-opened", "visitor-added", "visitor-downloaded", "visitor-limit", "visitor-signed-in"] as const;
type VisitorStep = (typeof visitorSteps)[number];

type CountedStep = "opened-app" | VisitorStep | "started-sign-in";
export type Step = CountedStep | "signed-up" | "used-app" | "came-back";

/** The last `days` days, today included. */
export const windows = [7, 30] as const;
export type Window = (typeof windows)[number];

/** The day, YYYY-MM-DD in UTC, that `seconds` falls on. */
const dayOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** The first day of `window` at `now`. */
export const firstDay = (window: Window, now: number): string => dayOf(now - (window - 1) * day);

function stepOf(method: string, path: string, status: number, referer: string | undefined, location: string | null): CountedStep | undefined {
  if (method === "GET" && path === "/" && (status === 200 || status === 304) && referer !== undefined && URL.canParse(referer) && new URL(referer).origin === website) return "opened-app";
  if (method === "POST" && path === "/api/v1/auth/code" && status === 204) return "started-sign-in";
  // A sign-in the provider could not start is a redirect too, back to the app with `?refused=`.
  if (method === "GET" && path === "/api/v1/auth/google" && status === 302 && !(location ?? "").includes("?refused=")) return "started-sign-in";
  return undefined;
}

/** Adds one to `step`'s total for the day of `now`. A count that fails is logged, and the request goes on. */
export function addStep(db: Db, step: CountedStep, now: number, log: Log): void {
  try {
    db.prepare("insert into funnel_days (day, step, count) values (?, ?, 1) on conflict (day, step) do update set count = count + 1").run(dayOf(now), step);
  } catch (error) {
    log(`${new Date().toISOString()} funnel: not counted: ${messageOf(error)}`);
  }
}

/** Counts each request that is itself a step. */
export function countSteps(db: Db, now: () => number, log: Log): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const step = stepOf(c.req.method, c.req.path, c.res.status, c.req.header("Referer"), c.res.headers.get("Location"));
    if (step !== undefined) addStep(db, step, now(), log);
  };
}

/** Each step's total over `window`, in the funnel's order. */
export function funnelOf(db: Db, window: Window, now: number): readonly { readonly step: Step; readonly total: number }[] {
  const first = firstDay(window, now);
  const from = Date.parse(first) / 1000;
  const counted = (step: CountedStep) => db.prepare<[string, string], { readonly total: number }>("select coalesce(sum(count), 0) as total from funnel_days where step = ? and day >= ?").get(step, first)?.total ?? 0;
  const signedUp = db.prepare<[number], { readonly total: number }>("select count(*) as total from accounts where created_at >= ?").get(from)?.total ?? 0;
  // A check-in writes a "record" event: at each opening, and each hour while a tab stays open.
  const checkedIn = db.prepare<[number, number], { readonly total: number }>(
    "select count(*) as total from accounts where exists (select 1 from account_events where account_id = accounts.id and kind = 'record' and at >= ? and at >= accounts.created_at + ?)",
  );
  return [
    { step: "opened-app", total: counted("opened-app") },
    ...visitorSteps.map((step) => ({ step, total: counted(step) })),
    { step: "started-sign-in", total: counted("started-sign-in") },
    { step: "signed-up", total: signedUp },
    { step: "used-app", total: checkedIn.get(from, 0)?.total ?? 0 },
    { step: "came-back", total: checkedIn.get(from, day)?.total ?? 0 },
  ];
}
