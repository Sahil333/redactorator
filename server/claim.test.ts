import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { accountByEmail } from "./identity";
import { countedIds } from "./plan";
import { cookiesOf, publicUrl, startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

const ids = (n: number) => Array.from({ length: n }, () => crypto.randomUUID());

/** A new account signed in on `on`, the shared server unless a test names its own, which can claim with any body and headers. */
async function signedIn(on = server) {
  const email = `${crypto.randomUUID()}@example.com`;
  const cookie = cookiesOf(await on.signIn({ subject: `email|${email}`, email, verified: true }));
  const id = accountByEmail(on.db, email)?.id ?? "";
  const send = (body: string, headers: Record<string, string> = {}) =>
    on.app.request("/api/v1/documents/claim", { method: "POST", body, headers: { Cookie: cookie, Origin: publicUrl, "Content-Type": "application/json", ...headers } });
  const claim = async (claimed: readonly string[], allOrNothing = false) => {
    const answer = await send(JSON.stringify({ ids: claimed, allOrNothing }));
    expect(answer.status).toBe(200);
    return answer.json();
  };
  return { id, send, claim };
}

const grant = (accountId: string, until: number, on = server) =>
  on.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', ?, ?, 0)").run(accountId, `grant-${accountId}`, until);

test("new ids are granted in the claim's order until 10 are counted, and the rest are not", async () => {
  const { id, claim } = await signedIn();
  const first = ids(7);
  const second = ids(5);

  expect(await claim(first)).toEqual({ granted: first, remaining: 3 });
  expect(await claim(second)).toEqual({ granted: second.slice(0, 3), remaining: 0 });

  expect(countedIds(server.db, id)).toEqual(new Set([...first, ...second.slice(0, 3)]));
  expect(await claim(ids(1))).toEqual({ granted: [], remaining: 0 });
});

test("ids already counted are granted again at no cost, in the claim's order, also at the limit", async () => {
  const { id, claim } = await signedIn();
  const counted = ids(10);
  await claim(counted);
  const fresh = ids(1);

  const mixed = [counted[3] ?? "", ...fresh, counted[0] ?? ""];
  expect(await claim(mixed)).toEqual({ granted: [counted[3], counted[0]], remaining: 0 });
  expect(countedIds(server.db, id).size).toBe(10);
});

test("with allOrNothing, the new ids are granted only when all of them fit", async () => {
  const { id, claim } = await signedIn();
  const counted = ids(6);
  await claim(counted);

  const tooMany = ids(5);
  expect(await claim([counted[0] ?? "", ...tooMany], true)).toEqual({ granted: [counted[0]], remaining: 4 });
  expect(countedIds(server.db, id).size).toBe(6);

  const fit = ids(4);
  expect(await claim([...fit, counted[1] ?? ""], true)).toEqual({ granted: [...fit, counted[1]], remaining: 0 });
  expect(countedIds(server.db, id).size).toBe(10);
});

test("of two claims at once for the last document, one is granted it", async () => {
  const { id, claim } = await signedIn();
  await claim(ids(9));

  const [one, two] = [ids(1), ids(1)];
  const answers = await Promise.all([claim(one), claim(two)]);

  const won = countedIds(server.db, id).has(one[0] ?? "") ? one : two;
  expect(answers).toEqual(expect.arrayContaining([{ granted: won, remaining: 0 }, { granted: [], remaining: 0 }]));
  expect(countedIds(server.db, id).size).toBe(10);
});

test("each claim is logged with the numbers granted and remaining, and no id", async () => {
  const { id, claim } = await signedIn();

  await claim(ids(3));

  expect(recent(server.db, id, 1)).toEqual([{ at: server.clock.now, kind: "claim", detail: '{"granted":3,"remaining":7}' }]);
});

test("a paid account is granted every id and nothing is stored", async () => {
  const { id, claim } = await signedIn();
  grant(id, server.clock.now + day);
  const claimed = ids(12);

  expect(await claim(claimed)).toEqual({ granted: claimed, remaining: 10 });
  expect(countedIds(server.db, id).size).toBe(0);
});

test("a lapsed account is refused with 403 and nothing is counted", async () => {
  const { id, send } = await signedIn();
  grant(id, server.clock.now - 8 * day);

  const answer = await send(JSON.stringify({ ids: ids(1), allOrNothing: false }));

  expect(answer.status).toBe(403);
  expect(await answer.json()).toEqual({ error: "lapsed" });
  expect(countedIds(server.db, id).size).toBe(0);
});

test.each([
  ["a field besides the two", { ids: [crypto.randomUUID()], allOrNothing: false, name: "a.pdf" }],
  ["no allOrNothing", { ids: [crypto.randomUUID()] }],
  ["no ids", { allOrNothing: false }],
  ["ids that are not a list", { ids: crypto.randomUUID(), allOrNothing: false }],
  ["allOrNothing that is not a boolean", { ids: [crypto.randomUUID()], allOrNothing: "false" }],
  ["an id that is not a string", { ids: [7], allOrNothing: false }],
  ["an id that is not in the engine's form", { ids: ["doc-1"], allOrNothing: false }],
  ["an id in capitals", { ids: [crypto.randomUUID().toUpperCase()], allOrNothing: false }],
  ["201 ids", { ids: ids(201), allOrNothing: false }],
  ["a list in place of the object", [crypto.randomUUID()]],
  ["null", null],
])("a body with %s is refused with 400 and nothing is counted", async (_name, body) => {
  const { id, send } = await signedIn();

  const answer = await send(JSON.stringify(body));

  expect(answer.status).toBe(400);
  expect(await answer.json()).toEqual({ error: "bad-request" });
  expect(countedIds(server.db, id).size).toBe(0);
});

test("a body that is not JSON is refused with 400", async () => {
  const { send } = await signedIn();

  const answer = await send("ids=1");

  expect(answer.status).toBe(400);
});

test("200 ids are accepted", async () => {
  const { claim } = await signedIn();
  const claimed = ids(200);

  expect(await claim(claimed)).toEqual({ granted: claimed.slice(0, 10), remaining: 0 });
});

test("a claim from another origin is refused with 403, and one with no session with 401", async () => {
  const { id, send } = await signedIn();
  const body = JSON.stringify({ ids: ids(1), allOrNothing: false });

  const elsewhere = await send(body, { Origin: "http://evil.test" });
  expect(elsewhere.status).toBe(403);
  expect(await elsewhere.json()).toEqual({ error: "bad-origin" });

  const signedOut = await send(body, { Cookie: "" });
  expect(signedOut.status).toBe(401);
  expect(await signedOut.json()).toEqual({ error: "signed-out" });
  expect(countedIds(server.db, id).size).toBe(0);
});

test("with payment off a claim of 15 ids grants all 15, answers the 10 documents an account with nothing counted has, and counts nothing", async () => {
  const off = await startTestServer({ paymentOff: true });
  try {
    const { id, claim } = await signedIn(off);
    const claimed = ids(15);

    expect(await claim(claimed)).toEqual({ granted: claimed, remaining: 10 });
    expect(countedIds(off.db, id).size).toBe(0);
  } finally {
    await off.close();
  }
});

test("with payment off an account a grant left lapsed is answered the same way, and nothing is counted", async () => {
  const off = await startTestServer({ paymentOff: true });
  try {
    const { id, claim } = await signedIn(off);
    grant(id, off.clock.now - 8 * day, off);
    const claimed = ids(3);

    expect(await claim(claimed)).toEqual({ granted: claimed, remaining: 10 });
    expect(countedIds(off.db, id).size).toBe(0);
  } finally {
    await off.close();
  }
});
