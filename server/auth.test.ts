import { afterAll, beforeAll, expect, test } from "vitest";
import { recent } from "./events";
import { accountByEmail } from "./identity";
import { signingInAs } from "./standins/oidc";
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
  expect(await accountOf(answer)).toEqual({ id: idOf("annlee@gmail.com"), state: "free", email: "Ann.Lee@gmail.com", tour: "new", remaining: 10, record: expect.any(String) });
  const account = accountByEmail(server.db, "annlee@gmail.com");
  expect(recent(server.db, account?.id ?? "", 10).find(({ kind }) => kind === "signed-in")).toMatchObject({ detail: '{"method":"google"}' });
});

test("an emailed code proves the address whatever the provider's flag, and joins the Google account at the same address", async () => {
  const google = await server.signIn({ subject: "google-oauth2|20", email: "jane.roe@gmail.com", verified: true });
  const code = await server.signIn({ subject: "email|20", email: "janeroe+work@gmail.com", verified: false });

  expect(code.status).toBe(302);
  expect(await accountOf(code)).toMatchObject({ id: idOf("jane.roe@gmail.com") });
  expect(await accountOf(google)).toMatchObject({ id: idOf("jane.roe@gmail.com") });
  expect(await accountOf(code)).toEqual({ id: idOf("jane.roe@gmail.com"), state: "free", email: "jane.roe@gmail.com", tour: "new", remaining: 10, record: expect.any(String) });
});

test("a password sign-in counts as proven only when the provider reports the address verified", async () => {
  const unverified = await server.signIn({ subject: "auth0|30", email: "pat@example.com", verified: false });
  expect(unverified.status).toBe(302);
  expect(unverified.headers.get("Location")).toBe("/?refused=address-unproven");
  expect(unverified.headers.getSetCookie().some((line) => line.startsWith("rd_session="))).toBe(false);

  const verified = await server.signIn({ subject: "auth0|30", email: "pat@example.com", verified: true });
  expect(await accountOf(verified)).toEqual({ id: idOf("pat@example.com"), state: "free", email: "pat@example.com", tour: "new", remaining: 10, record: expect.any(String) });
});

