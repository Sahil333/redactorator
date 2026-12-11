import { statSync } from "node:fs";
import { dataFolder } from "./models";

/** The server's settings, read from the environment once, at start. */
export interface Config {
  readonly host: string;
  readonly port: number;
  /** The folder of the built app: `dist`, or `dist-coverage` for the browser tests' coverage run. */
  readonly appDir: string;
  /** The data folder whose `models/published/` holds the model's pieces. */
  readonly dataFolder: string;
}

const required = ["HOST", "PORT", "APP_DIR"] as const;

/** A setting the server cannot start without is missing, or one it read is not of its kind. */
class SettingsError extends Error {
  constructor(readonly settings: readonly string[], problem: string) {
    super(`${problem}: ${settings.join(", ")}. Settings come from the environment, or from .env for \`pnpm server\`; .env.example lists them.`);
  }
}

export function readConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const missing = required.filter((name) => (env[name] ?? "") === "");
  if (missing.length > 0) throw new SettingsError(missing, "Missing settings");
  const port = Number(env.PORT);
  if (!/^\d{1,5}$/.test(env.PORT ?? "") || port < 1 || port > 65535) throw new SettingsError(["PORT"], "Not a port number");
  const appDir = env.APP_DIR ?? "";
  // Served from a missing folder, the server would answer "not found" to everything and say nothing.
  if (statSync(appDir, { throwIfNoEntry: false })?.isDirectory() !== true) throw new SettingsError(["APP_DIR"], "Not a folder");
  return { host: env.HOST ?? "", port, appDir, dataFolder: dataFolder(env.REDACTORATOR_DATA) };
}
