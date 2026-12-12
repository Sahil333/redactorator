import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

// A small OpenID Connect provider standing in for Auth0 in the tests: its sign-in address sends the
// browser straight back with a code, for the identity the test names in that address.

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

/** The client the stand-in knows, and where it listens: `127.0.0.1:4174` under Playwright, a free port (0) in a unit test. */
export interface StandInSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly port: number;
}

export async function startOidcStandIn({ clientId, clientSecret, port }: StandInSettings): Promise<{ readonly issuer: string; readonly close: () => Promise<void> }> {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const kid = "stand-in";
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  const pending = new Map<string, Pending>();
  let issuer = "";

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
    const code = randomBytes(16).toString("hex");
    pending.set(code, { identity: { subject, email, verified: verified === "true" }, nonce: query.nonce, challenge: query.code_challenge, redirectUri: query.redirect_uri });
    const back = new URL(query.redirect_uri);
    back.searchParams.set("code", code);
    if (query.state !== undefined) back.searchParams.set("state", query.state);
    return c.redirect(back.href, 302);
  });

  app.post("/oauth/token", async (c) => {
    const form = await c.req.parseBody();
    const basic = c.req.header("Authorization")?.match(/^Basic (.+)$/)?.[1];
    const [id, secret] = basic === undefined ? [form.client_id, form.client_secret] : Buffer.from(basic, "base64").toString().split(":").map(decodeURIComponent);
    const code = typeof form.code === "string" ? form.code : "";
    const sent = pending.get(code);
    pending.delete(code);
    const verifier = typeof form.code_verifier === "string" ? form.code_verifier : "";
    const proven = sent !== undefined && createHash("sha256").update(verifier).digest("base64url") === sent.challenge;
    if (id !== clientId || secret !== clientSecret) return c.json({ error: "invalid_client" }, 401);
    if (form.grant_type !== "authorization_code" || !proven || form.redirect_uri !== sent.redirectUri) return c.json({ error: "invalid_grant" }, 400);
    const now = Math.floor(Date.now() / 1000);
    const idToken = await new SignJWT({ email: sent.identity.email, email_verified: sent.identity.verified, ...(sent.nonce !== undefined && { nonce: sent.nonce }) })
      .setProtectedHeader({ alg: "ES256", kid })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setSubject(sent.identity.subject)
      .setIssuedAt(now)
      .setExpirationTime(now + lifetime)
      .sign(privateKey);
    return c.json({ access_token: randomBytes(16).toString("hex"), token_type: "Bearer", expires_in: lifetime, id_token: idToken });
  });

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
  await new Promise((listening) => server.once("listening", listening));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the stand-in has no port");
  issuer = `http://127.0.0.1:${(address satisfies AddressInfo).port}/`;
  return { issuer, close: () => new Promise((closed) => server.close(() => closed())) };
}
