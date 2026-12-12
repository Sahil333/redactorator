import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// The real suite's settings: the Auth0 development tenant's values and its test-only user, in a
// file outside the repository that every checkout on this machine reads and none can commit. They
// are read at run time and never printed. Each line is NAME=value, the value taken exactly as
// written: a dotenv reader would cut a password at a "#" and drop its quotes.

const settingsFile = join(homedir(), "redactorator-data", "phase-8", "real.env");

/** The run's database, a new file each run, so the test user is a new account each time. */
export const realDatabasePath = ".test-data/real/accounts.sqlite";

const names = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "REAL_TEST_USER_EMAIL", "REAL_TEST_USER_PASSWORD"] as const;

interface Settings {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly user: { readonly email: string; readonly password: string };
}

/** The settings, or an error naming the file, or the settings it lacks, and never a value. */
export function realSettings(): Settings {
  if (!existsSync(settingsFile)) throw new Error(`The real suite's settings file is missing: ${settingsFile}. tests/real/README.md says what it holds.`);
  const read = new Map(
    readFileSync(settingsFile, "utf8")
      .split(/\r?\n/)
      .flatMap((line) => {
        const at = line.indexOf("=");
        return at > 0 ? [[line.slice(0, at), line.slice(at + 1)] as const] : [];
      }),
  );
  const missing = names.filter((name) => (read.get(name) ?? "") === "");
  if (missing.length > 0) throw new Error(`${settingsFile} has no value for: ${missing.join(", ")}. tests/real/README.md says what it holds.`);
  const value = (name: (typeof names)[number]) => read.get(name) ?? "";
  return {
    issuer: value("OIDC_ISSUER"),
    clientId: value("OIDC_CLIENT_ID"),
    clientSecret: value("OIDC_CLIENT_SECRET"),
    user: { email: value("REAL_TEST_USER_EMAIL"), password: value("REAL_TEST_USER_PASSWORD") },
  };
}
