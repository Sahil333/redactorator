// What the secrets check looks for (docs/designs/accounts-and-offline.md, entry 73, and
// docs/designs/payments-razorpay.md, entry 37): a Stripe live key or webhook signing secret, a
// Razorpay key id or a Razorpay secret given as its setting, a private key block, or a Cloudflare
// tunnel token (docs/designs/hosting.md, entry 24), in any file git tracks, except the test keys under tests/e2e/keys/. A finding names the file and line and the kind of secret, never
// the value, so the check's own output can be shared.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

const kinds = [
  { kind: "a Stripe live key", pattern: /[rs]k_live_[A-Za-z0-9]{16,}/ },
  { kind: "a Stripe webhook signing secret", pattern: /whsec_[A-Za-z0-9]{16,}/ },
  // A key id is public, but it names the business's account, whose ids stay out of the repository;
  // Razorpay's are 14 letters or digits after the mode. The tests' made-up ids are shorter.
  { kind: "a Razorpay key id", pattern: /rzp_(?:live|test)_[A-Za-z0-9]{14}(?![A-Za-z0-9])/ },
  // A Razorpay secret has no form of its own, so it is found beside the setting that names it.
  { kind: "a Razorpay secret", pattern: /RAZORPAY_(?:KEY|WEBHOOK)_SECRET\s*[=:]\s*["'`]?[A-Za-z0-9]{16,}(?![A-Za-z0-9.])/ },
  { kind: "a private key block", pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  // Base64 of JSON that starts with the account id, `{"a":"` (docs/designs/hosting.md, found in slice
  // D1, item 9). A real one is 184 characters, since the JSON also holds a 36-character tunnel id
  // and a secret; the floor keeps the prefix alone, as the docs write it, from counting.
  { kind: "a Cloudflare tunnel token", pattern: /eyJhIjoi[A-Za-z0-9+/]{100,}/ },
] as const;

/** The tests' signing key pair, made for the tests and never used anywhere else. */
const exempt = "tests/e2e/keys/";

interface Finding {
  readonly file: string;
  /** Counted from 1. */
  readonly line: number;
  readonly kind: (typeof kinds)[number]["kind"];
}

/** The secrets in `text`, the contents of `file`. */
export function secretsIn(file: string, text: string): readonly Finding[] {
  if (file.startsWith(exempt)) return [];
  return text.split("\n").flatMap((line, index) => kinds.filter(({ pattern }) => pattern.test(line)).map(({ kind }) => ({ file, line: index + 1, kind })));
}

/** The secrets in the files git tracks in the repository at `root`, as they are on disk. */
export function trackedSecrets(root: string): readonly Finding[] {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter((file) => file !== "");
  return files.flatMap((file) => {
    const path = join(root, file);
    // A tracked file deleted on disk, a link or a submodule holds no text of its own here.
    const stats = lstatSync(path, { throwIfNoEntry: false });
    // Read byte for byte, so a binary file cannot fail the decoding.
    return stats?.isFile() === true ? secretsIn(file, readFileSync(path, "latin1")) : [];
  });
}

/** What the check prints about `findings`: one line each, then what to do. */
export function report(findings: readonly Finding[]): readonly string[] {
  if (findings.length === 0) return [];
  return [
    ...findings.map(({ file, line, kind }) => `${file}:${line}: ${kind}`),
    "A tracked file holds a secret. Remove it from the file, and change the secret where it was issued: it may already be in the history.",
  ];
}
