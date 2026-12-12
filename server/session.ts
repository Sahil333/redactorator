import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import type { Db } from "./db";
import { accountById, type Account } from "./identity";

const day = 24 * 60 * 60;
const sessionLifetime = 30 * day;
const sessionCookie = "rd_session";
// Only calls to /api carry it: never a request for the app's files or the model's pieces.
const sessionCookieOptions = { httpOnly: true, secure: true, sameSite: "Lax", path: "/api" } as const;

/** What a request's handler may know of its signed-in account. */
export type SignedIn = { Variables: { account: Account } };

/**
 * Short tokens signed with the server's secret, each for one `use`, so a token made for one
 * cookie is refused in another. Times are seconds since 1970.
 */
export function tokens(secret: string, now: () => number) {
  const key = new TextEncoder().encode(secret);
  return {
    sign: (use: string, claims: JWTPayload, lifetime: number): Promise<string> =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "HS256" })
        .setAudience(use)
        .setIssuedAt(now())
        .setExpirationTime(now() + lifetime)
        .sign(key),
    /** The token's claims, or undefined for a token that is not ours, not for `use`, or past its time. */
    check: async (use: string, token: string | undefined): Promise<JWTPayload | undefined> => {
      if (token === undefined) return undefined;
      try {
        return (await jwtVerify(token, key, { algorithms: ["HS256"], audience: use, currentDate: new Date(now() * 1000) })).payload;
      } catch {
        return undefined;
      }
    },
  };
}

type Tokens = ReturnType<typeof tokens>;

/** The session cookie: an account id, signed, good for 30 days from sign-in and not renewed. */
export function sessions(db: Db, signed: Tokens) {
  /** The account of a request's good cookie, if that account still exists. */
  const accountOf = async (c: Context): Promise<Account | undefined> => {
    const subject = (await signed.check("session", getCookie(c, sessionCookie)))?.sub;
    return subject === undefined ? undefined : accountById(db, subject);
  };
  return {
    start: async (c: Context, accountId: string): Promise<void> => {
      setCookie(c, sessionCookie, await signed.sign("session", { sub: accountId }, sessionLifetime), { ...sessionCookieOptions, maxAge: sessionLifetime });
    },
    end: (c: Context): void => {
      deleteCookie(c, sessionCookie, sessionCookieOptions);
    },
    accountOf,
    /** Lets a request on only with a good cookie of an account that still exists; otherwise answers 401. */
    requireAccount: (async (c, next) => {
      const account = await accountOf(c);
      if (account === undefined) return c.json({ error: "signed-out" }, 401);
      c.set("account", account);
      await next();
    }) satisfies MiddlewareHandler<SignedIn>,
  };
}

/**
 * Answers 403 to a call whose `Origin` is not the app's own. The cookie's same-site rule works per
 * site, not per origin, so another port on the same host would pass it.
 */
export const requireOwnOrigin =
  (publicUrl: string): MiddlewareHandler =>
  async (c, next) => {
    if (c.req.header("Origin") !== publicUrl) return c.json({ error: "bad-origin" }, 403);
    await next();
  };
