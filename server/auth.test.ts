import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { accountByEmail } from "./identity";
import { cookiesOf, publicUrl, startTestServer, type TestServer } from "./testing";

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

function idOf(email: string): string {
  const account = accountByEmail(server.db, email);
  if (account === undefined) throw new Error(`no account has ${email}`);
  return account.id;
}

const accountOf = async (answer: Response) => (await server.app.request("/api/v1/account", { headers: { Cookie: cookiesOf(answer) } })).json();

test("start sends the browser to the provider with state, nonce and PKCE, keeping them in a 10-minute cookie for /api/v1/auth", async () => {
  const start = await server.app.request("/api/v1/auth/start");

  expect(start.status).toBe(302);
  const to = new URL(start.headers.get("Location") ?? "");
  expect(to.pathname).toBe("/authorize");
  expect(Object.fromEntries(to.searchParams)).toEqual({
    client_id: "test-client",
    response_type: "code",
    redirect_uri: `${publicUrl}/api/v1/auth/callback`,
    scope: "openid email",
    state: expect.any(String),
    nonce: expect.any(String),
    code_challenge: expect.any(String),
    code_challenge_method: "S256",
  });
  const [signIn] = start.headers.getSetCookie();
  expect(signIn?.split("; ").slice(1).sort()).toEqual(["HttpOnly", "Max-Age=600", "Path=/api/v1/auth", "SameSite=Lax", "Secure"]);
});

test("the code flow against the stand-in signs a new person in, makes their account and sends them to the app", async () => {
  const answer = await server.signIn({ subject: "google-oauth2|10", email: "Ann.Lee@gmail.com", verified: true });

  expect(answer.status).toBe(302);
  expect(answer.headers.get("Location")).toBe("/");
  expect(answer.headers.getSetCookie().some((line) => line.startsWith("rd_signin=; Max-Age=0; Path=/api/v1/auth"))).toBe(true);
  expect(await accountOf(answer)).toEqual({ id: idOf("annlee@gmail.com"), state: "free", email: "Ann.Lee@gmail.com", remaining: 10, record: expect.any(String) });
  const account = accountByEmail(server.db, "annlee@gmail.com");
  expect(recent(server.db, account?.id ?? "", 10).find(({ kind }) => kind === "signed-in")).toMatchObject({ detail: '{"method":"google"}' });
});

test("an emailed code proves the address whatever the provider's flag, and joins the Google account at the same address", async () => {
  const google = await server.signIn({ subject: "google-oauth2|20", email: "jane.roe@gmail.com", verified: true });
  const code = await server.signIn({ subject: "email|20", email: "janeroe+work@gmail.com", verified: false });

  expect(code.status).toBe(302);
  expect(await accountOf(code)).toMatchObject({ id: idOf("jane.roe@gmail.com") });
  expect(await accountOf(google)).toMatchObject({ id: idOf("jane.roe@gmail.com") });
  expect(await accountOf(code)).toEqual({ id: idOf("jane.roe@gmail.com"), state: "free", email: "jane.roe@gmail.com", remaining: 10, record: expect.any(String) });
});

test("a password sign-in counts as proven only when the provider reports the address verified", async () => {
  const unverified = await server.signIn({ subject: "auth0|30", email: "pat@example.com", verified: false });
  expect(unverified.status).toBe(302);
  expect(unverified.headers.get("Location")).toBe("/?refused=address-unproven");
  expect(unverified.headers.getSetCookie().some((line) => line.startsWith("rd_session="))).toBe(false);

  const verified = await server.signIn({ subject: "auth0|30", email: "pat@example.com", verified: true });
  expect(await accountOf(verified)).toEqual({ id: idOf("pat@example.com"), state: "free", email: "pat@example.com", remaining: 10, record: expect.any(String) });
});

test("a Google address Google does not report verified is refused for a new person, and accepted for one already known", async () => {
  expect((await server.signIn({ subject: "google-oauth2|40", email: "kim@example.com", verified: false })).headers.get("Location")).toBe("/?refused=address-unproven");

  await server.signIn({ subject: "google-oauth2|41", email: "lee@example.com", verified: true });
  const again = await server.signIn({ subject: "google-oauth2|41", email: "lee@example.com", verified: false });
  expect(await accountOf(again)).toEqual({ id: idOf("lee@example.com"), state: "free", email: "lee@example.com", remaining: 10, record: expect.any(String) });
});

test("a wrong state on the way back is refused, with no session and no account", async () => {
  const { callback, cookie } = await server.startSignIn({ subject: "email|50", email: "wrong-state@example.com", verified: true });
  callback.searchParams.set("state", "not-the-one-sent");

  const answer = await server.app.request(`${callback.pathname}${callback.search}`, { headers: { Cookie: cookie } });

  expect(answer.headers.get("Location")).toBe("/?refused=sign-in-failed");
  expect(answer.headers.getSetCookie().some((line) => line.startsWith("rd_session="))).toBe(false);
  expect(accountByEmail(server.db, "wrong-state@example.com")).toBeUndefined();
});

test("a return with no sign-in cookie, or a code used twice, is refused", async () => {
  const { callback, cookie } = await server.startSignIn({ subject: "email|60", email: "twice@example.com", verified: true });
  const path = `${callback.pathname}${callback.search}`;

  const back = async (headers: Record<string, string> = {}) => (await server.app.request(path, { headers })).headers.get("Location");
  expect(await back()).toBe("/?refused=sign-in-failed");
  expect(await back({ Cookie: cookie })).toBe("/");
  expect(await back({ Cookie: cookie })).toBe("/?refused=sign-in-failed");
});

test("a provider that cannot be reached at start sends the browser back to the app, saying sign-in did not finish", async () => {
  const unreachable = await startTestServer({ issuer: "http://127.0.0.1:9/" });
  try {
    const answer = await unreachable.app.request("/api/v1/auth/start");
    expect(answer.status).toBe(302);
    expect(answer.headers.get("Location")).toBe("/?refused=sign-in-failed");
  } finally {
    await unreachable.close();
  }
});
