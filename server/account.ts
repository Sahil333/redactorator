import { Hono } from "hono";
import type { Db } from "./db";
import { record } from "./events";
import { stateOf } from "./plan";
import type { SignedIn, sessions } from "./session";

/** The state the account's events last recorded; an account starts free. */
function lastState(db: Db, accountId: string): string {
  const row = db
    .prepare<[string], { readonly state: string }>("select json_extract(detail, '$.to') as state from account_events where account_id = ? and kind = 'state' order by id desc limit 1")
    .get(accountId);
  return row?.state ?? "free";
}

/** `GET /api/v1/account`, the check-in: the account's id, state and address, or 401 with no good session. */
export function accountRoutes(db: Db, session: ReturnType<typeof sessions>, now: () => number): Hono<SignedIn> {
  const routes = new Hono<SignedIn>();
  routes.get("/", session.requireAccount, (c) => {
    const { id, email } = c.get("account");
    const state = stateOf(db, id, now());
    if (lastState(db, id) !== state) record(db, id, now(), "state", { to: state });
    return c.json({ id, state, email });
  });
  return routes;
}
