import { createHash, randomBytes, randomInt } from "node:crypto";
import { Hono, type Context } from "hono";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { listen } from "./listen";

// A small OpenID Connect provider standing in for Auth0 in the tests: its sign-in address sends the
// browser straight back with a code, for the identity the test names in that address. It also does
// what Auth0 does for an emailed code (`passwordless/start` and the passwordless grant), keeping
// each code for the test to read under `/test/`, where nothing is mailed.

/** Who the next sign-in reports, set by the test in the sign-in address. */
export interface StandInIdentity {
  /** Auth0's id for one way of signing in: `google-oauth2|…`, `email|…` or `auth0|…`. */
  readonly subject: string;
  readonly email: string;
  readonly verified: boolean;
}

/** `authorizeUrl`, the provider's sign-in address the server redirected to, naming who signs in. */
export function signingInAs(authorizeUrl: string, { subject, email, verified }: StandInIdentity): string {
  const url = new URL(authorizeUrl);
  url.searchParams.set("test_subject", subject);
  url.searchParams.set("test_email", email);
  url.searchParams.set("test_verified", String(verified));
  return url.href;
}

interface Pending {
  readonly identity: StandInIdentity;
  readonly nonce: string | undefined;
  readonly challenge: string;
  readonly redirectUri: string;
}

const lifetime = 5 * 60;

/** Auth0's defaults for an emailed code: it lasts three minutes and allows three wrong tries. */
const codeLifetime = 3 * 60;
const codeTries = 3;
const otpGrant = "http://auth0.com/oauth/grant-type/passwordless/otp";

interface SentCode {
  readonly code: string;
  readonly expires: number;
  tries: number;
  /** The `auth0-forwarded-for` the request for it carried. */
  readonly forwardedFor: string | undefined;
}

/**
 * What Auth0 is reported to answer to the token call for a code it does not take. Its documentation
 * names no error words, so these are unconfirmed; the owner checks them by hand (tests/real/README.md).
 */
const codeErrors = {
  wrong: "Wrong email or verification code.",
  expired: "The verification code has expired. Please try to login again.",
  tried: "You've reached the maximum number of attempts. Please try to login again.",
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A form body's fields, each read with a check of its type. */
type Form = Readonly<Record<string, unknown>>;

/** The client the stand-in knows, and where it listens: `127.0.0.1:4174` under Playwright, a free port (0) in a unit test. */
interface StandInSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly port: number;
}

