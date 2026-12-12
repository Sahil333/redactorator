import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { accountByEmail } from "./identity";
import { cookiesOf, startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

async function signedIn(email: string) {
  const cookie = cookiesOf(await server.signIn({ subject: `email|${email}`, email, verified: true }));
  const id = accountByEmail(server.db, email)?.id ?? "";
  return { id, checkIn: async () => (await server.app.request("/api/v1/account", { headers: { Cookie: cookie } })).json() };
}

const grant = (accountId: string, until: number) =>
  server.db.prepare("insert into entitlements (account_id, source, reference, paid_until, created_at) values (?, 'grant', ?, ?, 0)").run(accountId, `grant-${until}`, until);

test("with no session the check-in answers 401 signed-out", async () => {
  const answer = await server.app.request("/api/v1/account");

  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "signed-out" });
});

test("each state's answer holds the account's id, the state and the address, a free account's documents left, and nothing else", async () => {
  const { id, checkIn } = await signedIn("Sam@example.com");
  expect(id).toMatch(/^acct-[a-z2-7]{20}$/);
  const now = server.clock.now;
  try {
    expect(await checkIn()).toEqual({ id, state: "free", email: "Sam@example.com", remaining: 10 });

    grant(id, now + 2 * day);
    expect(await checkIn()).toEqual({ id, state: "paid", email: "Sam@example.com" });

    server.clock.now = now + 9 * day;
    expect(await checkIn()).toEqual({ id, state: "paid", email: "Sam@example.com" });

    server.clock.now = now + 9 * day + 1;
    expect(await checkIn()).toEqual({ id, state: "lapsed", email: "Sam@example.com" });
  } finally {
    server.clock.now = now;
  }
});

test("a free account's documents left are 10 less those it has counted, and never below 0", async () => {
  const { id, checkIn } = await signedIn("lee@example.com");
  const count = (n: number) => {
    for (let i = 0; i < n; i++) server.db.prepare("insert into counted (account_id, document_id, at) values (?, ?, 0)").run(id, crypto.randomUUID());
  };

  count(3);
  expect(await checkIn()).toMatchObject({ state: "free", remaining: 7 });

  count(8);
  expect(await checkIn()).toMatchObject({ state: "free", remaining: 0 });
});

test("a change of state is logged once, at the check-in that sees it", async () => {
  const { id, checkIn } = await signedIn("ria@example.com");

  await checkIn();
  grant(id, server.clock.now + day);
  await checkIn();
  await checkIn();

  expect(recent(server.db, id, 10).filter(({ kind }) => kind === "state")).toEqual([{ at: server.clock.now, kind: "state", detail: '{"to":"paid"}' }]);
});