test("a Google address Google does not report verified is refused for a new person, and accepted for one already known", async () => {
  expect((await server.signIn({ subject: "google-oauth2|40", email: "kim@example.com", verified: false })).headers.get("Location")).toBe("/?refused=address-unproven");

  await server.signIn({ subject: "google-oauth2|41", email: "lee@example.com", verified: true });
  const again = await server.signIn({ subject: "google-oauth2|41", email: "lee@example.com", verified: false });
  expect(await accountOf(again)).toEqual({ id: idOf("lee@example.com"), state: "free", email: "lee@example.com", tour: "new", remaining: 10, record: expect.any(String) });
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

test("google sends the browser to the provider naming the Google connection, with the same state, nonce and PKCE cookie as start", async () => {
  const google = await server.app.request("/api/v1/auth/google");

  expect(google.status).toBe(302);
  const to = new URL(google.headers.get("Location") ?? "");
  expect(to.searchParams.get("connection")).toBe("google-oauth2");
  expect([...to.searchParams.keys()].sort()).toEqual(["client_id", "code_challenge", "code_challenge_method", "connection", "nonce", "redirect_uri", "response_type", "scope", "state"]);
  expect(google.headers.getSetCookie()[0]?.split("; ").slice(1).sort()).toEqual(["HttpOnly", "Max-Age=600", "Path=/api/v1/auth", "SameSite=Lax", "Secure"]);
  const back = await fetch(signingInAs(to.href, { subject: "google-oauth2|g1", email: "g1@example.com", verified: true }), { redirect: "manual" });
  const callback = new URL(back.headers.get("Location") ?? "");
  const answer = await server.app.request(`${callback.pathname}${callback.search}`, { headers: { Cookie: cookiesOf(google) } });
  expect(answer.headers.get("Location")).toBe("/");
});

/** Asks for a code for `email` from the app's page: the server's answer and its cookies. */
const askCode = (email: string) => server.post("/api/v1/auth/code", { email });

/** Asks for a code, then offers `code` (the one sent, unless named) from the same browser. */
async function codeSignIn(email: string, code?: string) {
  const asked = await askCode(email);
  const cookie = cookiesOf(asked);
  const offer = async (what: string) => server.post("/api/v1/auth/code/sign-in", { code: what }, cookie);
  return { asked, cookie, offer, answer: await offer(code ?? (await server.codes.sent(email)).code) };
}

test("an emailed code: the address goes to the provider, a cookie for /api/v1/auth/code holds it, and the code alone signs the person in", async () => {
  const { asked, answer } = await codeSignIn("Ada.Code@example.com");

  expect(asked.status).toBe(204);
  const [sent] = asked.headers.getSetCookie();
  expect(sent?.split("; ").slice(1).sort()).toEqual(["HttpOnly", "Max-Age=600", "Path=/api/v1/auth/code", "SameSite=Lax", "Secure"]);
  expect(answer.status).toBe(204);
  expect(answer.headers.getSetCookie().some((line) => line.startsWith("rd_code=; Max-Age=0; Path=/api/v1/auth/code"))).toBe(true);
  expect(await accountOf(answer)).toEqual({ id: idOf("ada.code@example.com"), state: "free", email: "Ada.Code@example.com", tour: "new", remaining: 10, record: expect.any(String) });
  expect(recent(server.db, idOf("ada.code@example.com"), 10).map(({ kind, detail }) => [kind, detail])).toEqual([
    ["record", expect.any(String)],
    ["signed-in", '{"method":"email"}'],
    ["identity-linked", '{"method":"email"}'],
    ["account-made", "{}"],
  ]);
});

test("asking for a code answers the same whether or not the address has an account", async () => {
  await server.signIn({ subject: "google-oauth2|known", email: "known@example.com", verified: true });

  const known = await askCode("known@example.com");
  const unknown = await askCode("unknown@example.com");

  expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
  expect(accountByEmail(server.db, "unknown@example.com")).toBeUndefined();
});

test("a Google account and an emailed code at another spelling of the Gmail address reach one account", async () => {
  const google = await server.signIn({ subject: "google-oauth2|jo", email: "jo.lee@gmail.com", verified: true });
  const { answer } = await codeSignIn("JoLee+code@gmail.com");

  expect(await accountOf(google)).toMatchObject({ id: idOf("jo.lee@gmail.com") });
  expect(await accountOf(answer)).toMatchObject({ id: idOf("jo.lee@gmail.com"), email: "jo.lee@gmail.com" });
});

test.each([
  ["no body", undefined],
  ["no address", {}],
  ["not an address", { email: "jane" }],
  ["an address with a space", { email: "jane roe@example.com" }],
  ["a number", { email: 7 }],
  ["another field beside it", { email: "jane@example.com", name: "Jane" }],
  ["an address over 254 characters", { email: `${"a".repeat(250)}@example.com` }],
])("asking for a code with %s is refused as a bad address, and asks the provider nothing", async (_, body) => {
  const answer = await server.post("/api/v1/auth/code", body);

  expect([answer.status, await answer.json()]).toEqual([400, { error: "bad-address" }]);
  expect(answer.headers.getSetCookie()).toEqual([]);
});

test("both calls refuse another origin", async () => {
  for (const path of ["/api/v1/auth/code", "/api/v1/auth/code/sign-in"]) {
    const answer = await server.app.request(path, { method: "POST", headers: { Origin: "http://other.test", "Content-Type": "application/json" }, body: "{}" });
    expect([answer.status, await answer.json()]).toEqual([403, { error: "bad-origin" }]);
  }
});

test("a wrong code is refused and the right one then signs in", async () => {
  // Codes are six digits, so seven never match.
  const { answer, offer } = await codeSignIn("wrong-first@example.com", "1234567");

  expect([answer.status, await answer.json()]).toEqual([401, { error: "wrong-code" }]);
  expect((await offer((await server.codes.sent("wrong-first@example.com")).code)).status).toBe(204);
});

test("a code tried three times wrongly, and an expired one, are answered code-expired", async () => {
  const tried = await codeSignIn("tried@example.com", "1");
  const right = (await server.codes.sent("tried@example.com")).code;
  await tried.offer("2");
  await tried.offer("3");
  const fourth = await tried.offer(right);
  expect([fourth.status, await fourth.json()]).toEqual([401, { error: "code-expired" }]);

  const asked = await askCode("late@example.com");
  await server.codes.expire("late@example.com");
  const late = await server.post("/api/v1/auth/code/sign-in", { code: (await server.codes.sent("late@example.com")).code }, cookiesOf(asked));
  expect([late.status, await late.json()]).toEqual([401, { error: "code-expired" }]);
});

test("a code offered from a browser that did not ask, or with a cookie of another use, is refused, and no session is set", async () => {
  await askCode("elsewhere@example.com");
  const { code } = await server.codes.sent("elsewhere@example.com");
  const sessionCookie = cookiesOf(await server.signIn({ subject: "email|other", email: "other@example.com", verified: true })).replace("rd_session=", "rd_code=");

  for (const cookie of [undefined, sessionCookie]) {
    const answer = await server.post("/api/v1/auth/code/sign-in", { code }, cookie);
    expect([answer.status, await answer.json()]).toEqual([401, { error: "code-expired" }]);
    expect(answer.headers.getSetCookie().some((line) => line.startsWith("rd_session="))).toBe(false);
  }
  expect(accountByEmail(server.db, "elsewhere@example.com")).toBeUndefined();
});

test.each([
  ["an address beside the code", { code: "123456", email: "x@example.com" }],
  ["letters", { code: "12ab56" }],
  ["no code", {}],
])("a sign-in body with %s is a bad request", async (_, body) => {
  const answer = await server.post("/api/v1/auth/code/sign-in", body, cookiesOf(await askCode("body@example.com")));
  expect([answer.status, await answer.json()]).toEqual([400, { error: "bad-request" }]);
});

test("the provider's limit is too-many-codes, and a provider that does not answer is provider-unreachable, for either call", async () => {
  await server.codes.nextAnswer("limited@example.com", 429);
  const limited = await askCode("limited@example.com");
  expect([limited.status, await limited.json()]).toEqual([429, { error: "too-many-codes" }]);
  expect(limited.headers.getSetCookie()).toEqual([]);

  await server.codes.nextAnswer("down@example.com", 503);
  const down = await askCode("down@example.com");
  expect([down.status, await down.json()]).toEqual([502, { error: "provider-unreachable" }]);

  const cookie = cookiesOf(await askCode("later@example.com"));
  const { code } = await server.codes.sent("later@example.com");
  await server.codes.nextAnswer("later@example.com", 429);
  const tooMany = await server.post("/api/v1/auth/code/sign-in", { code }, cookie);
  expect([tooMany.status, await tooMany.json()]).toEqual([429, { error: "too-many-codes" }]);
  await server.codes.nextAnswer("later@example.com", 503);
  const gone = await server.post("/api/v1/auth/code/sign-in", { code }, cookie);
  expect([gone.status, await gone.json()]).toEqual([502, { error: "provider-unreachable" }]);
});

test("a provider that cannot be reached at all is provider-unreachable for both calls", async () => {
  const unreachable = await startTestServer({ issuer: "http://127.0.0.1:9/" });
  try {
    const asked = await unreachable.post("/api/v1/auth/code", { email: "nowhere@example.com" });
    expect([asked.status, await asked.json()]).toEqual([502, { error: "provider-unreachable" }]);
    const cookie = cookiesOf(await server.post("/api/v1/auth/code", { email: "nowhere@example.com" }));
    // The test servers share their secret, so the other server's cookie is good here.
    const offered = await unreachable.post("/api/v1/auth/code/sign-in", { code: "123456" }, cookie);
    expect([offered.status, await offered.json()]).toEqual([502, { error: "provider-unreachable" }]);
  } finally {
    await unreachable.close();
  }
});

test("an identity token that does not check against the provider's keys is refused as sign-in-failed", async () => {
  // The token answer is replaced by one signed with a key the provider does not publish.
  const realFetch = globalThis.fetch;
  const { SignJWT, generateKeyPair } = await import("jose");
  const { privateKey } = await generateKeyPair("ES256");
  const forged = await new SignJWT({ email: "forged@example.com" })
    .setProtectedHeader({ alg: "ES256", kid: "stand-in" })
    .setIssuer(server.issuer)
    .setAudience("test-client")
    .setSubject("email|forged")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const cookie = cookiesOf(await askCode("forged@example.com"));
  globalThis.fetch = async (input, init) =>
    String(input).endsWith("/oauth/token") ? Response.json({ access_token: "x", token_type: "Bearer", id_token: forged }) : realFetch(input, init);
  try {
    const answer = await server.post("/api/v1/auth/code/sign-in", { code: "123456" }, cookie);
    expect([answer.status, await answer.json()]).toEqual([502, { error: "sign-in-failed" }]);
    expect(accountByEmail(server.db, "forged@example.com")).toBeUndefined();
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the server's log of both calls holds neither the address nor the code", async () => {
  const cookie = cookiesOf(await askCode("logged-person@example.com"));
  const { code } = await server.codes.sent("logged-person@example.com");
  expect((await server.post("/api/v1/auth/code/sign-in", { code }, cookie)).status).toBe(204);

  expect(server.logged.filter((line) => line.includes(" POST /api/v1/auth/code")).length).toBeGreaterThanOrEqual(2);
  expect(server.logged.some((line) => line.includes("logged-person") || line.includes(code))).toBe(false);
  expect(recent(server.db, idOf("logged-person@example.com"), 10).some(({ detail }) => detail.includes("logged-person"))).toBe(false);
});

test("the person's IP address goes to the provider in auth0-forwarded-for, from the trusted header only when one is named", async () => {
  const proxied = await startTestServer({ clientIpHeader: "fly-client-ip" });
  try {
    const ask = (to: TestServer, headers: Record<string, string>) =>
      to.app.request("/api/v1/auth/code", { method: "POST", headers: { Origin: publicUrl, "Content-Type": "application/json", ...headers }, body: JSON.stringify({ email: "ip@example.com" }) });

    await ask(proxied, { "Fly-Client-IP": "198.51.100.7", "X-Forwarded-For": "203.0.113.9" });
    expect((await proxied.codes.sent("ip@example.com")).forwardedFor).toBe("198.51.100.7");

    // With no header named, only the connection counts, and a route test has none.
    await ask(server, { "Fly-Client-IP": "198.51.100.7", "X-Forwarded-For": "203.0.113.9", "auth0-forwarded-for": "203.0.113.9" });
    expect((await server.codes.sent("ip@example.com")).forwardedFor).toBeNull();
  } finally {
    await proxied.close();
  }
});
