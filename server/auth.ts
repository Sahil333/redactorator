import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { JWTPayload } from "jose";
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
import type { Provider } from "./config";
import type { Db } from "./db";
import { record, type SignInMethod } from "./events";
import { accountFor } from "./identity";
import { requireOwnOrigin, type sessions, type tokens } from "./session";

// The only file that speaks the provider's protocol (OpenID Connect's code flow, with state, nonce
// and PKCE). Moving to another provider changes this file and the `identities` rows.

const signInCookie = "rd_signin";
const signInLifetime = 10 * 60;
const signInCookieOptions = { httpOnly: true, secure: true, sameSite: "Lax", path: "/api/v1/auth" } as const;
const callbackPath = "/api/v1/auth/callback";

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

interface AuthSettings {
  readonly db: Db;
  readonly provider: Provider;
  readonly publicUrl: string;
  readonly signed: ReturnType<typeof tokens>;
  readonly session: ReturnType<typeof sessions>;
  readonly now: () => number;
}

/** `auth/start`, `auth/callback` and `auth/signout`, under `/api/v1/auth`. */
export function authRoutes({ db, provider, publicUrl, signed, session, now }: AuthSettings): Hono {
  // Fetched on first use, so the server starts while the provider is unreachable; a failed fetch is tried again next time.
  let configured: Promise<Configuration> | undefined;
  const providerConfig = () =>
    (configured ??= discovery(new URL(provider.issuer), provider.clientId, provider.clientSecret, undefined, provider.allowHttp ? { execute: [allowInsecureRequests] } : undefined).catch(
      (error: unknown) => {
        configured = undefined;
        throw error;
      },
    ));

  const routes = new Hono();

  routes.get("/start", async (c) => {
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
    });
    return c.redirect(to.href, 302);
  });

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

  routes.post("/signout", requireOwnOrigin(publicUrl), (c) => {
    session.end(c);
    return c.body(null, 204);
  });

  return routes;
}
