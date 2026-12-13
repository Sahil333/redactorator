import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import {
  allowInsecureRequests,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  type Configuration,
} from "openid-client";
import { clientIp } from "./clientIp";
import type { Provider } from "./config";
import type { Db } from "./db";
import { record, type SignInMethod } from "./events";
import { accountFor } from "./identity";
import { requireOwnOrigin, type sessions, type tokens } from "./session";

// The only file that speaks the provider's protocol: OpenID Connect's code flow, with state, nonce
// and PKCE, for Google; Auth0's passwordless calls for the emailed code. Moving to another provider
// changes this file and the `identities` rows.

const signInCookie = "rd_signin";
const signInLifetime = 10 * 60;
const signInCookieOptions = { httpOnly: true, secure: true, sameSite: "Lax", path: "/api/v1/auth" } as const;
const callbackPath = "/api/v1/auth/callback";

// The address an emailed code was sent to, so that only the browser that asked can use the code.
const codeCookie = "rd_code";
const codeCookieOptions = { httpOnly: true, secure: true, sameSite: "Lax", path: "/api/v1/auth/code" } as const;
const providerLimit = 10_000;
const otpGrant = "http://auth0.com/oauth/grant-type/passwordless/otp";

/** Auth0 names a subject by its connection: `email|…` for an emailed code, `google-oauth2|…` for Google. */
function methodOf(subject: string): SignInMethod {
  if (subject.startsWith("email|")) return "email";
  if (subject.startsWith("google-oauth2|")) return "google";
  return "other";
}

/**
 * Whether the person showed the address is theirs. Finishing an emailed code proves it by itself,
 * whatever the provider's flag says; any other way counts only when the provider reports the
 * address verified.
 */
const provenBy = (method: SignInMethod, verified: unknown): boolean => method === "email" || verified === true;

/**
 * Sends the browser back to the app with why its sign-in was refused, a fixed word the app shows
 * on its sign-in page: the provider's answer did not check, or the address is not proven.
 */
const refused = (c: Context, why: "sign-in-failed" | "address-unproven") => c.redirect(`/?refused=${why}`, 302);

interface SignInState {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

/** One sign-in's values, from the claims of its cookie. */
function signInState(claims: JWTPayload | undefined): SignInState | undefined {
  const { state, nonce, verifier } = claims ?? {};
  return typeof state === "string" && typeof nonce === "string" && typeof verifier === "string" ? { state, nonce, verifier } : undefined;
}

/** What the emailed-code calls answer besides success, each a fixed word the app's page shows. */
type CodeRefusal = "wrong-code" | "code-expired" | "too-many-codes" | "provider-unreachable" | "sign-in-failed";

const refusalStatus = { "wrong-code": 401, "code-expired": 401, "too-many-codes": 429, "provider-unreachable": 502, "sign-in-failed": 502 } as const;

const refusedCode = (c: Context, why: CodeRefusal) => c.json({ error: why }, refusalStatus[why]);

/** The single field `name` of a JSON body that holds nothing else, if it is a string. */
function onlyField(body: unknown, name: string): string | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const keys = Object.keys(body);
  const value: unknown = Reflect.get(body, name);
  return keys.length === 1 && keys[0] === name && typeof value === "string" ? value : undefined;
}

const isAddress = (value: string): boolean => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * What Auth0's token call answered for an emailed code. Its documentation names no error for a
 * wrong or expired code; it answers `invalid_grant` with a description, which tells an expired code
 * or one tried too often from a wrong one.
 */
async function otpRefusal(answer: Response): Promise<CodeRefusal> {
  if (answer.status === 429) {
    await answer.body?.cancel();
    return "too-many-codes";
  }
  const body: unknown = await answer.json().catch(() => undefined);
  const error: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "error") : undefined;
  const description: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "error_description") : undefined;
  if (error !== "invalid_grant") return "provider-unreachable";
  return typeof description === "string" && /expired|maximum number of attempts/i.test(description) ? "code-expired" : "wrong-code";
}

