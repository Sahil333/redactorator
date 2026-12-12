import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// The real suite's settings: the Auth0 development tenant's values and its test-only user, and the
// Stripe sandbox's test key and monthly price, in a file outside the repository that every checkout on this machine reads and none can commit. They
// are read at run time and never printed. Each line is NAME=value, the password taken exactly as
// written: a dotenv reader would cut it at a "#" and drop its quotes.

const settingsFile = join(homedir(), "redactorator-data", "phase-8", "real.env");

/** The run's database, a new file each run, so the test user is a new account each time. */
export const realDatabasePath = ".test-data/real/accounts.sqlite";

const names = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "REAL_TEST_USER_EMAIL", "REAL_TEST_USER_PASSWORD", "STRIPE_SECRET_KEY", "STRIPE_PRICE_ID"] as const;

interface Settings {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly user: { readonly email: string; readonly password: string };
  readonly stripe: { readonly secretKey: string; readonly priceId: string };
}

/** The settings, or an error naming the file, or the settings it lacks, and never a value. */
export function realSettings(): Settings {
  if (!existsSync(settingsFile)) throw new Error(`The real suite's settings file is missing: ${settingsFile}. tests/real/README.md says what it holds.`);
  const read = new Map(
    readFileSync(settingsFile, "utf8")
      // An editor may begin the file with a byte-order mark, which would hide the first name.
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .flatMap((line) => {
        const at = line.indexOf("=");
        return at > 0 ? [[line.slice(0, at), line.slice(at + 1)] as const] : [];
      }),
  );
  // Only the password may hold spaces of its own; elsewhere a space at either end of a value is an editor's.
  const value = (name: (typeof names)[number]) => (name === "REAL_TEST_USER_PASSWORD" ? (read.get(name) ?? "") : (read.get(name) ?? "").trim());
  const missing = names.filter((name) => value(name) === "");
  if (missing.length > 0) throw new Error(`${settingsFile} has no value for: ${missing.join(", ")}. tests/real/README.md says what it holds.`);
  // Only Stripe's test mode: a live key would charge real cards.
  if (!value("STRIPE_SECRET_KEY").startsWith("sk_test_")) throw new Error(`${settingsFile}: STRIPE_SECRET_KEY is not a test-mode key (sk_test_…). The real suite uses Stripe's test mode only.`);
  return {
    issuer: value("OIDC_ISSUER"),
    clientId: value("OIDC_CLIENT_ID"),
    clientSecret: value("OIDC_CLIENT_SECRET"),
    user: { email: value("REAL_TEST_USER_EMAIL"), password: value("REAL_TEST_USER_PASSWORD") },
    stripe: { secretKey: value("STRIPE_SECRET_KEY"), priceId: value("STRIPE_PRICE_ID") },
  };
}