export async function startOidcStandIn({ clientId, clientSecret, port }: StandInSettings): Promise<{ readonly issuer: string; readonly close: () => Promise<void> }> {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const kid = "stand-in";
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  const pending = new Map<string, Pending>();
  // By address in lower case: the newest code sent, and the answer the next request about it gets in place of the usual one.
  const codes = new Map<string, SentCode>();
  const nextAnswers = new Map<string, 429 | 503>();
  let issuer = "";

  const signedIdToken = (subject: string, claims: Record<string, unknown>) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setSubject(subject)
      .setIssuedAt(nowSeconds())
      .setExpirationTime(nowSeconds() + lifetime)
      .sign(privateKey);

  /** The answer the test set for the next request about `address`, used once. */
  const takeNextAnswer = (address: string) => {
    const status = nextAnswers.get(address);
    nextAnswers.delete(address);
    return status;
  };

  const app = new Hono();
  app.get("/.well-known/openid-configuration", (c) =>
    c.json({
      issuer,
      authorization_endpoint: `${issuer}authorize`,
      token_endpoint: `${issuer}oauth/token`,
      jwks_uri: `${issuer}.well-known/jwks.json`,
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["ES256"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    }),
  );
  app.get("/.well-known/jwks.json", (c) => c.json({ keys: [jwk] }));

  app.get("/authorize", (c) => {
    const query = c.req.query();
    const { test_subject: subject, test_email: email, test_verified: verified } = query;
    if (query.client_id !== clientId || query.response_type !== "code" || query.code_challenge_method !== "S256") return c.text("bad request", 400);
    if (query.redirect_uri === undefined || query.code_challenge === undefined || subject === undefined || email === undefined) return c.text("no identity named", 400);
    // Auth0 goes straight on to the connection named; the stand-in reports only an identity of that connection.
    if (query.connection !== undefined && !subject.startsWith(`${query.connection}|`)) return c.text("the identity is not of the connection named", 400);
    const code = randomBytes(16).toString("hex");
    pending.set(code, { identity: { subject, email, verified: verified === "true" }, nonce: query.nonce, challenge: query.code_challenge, redirectUri: query.redirect_uri });
    const back = new URL(query.redirect_uri);
    back.searchParams.set("code", code);
    if (query.state !== undefined) back.searchParams.set("state", query.state);
    return c.redirect(back.href, 302);
  });

  app.post("/passwordless/start", async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const field = (name: string): unknown => (typeof body === "object" && body !== null ? Reflect.get(body, name) : undefined);
    const email = field("email");
    if (field("client_id") !== clientId || field("client_secret") !== clientSecret) return c.json({ error: "invalid_client" }, 401);
    if (field("connection") !== "email" || field("send") !== "code" || typeof email !== "string") return c.json({ error: "bad.request" }, 400);
    const address = email.toLowerCase();
    const status = takeNextAnswer(address);
    if (status === 429) return c.json({ error: "too_many_requests", error_description: "Too many requests" }, 429);
    if (status === 503) return c.text("unavailable", 503);
    // As Auth0 does, a new code replaces the one before.
    codes.set(address, { code: String(randomInt(0, 1_000_000)).padStart(6, "0"), expires: nowSeconds() + codeLifetime, tries: 0, forwardedFor: c.req.header("auth0-forwarded-for") });
    return c.json({ _id: randomBytes(12).toString("hex"), email: address, email_verified: false });
  });

  /** Auth0's verdict on `otp` for `address`: right, or why not, a wrong try counted as Auth0 counts it. */
  const checkCode = (address: string, otp: string): keyof typeof codeErrors | "right" => {
    const sent = codes.get(address);
    if (sent === undefined) return "wrong";
    if (sent.tries >= codeTries) return "tried";
    if (nowSeconds() > sent.expires) return "expired";
    if (otp !== sent.code) {
      sent.tries += 1;
      return "wrong";
    }
    codes.delete(address);
    return "right";
  };

  /** The passwordless grant: an identity token for the address an emailed code went to, or Auth0's refusal. */
  const otpGrantAnswer = async (c: Context, form: Form) => {
    if (form.client_id !== clientId || form.client_secret !== clientSecret) return c.json({ error: "invalid_client" }, 401);
    if (form.realm !== "email" || typeof form.username !== "string" || typeof form.otp !== "string" || typeof form.redirect_uri !== "string") return c.json({ error: "invalid_request" }, 400);
    const address = form.username.toLowerCase();
    const status = takeNextAnswer(address);
    if (status === 429) return c.json({ error: "too_many_attempts", error_description: "Too many requests" }, 429);
    if (status === 503) return c.text("unavailable", 503);
    const verdict = checkCode(address, form.otp);
    if (verdict !== "right") return c.json({ error: "invalid_grant", error_description: codeErrors[verdict] }, 403);
    const subject = `email|${createHash("sha256").update(address).digest("hex").slice(0, 24)}`;
    const idToken = await signedIdToken(subject, { email: address, email_verified: true });
    return c.json({ access_token: randomBytes(16).toString("hex"), token_type: "Bearer", expires_in: lifetime, id_token: idToken });
  };

  /** The code flow's grant: an identity token for the code the sign-in address gave out, once the client and PKCE check. */
  const codeGrantAnswer = async (c: Context, form: Form) => {
    const basic = c.req.header("Authorization")?.match(/^Basic (.+)$/)?.[1];
    const [id, secret] = basic === undefined ? [form.client_id, form.client_secret] : Buffer.from(basic, "base64").toString().split(":").map(decodeURIComponent);
    const code = typeof form.code === "string" ? form.code : "";
    const sent = pending.get(code);
    pending.delete(code);
    const verifier = typeof form.code_verifier === "string" ? form.code_verifier : "";
    const proven = sent !== undefined && createHash("sha256").update(verifier).digest("base64url") === sent.challenge;
    if (id !== clientId || secret !== clientSecret) return c.json({ error: "invalid_client" }, 401);
    if (form.grant_type !== "authorization_code" || !proven || form.redirect_uri !== sent.redirectUri) return c.json({ error: "invalid_grant" }, 400);
    const idToken = await signedIdToken(sent.identity.subject, { email: sent.identity.email, email_verified: sent.identity.verified, ...(sent.nonce !== undefined && { nonce: sent.nonce }) });
    return c.json({ access_token: randomBytes(16).toString("hex"), token_type: "Bearer", expires_in: lifetime, id_token: idToken });
  };

  app.post("/oauth/token", async (c) => {
    const form = await c.req.parseBody();
    return form.grant_type === otpGrant ? otpGrantAnswer(c, form) : codeGrantAnswer(c, form);
  });

  // The test's controls: the code sent to an address and the IP address its request named; making it expire; the next answer about an address.
  app.get("/test/code", (c) => {
    const sent = codes.get((c.req.query("email") ?? "").toLowerCase());
    return sent === undefined ? c.json({ error: "no code sent" }, 404) : c.json({ code: sent.code, forwardedFor: sent.forwardedFor ?? null });
  });
  app.post("/test/expire", async (c) => {
    const body: unknown = await c.req.json();
    const address = String(typeof body === "object" && body !== null ? Reflect.get(body, "email") : "").toLowerCase();
    const sent = codes.get(address);
    if (sent === undefined) return c.json({ error: "no code sent" }, 404);
    codes.set(address, { ...sent, expires: 0 });
    return c.body(null, 204);
  });
  app.post("/test/next-answer", async (c) => {
    const body: unknown = await c.req.json();
    const email = typeof body === "object" && body !== null ? Reflect.get(body, "email") : undefined;
    const status = typeof body === "object" && body !== null ? Reflect.get(body, "status") : undefined;
    if (typeof email !== "string" || (status !== 429 && status !== 503)) return c.json({ error: "bad request" }, 400);
    nextAnswers.set(email.toLowerCase(), status);
    return c.body(null, 204);
  });

  const listening = await listen(app, port);
  issuer = listening.origin;
  return { issuer, close: listening.close };
}

