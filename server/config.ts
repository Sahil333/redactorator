import { createPrivateKey, type KeyObject } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dataFolder } from "./models";
import { razorpayCheckout } from "./razorpay";

/** The sign-in provider, an OpenID Connect issuer: Auth0, or the stand-in in the tests. */
export interface Provider {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** Tests only: accept a provider without HTTPS. */
  readonly allowHttp: boolean;
}

/** Where the server reaches Razorpay: with its API key, at its own address or the stand-in's in the tests. */
export interface RazorpayAccess {
  /** `rzp_test_…` or `rzp_live_…`; public, since the hand-off page's form carries it. */
  readonly keyId: string;
  readonly keySecret: string;
  /** Razorpay's API address when it is not Razorpay's own: the stand-in's, in the tests. */
  readonly apiBase: URL | undefined;
}

/** Razorpay as the server uses it: its access, the webhook's secret, the rupee plan, and where the hand-off page posts. */
export interface RazorpaySettings extends RazorpayAccess {
  readonly webhookSecret: string;
  readonly planId: string;
  /** Hosted Checkout's address; its origin is the hand-off page's `form-action`. */
  readonly checkoutUrl: URL;
}

/** The key that signs the account's record, and the id the app knows it by. */
export interface RecordKey {
  readonly privateKey: KeyObject;
  readonly keyId: string;
}

/** Where the website's visits are read: Cloudflare Web Analytics, with a token that can only read analytics. */
export interface WebsiteAnalytics {
  readonly accountId: string;
  readonly siteTag: string;
  readonly token: string;
}

/** The owners' stats panel (docs/designs/sales-funnel.md). */
export interface PanelSettings {
  /** Undefined when a setting of Cloudflare's is missing or wrong: the panel then lacks the website's visits. */
  readonly website: WebsiteAnalytics | undefined;
}

/** The server's settings, read from the environment once, at start. */
export interface Config {
  readonly host: string;
  readonly port: number;
  /**
   * The port of the listener on 127.0.0.1 that takes Litestream's heartbeat, apart from `port`
   * (server/heartbeat.ts); undefined for none, and then no public answer about backups either.
   */
  readonly heartbeatPort: number | undefined;
  /** The folder of the built app: `dist`, or `dist-coverage` for the browser tests' coverage run. */
  readonly appDir: string;
  /** The data folder whose `models/published/` holds the model's pieces. */
  readonly dataFolder: string;
  /** The SQLite file. */
  readonly databasePath: string;
  /** The app's own origin, as the browser sees it: where sign-in returns to, and the only `Origin` a call may carry. */
  readonly publicUrl: string;
  readonly provider: Provider;
  /**
   * The header a proxy in front of the server sets to the browser's IP address, replacing any the
   * browser sent, in lower case; undefined to take the connection's own address.
   */
  readonly clientIpHeader: string | undefined;
  /** Signs the session cookie. */
  readonly sessionSecret: string;
  readonly record: RecordKey;
  /** Undefined when payment is off (`PAYMENT=off`): no billing route, no webhook, no sweep, every account answered paid. */
  readonly razorpay: RazorpaySettings | undefined;
  /** Undefined unless `STATS_PANEL=on`, which only a Google Cloud machine can use. */
  readonly panel: PanelSettings | undefined;
}

/** The settings the server needs whether or not payment is off. */
const serverRequired = [
  "HOST",
  "PORT",
  "APP_DIR",
  "DATABASE_PATH",
  "PUBLIC_URL",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "SESSION_SECRET",
  "RECORD_PRIVATE_KEY",
  "RECORD_KEY_ID",
];
/** The settings the server needs to take payment. */
const razorpayRequired = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_PLAN_ID"];
const razorpayAll = [...razorpayRequired, "RAZORPAY_API_BASE", "RAZORPAY_CHECKOUT_URL"];

type Env = Readonly<Record<string, string | undefined>>;

/** A setting the server cannot start without is missing, or one it read is not of its kind. */
class SettingsError extends Error {
  constructor(readonly settings: readonly string[], problem: string) {
    super(`${problem}: ${settings.join(", ")}. Settings come from the environment, or from .env for \`pnpm server\`; .env.example lists them.`);
  }
}

function missing(env: Env, names: readonly string[]): void {
  const absent = names.filter((name) => (env[name] ?? "") === "");
  if (absent.length > 0) throw new SettingsError(absent, "Missing settings");
}

/** The SQLite file, which the `account` command needs and nothing else. */
export function readDatabasePath(env: Env): string {
  missing(env, ["DATABASE_PATH"]);
  return env.DATABASE_PATH ?? "";
}

/** How the server, and the `account` command for `end`, `delete` and `sync`, reach Razorpay. A key id of neither of Razorpay's modes is refused. */
export function readRazorpayAccess(env: Env): RazorpayAccess {
  missing(env, ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"]);
  const keyId = env.RAZORPAY_KEY_ID ?? "";
  if (!keyId.startsWith("rzp_test_") && !keyId.startsWith("rzp_live_")) throw new SettingsError(["RAZORPAY_KEY_ID"], "Not a Razorpay key id (rzp_test_… or rzp_live_…)");
  const base = env.RAZORPAY_API_BASE ?? "";
  return { keyId, keySecret: env.RAZORPAY_KEY_SECRET ?? "", apiBase: base === "" ? undefined : new URL(originOf(base, "RAZORPAY_API_BASE")) };
}

/** The plan the server sells, which the `account` command needs only for `sync --all`. */
export function readRazorpayPlanId(env: Env): string {
  missing(env, ["RAZORPAY_PLAN_ID"]);
  return env.RAZORPAY_PLAN_ID ?? "";
}

/** The record's private key: a P-256 key in the PEM file `path` names. */
function recordKeyAt(path: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPrivateKey(readFileSync(path));
  } catch {
    throw new SettingsError(["RECORD_PRIVATE_KEY"], "Not the path of a readable private key");
  }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new SettingsError(["RECORD_PRIVATE_KEY"], "Not an ECDSA P-256 key");
  return key;
}