interface AuthSettings {
  readonly db: Db;
  readonly provider: Provider;
  readonly publicUrl: string;
  readonly clientIpHeader: string | undefined;
  readonly signed: ReturnType<typeof tokens>;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/** `auth/google`, `auth/start`, `auth/callback`, `auth/code`, `auth/code/sign-in` and `auth/signout`, under `/api/v1/auth`. */
export function authRoutes({ db, provider, publicUrl, clientIpHeader, signed, session, now }: AuthSettings): Hono {
  // Fetched on first use, so the server starts while the provider is unreachable; a failed fetch is tried again next time.
  let configured: Promise<Configuration> | undefined;
  const providerConfig = () =>
    (configured ??= discovery(new URL(provider.issuer), provider.clientId, provider.clientSecret, undefined, provider.allowHttp ? { execute: [allowInsecureRequests] } : undefined).catch(
      (error: unknown) => {
        configured = undefined;
        throw error;
      },
    ));
  let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

  /** One of Auth0's calls for the emailed code, with the client's secret and the person's IP address; undefined with no answer in time. */
  async function askProvider(c: Context, url: string, body: string, contentType: string): Promise<Response | undefined> {
    const ip = clientIp(c, clientIpHeader);
    try {
      return await fetch(url, {
        method: "POST",
        headers: { "Content-Type": contentType, ...(ip !== undefined && { "auth0-forwarded-for": ip }) },
        body,
        signal: AbortSignal.timeout(providerLimit),
      });
    } catch {
      return undefined;
    }
  }

  /** The subject and address of an identity token from the token call, once its signature, issuer, audience and expiry check. */
  async function checkedIdentity(config: Configuration, idToken: unknown): Promise<{ readonly subject: string; readonly email: unknown } | undefined> {
    const { issuer, jwks_uri: keysAt } = config.serverMetadata();
    if (typeof idToken !== "string" || keysAt === undefined) return undefined;
    keys ??= createRemoteJWKSet(new URL(keysAt));
    try {
      const { payload } = await jwtVerify(idToken, keys, { issuer, audience: provider.clientId, requiredClaims: ["sub", "exp"] });
      return payload.sub === undefined ? undefined : { subject: payload.sub, email: payload.email };
    } catch {
      return undefined;
    }
  }

  /** Starts the code flow at the provider; with `connection`, the provider goes straight on to that way of signing in. */
  async function begin(c: Context, connection: string | undefined) {
    let config: Configuration;
    try {
      config = await providerConfig();
    } catch {
      return refused(c, "sign-in-failed");
    }
    const state = randomState();
    const nonce = randomNonce();
    const verifier = randomPKCECodeVerifier();
    setCookie(c, signInCookie, await signed.sign("signin", { state, nonce, verifier }, signInLifetime), { ...signInCookieOptions, maxAge: signInLifetime });
    const to = buildAuthorizationUrl(config, {
      redirect_uri: `${publicUrl}${callbackPath}`,
      scope: "openid email",
      state,
      nonce,
      code_challenge: await calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      ...(connection !== undefined && { connection }),
    });
    return c.redirect(to.href, 302);
  }

  const routes = new Hono();

  routes.get("/google", (c) => begin(c, "google-oauth2"));
  // Auth0's own page, which the app links to nowhere: the real suite's password user signs in through it.
  routes.get("/start", (c) => begin(c, undefined));

  routes.get("/callback", async (c) => {
    const started = signInState(await signed.check("signin", getCookie(c, signInCookie)));
    deleteCookie(c, signInCookie, signInCookieOptions);
    if (started === undefined) return refused(c, "sign-in-failed");
    let claims;
    try {
      // The address the provider sent the browser back to, which is the app's own and not the one this server listens on.
      const returned = new URL(`${callbackPath}${new URL(c.req.url).search}`, publicUrl);
      const answer = await authorizationCodeGrant(await providerConfig(), returned, {
        expectedState: started.state,
        expectedNonce: started.nonce,
        pkceCodeVerifier: started.verifier,
        idTokenExpected: true,
      });
      claims = answer.claims();
    } catch {
      return refused(c, "sign-in-failed");
    }
    if (claims === undefined) return refused(c, "sign-in-failed");
    const method = methodOf(claims.sub);
    const email = typeof claims.email === "string" ? claims.email : undefined;
    const account = accountFor(db, { subject: claims.sub, email, proven: provenBy(method, claims.email_verified), method }, now());
    if (account === "unproven") return refused(c, "address-unproven");
    record(db, account.id, now(), "signed-in", { method });
    await session.start(c, account.id);
    return c.redirect("/", 302);
  });

  // The answer is the same whether or not the address has an account: nothing here looks.
  routes.post("/code", requireOwnOrigin(publicUrl), async (c) => {
    const email = onlyField(await c.req.json().catch(() => undefined), "email");
    if (email === undefined || !isAddress(email)) return c.json({ error: "bad-address" }, 400);
    const body = JSON.stringify({ client_id: provider.clientId, client_secret: provider.clientSecret, connection: "email", email, send: "code" });
    const answer = await askProvider(c, new URL("passwordless/start", provider.issuer).href, body, "application/json");
    // Nothing of the answer but its status is read; an unread body would hold its connection open.
    await answer?.body?.cancel();
    if (answer?.status === 429) return refusedCode(c, "too-many-codes");
    if (answer?.status !== 200) return refusedCode(c, "provider-unreachable");
    setCookie(c, codeCookie, await signed.sign("code", { email }, signInLifetime), { ...codeCookieOptions, maxAge: signInLifetime });
    return c.body(null, 204);
  });

  routes.post("/code/sign-in", requireOwnOrigin(publicUrl), async (c) => {
    const code = onlyField(await c.req.json().catch(() => undefined), "code");
    if (code === undefined || !/^\d{1,32}$/.test(code)) return c.json({ error: "bad-request" }, 400);
    const sentTo = (await signed.check("code", getCookie(c, codeCookie)))?.email;
    if (typeof sentTo !== "string") return refusedCode(c, "code-expired");
    let config: Configuration;
    try {
      config = await providerConfig();
    } catch {
      return refusedCode(c, "provider-unreachable");
    }
    const form = new URLSearchParams({
      grant_type: otpGrant,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      username: sentTo,
      otp: code,
      realm: "email",
      scope: "openid email",
      // Auth0 requires a registered callback address for this grant, though it sends no browser there.
      redirect_uri: `${publicUrl}${callbackPath}`,
    }).toString();
    const answer = await askProvider(c, config.serverMetadata().token_endpoint ?? "", form, "application/x-www-form-urlencoded");
    if (answer === undefined) return refusedCode(c, "provider-unreachable");
    if (answer.status !== 200) return refusedCode(c, await otpRefusal(answer));
    const tokens: unknown = await answer.json().catch(() => undefined);
    const identity = await checkedIdentity(config, typeof tokens === "object" && tokens !== null ? Reflect.get(tokens, "id_token") : undefined);
    // The token must be an emailed code's, for the address the code went to.
    const sameAddress = identity !== undefined && (identity.email === undefined || (typeof identity.email === "string" && identity.email.toLowerCase() === sentTo.toLowerCase()));
    if (identity === undefined || methodOf(identity.subject) !== "email" || !sameAddress) return refusedCode(c, "sign-in-failed");
    const account = accountFor(db, { subject: identity.subject, email: sentTo, proven: true, method: "email" }, now());
    if (account === "unproven") return refusedCode(c, "sign-in-failed");
    record(db, account.id, now(), "signed-in", { method: "email" });
    deleteCookie(c, codeCookie, codeCookieOptions);
    await session.start(c, account.id);
    return c.body(null, 204);
  });

  routes.post("/signout", requireOwnOrigin(publicUrl), (c) => {
    session.end(c);
    return c.body(null, 204);
  });

  return routes;
}