/** The sign-in stand-in's controls for the emailed code, at its address `issuer`. */
export function codeControls(issuer: string) {
  const send = async (path: string, body: object) => {
    const answer = await fetch(new URL(`test/${path}`, issuer), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!answer.ok) throw new Error(`The sign-in stand-in answered ${answer.status} to ${path}`);
  };
  return {
    /** The newest code sent to `email`, and the `auth0-forwarded-for` its request carried, if any. */
    sent: async (email: string): Promise<{ readonly code: string; readonly forwardedFor: string | null }> => {
      const answer = await fetch(new URL(`test/code?${new URLSearchParams({ email })}`, issuer));
      const body: unknown = await answer.json();
      const code = typeof body === "object" && body !== null ? Reflect.get(body, "code") : undefined;
      const forwardedFor = typeof body === "object" && body !== null ? Reflect.get(body, "forwardedFor") : undefined;
      if (typeof code !== "string") throw new Error(`No code was sent to ${email}`);
      return { code, forwardedFor: typeof forwardedFor === "string" ? forwardedFor : null };
    },
    /** Makes the newest code sent to `email` expire. */
    expire: (email: string) => send("expire", { email }),
    /** Has the next request about `email` answered with Auth0's limit (429) or not at all (503). */
    nextAnswer: (email: string, status: 429 | 503) => send("next-answer", { email, status }),
  };
}
