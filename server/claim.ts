import { Hono } from "hono";
import type { Db } from "./db";
import { record } from "./events";
import { countedIds, freeDocuments, remainingOf, stateOf } from "./plan";
import { requireOwnOrigin, type SignedIn, type sessions } from "./session";

const mostIds = 200;
// The form of `crypto.randomUUID()`, which makes the engine's document ids; the server may not import the engine's own check.
const documentId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Claim {
  readonly ids: readonly string[];
  readonly allOrNothing: boolean;
}

const isIds = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length <= mostIds && value.every((id) => typeof id === "string" && documentId.test(id));

/** The body as a claim: exactly `ids` and `allOrNothing`, each of its type; undefined for anything else. */
function claimOf(body: unknown): Claim | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const keys = Object.keys(body).toSorted();
  if (keys.length !== 2 || keys[0] !== "allOrNothing" || keys[1] !== "ids") return undefined;
  const ids: unknown = Reflect.get(body, "ids");
  const allOrNothing: unknown = Reflect.get(body, "allOrNothing");
  return isIds(ids) && typeof allOrNothing === "boolean" ? { ids, allOrNothing } : undefined;
}

/**
 * Grants a free account's claim in one transaction that takes the write lock, so two tabs cannot
 * both take the last document: ids already counted at no cost, then new ids in the claim's order
 * until 10 are counted; with `allOrNothing`, every new id or none. The granted ids keep the
 * claim's order.
 */
function grant(db: Db, accountId: string, { ids, allOrNothing }: Claim, now: number): { readonly granted: readonly string[]; readonly remaining: number } {
  return db
    .transaction(() => {
      const counted = countedIds(db, accountId);
      const fresh = [...new Set(ids.filter((id) => !counted.has(id)))];
      const room = Math.max(0, freeDocuments - counted.size);
      const taken = allOrNothing && fresh.length > room ? [] : fresh.slice(0, room);
      const insert = db.prepare("insert into counted (account_id, document_id, at) values (?, ?, ?)");
      for (const id of taken) insert.run(accountId, id, now);
      const granted = ids.filter((id) => counted.has(id) || taken.includes(id));
      const remaining = remainingOf(db, accountId);
      record(db, accountId, now, "claim", { granted: granted.length, remaining });
      return { granted, remaining };
    })
    .immediate();
}

/**
 * `POST /api/v1/documents/claim`: counts a free account's new documents (docs/designs/accounts-and-offline.md, section 8).
 * With `paymentOff` every id is granted and none counted, whatever the account's state (docs/designs/sign-up-only.md, section 2).
 */
export function claimRoutes(db: Db, session: ReturnType<typeof sessions>, publicUrl: string, now: () => number, paymentOff: boolean): Hono<SignedIn> {
  const routes = new Hono<SignedIn>();
  routes.post("/claim", requireOwnOrigin(publicUrl), session.requireAccount, async (c) => {
    const claim = claimOf(await c.req.json().catch(() => undefined));
    if (claim === undefined) return c.json({ error: "bad-request" }, 400);
    const { id } = c.get("account");
    if (paymentOff) return c.json({ granted: claim.ids, remaining: remainingOf(db, id) });
    const state = stateOf(db, id, now());
    if (state === "lapsed") return c.json({ error: "lapsed" }, 403);
    // A paid account never calls; one that does is not counted.
    if (state === "paid") return c.json({ granted: claim.ids, remaining: remainingOf(db, id) });
    return c.json(grant(db, id, claim, now()));
  });
  return routes;
}
