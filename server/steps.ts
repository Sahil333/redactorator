import { Hono } from "hono";
import type { Db } from "./db";
import { addStep, visitorSteps } from "./funnel";
import { limitedBody } from "./limitedBody";
import { onlyField } from "./onlyField";
import type { Log } from "./paidTime";
import { requireOwnOrigin } from "./session";

const longestBody = 1024;

function jsonIn(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return undefined;
  }
}

/**
 * `POST /api/v1/steps`: adds one to the day's total of the step a visitor's browser names
 * (docs/designs/try-before-sign-in.md, section 6). It reads no cookie, so a count never meets an account.
 */
export function stepRoutes(db: Db, publicUrl: string, now: () => number, log: Log): Hono {
  const routes = new Hono();
  routes.post("/", requireOwnOrigin(publicUrl), async (c) => {
    const body = await limitedBody(c.req.raw, longestBody);
    if (body === undefined) return c.json({ error: "too-large" }, 413);
    const name = onlyField(jsonIn(body), "step");
    const step = visitorSteps.find((one) => one === name);
    if (step === undefined) return c.json({ error: "bad-request" }, 400);
    addStep(db, step, now(), log);
    return c.body(null, 204);
  });
  return routes;
}
