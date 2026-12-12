import { statSync } from "node:fs";
import { dataFolder } from "./models";

/** The sign-in provider, an OpenID Connect issuer: Auth0, or the stand-in in the tests. */
export interface Provider {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** Tests only: accept a provider without HTTPS. */
  readonly allowHttp: boolean;
}

/** The server's settings, read from the environment once, at start. */
export interface Config {
  readonly host: string;
  readonly port: number;
  /** The folder of the built app: `dist`, or `dist-coverage` for the browser tests' coverage run. */
  readonly appDir: string;
  /** The data folder whose `models/published/` holds the model's pieces. */
  readonly dataFolder: string;
  /** The SQLite file. */
  readonly databasePath: string;
  /** The app's own origin, as the browser sees it: where sign-in returns to, and the only `Origin` a call may carry. */
  readonly publicUrl: string;
  readonly provider: Provider;
  /** Signs the session cookie. */
  readonly sessionSecret: string;
}

const required = ["HOST", "PORT", "APP_DIR", "DATABASE_PATH", "PUBLIC_URL", "OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "SESSION_SECRET"] as const;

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

/** The origin of `value`, a URL with nothing after its host. */
function originOf(value: string, setting: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url === undefined || !["http:", "https:"].includes(url.protocol) || url.href !== `${url.origin}/`) throw new SettingsError([setting], "Not an address of the form https://host[:port]");
  return url.origin;
}

export function readConfig(env: Env): Config {
  missing(env, required);
  const port = Number(env.PORT);
  if (!/^\d{1,5}$/.test(env.PORT ?? "") || port < 1 || port > 65535) throw new SettingsError(["PORT"], "Not a port number");
  const appDir = env.APP_DIR ?? "";
  // Served from a missing folder, the server would answer "not found" to everything and say nothing.
  if (statSync(appDir, { throwIfNoEntry: false })?.isDirectory() !== true) throw new SettingsError(["APP_DIR"], "Not a folder");
  const sessionSecret = env.SESSION_SECRET ?? "";
  // A short secret could be guessed from one cookie, and a guessed secret signs any account in.
  if (sessionSecret.length < 32) throw new SettingsError(["SESSION_SECRET"], "Shorter than 32 characters");
  return {
    host: env.HOST ?? "",
    port,
    appDir,
    dataFolder: dataFolder(env.REDACTORATOR_DATA),
    databasePath: readDatabasePath(env),
    publicUrl: originOf(env.PUBLIC_URL ?? "", "PUBLIC_URL"),
    provider: { issuer: env.OIDC_ISSUER ?? "", clientId: env.OIDC_CLIENT_ID ?? "", clientSecret: env.OIDC_CLIENT_SECRET ?? "", allowHttp: env.OIDC_ALLOW_HTTP === "1" },
    sessionSecret,
  };
}