/** The origin of `value`, a URL with nothing after its host. */
function originOf(value: string, setting: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !["http:", "https:"].includes(url.protocol) || url.href !== `${url.origin}/`) throw new SettingsError([setting], "Not an address of the form https://host[:port]");
  return url.origin;
}

/**
 * Whether payment is off: `PAYMENT=off`, with no Razorpay setting beside it, since a host that holds
 * Razorpay's keys takes payment. Blank is payment on; any other value stops the server.
 */
function readPaymentOff(env: Env): boolean {
  const payment = env.PAYMENT ?? "";
  if (payment === "") return false;
  if (payment !== "off") throw new SettingsError(["PAYMENT"], "Not a value for PAYMENT (off, or leave it out)");
  const set = razorpayAll.filter((name) => (env[name] ?? "") !== "");
  if (set.length > 0) throw new SettingsError(set, "Set together with PAYMENT=off");
  return true;
}

export function readConfig(env: Env): Config {
  const paymentOff = readPaymentOff(env);
  missing(env, paymentOff ? serverRequired : [...serverRequired, ...razorpayRequired]);
  return { ...readServerConfig(env), razorpay: paymentOff ? undefined : readRazorpaySettings(env) };
}

/** The settings besides Razorpay's, once none is missing. */
function readServerConfig(env: Env): Omit<Config, "razorpay"> {
  const port = readPort(env.PORT ?? "", "PORT");
  const appDir = env.APP_DIR ?? "";
  // Served from a missing folder, the server would answer "not found" to everything and say nothing.
  if (statSync(appDir, { throwIfNoEntry: false })?.isDirectory() !== true) throw new SettingsError(["APP_DIR"], "Not a folder");
  const sessionSecret = env.SESSION_SECRET ?? "";
  // A short secret could be guessed from one cookie, and a guessed secret signs any account in.
  if (sessionSecret.length < 32) throw new SettingsError(["SESSION_SECRET"], "Shorter than 32 characters");
  return {
    host: env.HOST ?? "",
    port,
    heartbeatPort: readHeartbeatPort(env.HEARTBEAT_PORT ?? "", port),
    appDir,
    dataFolder: dataFolder(env.REDACTORATOR_DATA),
    databasePath: readDatabasePath(env),
    publicUrl: originOf(env.PUBLIC_URL ?? "", "PUBLIC_URL"),
    provider: { issuer: env.OIDC_ISSUER ?? "", clientId: env.OIDC_CLIENT_ID ?? "", clientSecret: env.OIDC_CLIENT_SECRET ?? "", allowHttp: env.OIDC_ALLOW_HTTP === "1" },
    clientIpHeader: readClientIpHeader(env.CLIENT_IP_HEADER ?? ""),
    sessionSecret,
    record: { privateKey: recordKeyAt(env.RECORD_PRIVATE_KEY ?? ""), keyId: env.RECORD_KEY_ID ?? "" },
    panel: readPanel(env),
  };
}

/** The panel's settings. A wrong one leaves the panel, or the website's visits, out: statistics never stop the server. */
function readPanel(env: Env): PanelSettings | undefined {
  if (env.STATS_PANEL !== "on") return undefined;
  const accountId = readCloudflareId(env, "CLOUDFLARE_ACCOUNT_ID");
  const siteTag = readCloudflareId(env, "CLOUDFLARE_SITE_TAG");
  const token = env.CLOUDFLARE_ANALYTICS_TOKEN ?? "";
  return { website: accountId === "" || siteTag === "" || token === "" ? undefined : { accountId, siteTag, token } };
}

/** An id of Cloudflare's, which goes into a query as it is; "" for anything else. */
function readCloudflareId(env: Env, setting: string): string {
  const id = env[setting] ?? "";
  return /^[0-9a-f]{32}$/.test(id) ? id : "";
}

function readPort(value: string, setting: string): number {
  const port = Number(value);
  if (!/^\d{1,5}$/.test(value) || port < 1 || port > 65535) throw new SettingsError([setting], "Not a port number");
  return port;
}

/** `HEARTBEAT_PORT`, a port other than the app's `port`; undefined when unset. */
function readHeartbeatPort(value: string, port: number): number | undefined {
  if (value === "") return undefined;
  const heartbeatPort = readPort(value, "HEARTBEAT_PORT");
  if (heartbeatPort === port) throw new SettingsError(["PORT", "HEARTBEAT_PORT"], "The same port for both");
  return heartbeatPort;
}

/** `CLIENT_IP_HEADER` in lower case, a header's name of letters, digits and hyphens; undefined when unset. */
function readClientIpHeader(value: string): string | undefined {
  if (value === "") return undefined;
  if (!/^[A-Za-z0-9-]+$/.test(value)) throw new SettingsError(["CLIENT_IP_HEADER"], "Not the name of a header");
  return value.toLowerCase();
}

function readRazorpaySettings(env: Env): RazorpaySettings {
  const checkout = env.RAZORPAY_CHECKOUT_URL ?? "";
  return { ...readRazorpayAccess(env), webhookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? "", planId: readRazorpayPlanId(env), checkoutUrl: readCheckoutUrl(checkout === "" ? razorpayCheckout : checkout) };
}

/** `RAZORPAY_CHECKOUT_URL`, an http or https address with a path. */
function readCheckoutUrl(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !["http:", "https:"].includes(url.protocol)) throw new SettingsError(["RAZORPAY_CHECKOUT_URL"], "Not an http or https address");
  return url;
}
