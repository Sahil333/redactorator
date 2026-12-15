import { afterAll, beforeAll, expect, test } from "vitest";
import { runAccount } from "./commands";
import { accountByEmail } from "./identity";
import { tokens } from "./session";
import { cookiesOf, publicUrl, sessionSecret, startTestServer, type TestServer } from "./testing";

const day = 24 * 60 * 60;
let server: TestServer;
let cookie: string;

beforeAll(async () => {
  server = await startTestServer();
  cookie = cookiesOf(await server.signIn({ subject: "email|1", email: "jane@example.com", verified: false }));
});

afterAll(() => server.close());

const checkIn = (headers: Record<string, string>) => server.app.request("/api/v1/account", { headers });

test("the session cookie is HttpOnly, Secure, SameSite=Lax, limited to /api and kept 30 days", async () => {
  const answer = await server.signIn({ subject: "email|2", email: "joe@example.com", verified: false });

  const session = answer.headers.getSetCookie().find((line) => line.startsWith("rd_session="));
  expect(session?.split("; ").slice(1).sort()).toEqual(["HttpOnly", "Max-Age=2592000", "Path=/api", "SameSite=Lax", "Secure"]);
});

test("a good cookie checks in; one past its 30 days does not, and the next second after sign-in still does", async () => {
  const signedInAt = server.clock.now;
  try {
    expect((await checkIn({ Cookie: cookie })).status).toBe(200);
    server.clock.now = signedInAt + 30 * day - 1;
    expect((await checkIn({ Cookie: cookie })).status).toBe(200);
    server.clock.now = signedInAt + 30 * day + 1;
    const late = await checkIn({ Cookie: cookie });
    expect(late.status).toBe(401);
    expect(await late.json()).toEqual({ error: "signed-out" });
  } finally {
    server.clock.now = signedInAt;
  }
});

test("a cookie with a bad signature, another secret's, or a sign-in's token in its place is refused", async () => {
  const value = cookie.replace("rd_session=", "");
  const [header, claims] = value.split(".");
  const other = tokens("another-secret-that-is-long-enough-too", () => server.clock.now);
  const subject = accountByEmail(server.db, "jane@example.com")?.id ?? "";
  const sameSecret = tokens(sessionSecret, () => server.clock.now);

  for (const forged of [
    `${header}.${claims}.AAAA`,
    await other.sign("session", { sub: subject }, day),
    await sameSecret.sign("signin", { sub: subject }, day),
    "not-a-token",
  ]) {
    expect((await checkIn({ Cookie: `rd_session=${forged}` })).status).toBe(401);
  }
});

test("an account deleted with `account delete` has its cookie refused at once", async () => {
  const answer = await server.signIn({ subject: "email|3", email: "gone@example.com", verified: false });
  const gone = cookiesOf(answer);
  expect((await checkIn({ Cookie: gone })).status).toBe(200);

  const terminal = { say: () => undefined, confirm: async () => false };
  const notAsked = () => {
    throw new Error("Razorpay was asked");
  };
  expect(await runAccount(["delete", "gone@example.com", "--yes"], server.db, server.clock.now, terminal, notAsked, notAsked)).toBe(0);

  const refused = await checkIn({ Cookie: gone });
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({ error: "signed-out" });
});

test.each([
  ["another origin", { Origin: "http://evil.test" }],
  ["the same host on another port", { Origin: "http://app.test:8080" }],
  ["no origin", {}],
])("a POST from %s is refused with 403", async (_name, headers) => {
  const answer = await server.app.request("/api/v1/auth/signout", { method: "POST", headers: { Cookie: cookie, ...headers } });

  expect(answer.status).toBe(403);
  expect(await answer.json()).toEqual({ error: "bad-origin" });
  expect(answer.headers.getSetCookie()).toEqual([]);
});

test("signing out from the app's own origin clears the cookie", async () => {
  const answer = await server.app.request("/api/v1/auth/signout", { method: "POST", headers: { Cookie: cookie, Origin: publicUrl } });

  expect(answer.status).toBe(204);
  expect(answer.headers.getSetCookie()).toEqual([expect.stringMatching(/^rd_session=; Max-Age=0; Path=\/api; HttpOnly; Secure; SameSite=Lax$/)]);
});
