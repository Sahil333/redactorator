import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { report, secretsIn, trackedSecrets } from "./scan";

// Each made-up secret is put together here, so this file holds none for the check to find.
const tail = "AbCdEf0123456789xyZ";
const liveKey = ["sk", "live", tail].join("_");
const restrictedKey = ["rk", "live", tail].join("_");
const webhookSecret = ["whsec", tail].join("_");
const razorpayKeyId = (mode: string) => ["rzp", mode, "AbCdEf01234567"].join("_");
const razorpaySecret = "AbCdEf0123456789xyZ01234";
// A tunnel's token is base64 of JSON with the keys a, t and s; this one's values are made up.
const tunnelToken = (json: Record<string, string>) => Buffer.from(JSON.stringify(json)).toString("base64");
const tunnel = { a: "0123456789abcdef0123456789abcdef", t: "01234567-89ab-cdef-0123-456789abcdef", s: "AbCdEf0123456789xyZAbCdEf0123456789xyZAbCdE=" };
const privateKey = (label: string) => [`${"-".repeat(5)}BEGIN ${label}${"-".repeat(5)}`, "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg", `${"-".repeat(5)}END ${label}${"-".repeat(5)}`].join("\n");

test.each([
  ["a Stripe live key", `STRIPE_SECRET_KEY=${liveKey}`],
  ["a Stripe live key", `const key = "${restrictedKey}";`],
  ["a Stripe webhook signing secret", `STRIPE_WEBHOOK_SECRET=${webhookSecret}`],
  ["a Razorpay key id", `RAZORPAY_KEY_ID=${razorpayKeyId("live")}`],
  ["a Razorpay key id", `const keyId = "${razorpayKeyId("test")}";`],
  ["a Razorpay secret", `RAZORPAY_KEY_SECRET=${razorpaySecret}`],
  ["a Razorpay secret", `RAZORPAY_WEBHOOK_SECRET: "${razorpaySecret}",`],
  ["a private key block", privateKey("PRIVATE KEY")],
  ["a private key block", privateKey("EC PRIVATE KEY")],
  ["a private key block", privateKey("OPENSSH PRIVATE KEY")],
  ["a private key block", privateKey("PGP PRIVATE KEY BLOCK")],
  ["a Cloudflare tunnel token", `TUNNEL_TOKEN=${tunnelToken(tunnel)}`],
])("%s is found, by its line", (kind, text) => {
  expect(secretsIn("notes.md", `first line\n${text}\nlast line`)).toEqual([{ file: "notes.md", line: 2, kind }]);
});

test.each([
  ["a test key", ["sk", "test", tail].join("_")],
  ["a live key too short to be one", ["sk", "live", "abc123"].join("_")],
  ["the test settings' webhook secret", ["whsec", "test"].join("_")],
  ["a public key block", privateKey("PUBLIC KEY")],
  ["the tests' made-up Razorpay key id", ["rzp", "test", "unit"].join("_")],
  ["the example settings' Razorpay key id", ["rzp", "test", "replace-me"].join("_")],
  ["a Razorpay key id the design writes with an ellipsis", ["rzp", "live", "…"].join("_")],
  ["a Razorpay secret taken from a setting", "RAZORPAY_KEY_SECRET: razorpayStandInSettings.keySecret,"],
  ["a made-up Razorpay secret with hyphens", "RAZORPAY_WEBHOOK_SECRET=e2e-webhook-secret"],
  ["a string as long as a tunnel token, of another JSON", tunnelToken({ t: tunnel.t, a: tunnel.a, s: tunnel.s })],
  ["a tunnel token's start, as the runbook writes it", "184 characters starting `eyJhIjoi`"],
  ["the design's description of the patterns", "a Stripe live key (`sk_live_` or `rk_live_` followed by 16 or more letters or digits)"],
])("%s is not a secret", (_name, text) => {
  expect(secretsIn("notes.md", text)).toEqual([]);
});

test("the tests' own key pair is exempt", () => {
  expect(secretsIn("tests/e2e/keys/record-test.private.pem", privateKey("PRIVATE KEY"))).toEqual([]);
  expect(secretsIn("tests/e2e/other.pem", privateKey("PRIVATE KEY"))).toHaveLength(1);
});

let repository: string | undefined;
afterEach(() => {
  if (repository !== undefined) rmSync(repository, { recursive: true, force: true });
});

/** A new git repository holding `files`, of which `tracked` are added to git. */
function repositoryWith(files: Readonly<Record<string, string>>, tracked: readonly string[]): string {
  repository = mkdtempSync(join(tmpdir(), "secrets-check-"));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(repository, dirname(file)), { recursive: true });
    writeFileSync(join(repository, file), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: repository });
  execFileSync("git", ["add", "--", ...tracked], { cwd: repository });
  return repository;
}

test("only tracked files are read, and what is printed names the file and line but never the value", () => {
  const root = repositoryWith(
    {
      "server/settings.ts": `const a = 1;\nconst key = "${liveKey}";\n`,
      "tests/e2e/keys/record-test.private.pem": privateKey("PRIVATE KEY"),
      // A file that is not text, as a PDF; read byte for byte.
      "fixtures/scan.pdf": `%PDF-1.7 \u00ff\u00fe\n${webhookSecret}`,
      ".env": `STRIPE_SECRET_KEY=${liveKey}\n`,
    },
    ["server/settings.ts", "tests/e2e/keys/record-test.private.pem", "fixtures/scan.pdf"],
  );
  symlinkSync("server", join(root, "linked"));
  execFileSync("git", ["add", "linked"], { cwd: root });

  const printed = report(trackedSecrets(root));

  expect(printed).toEqual([
    "fixtures/scan.pdf:2: a Stripe webhook signing secret",
    "server/settings.ts:2: a Stripe live key",
    "A tracked file holds a secret. Remove it from the file, and change the secret where it was issued: it may already be in the history.",
  ]);
  for (const secret of [liveKey, webhookSecret, tail]) expect(printed.join("\n")).not.toContain(secret);
});

test("a repository with no secret prints nothing", () => {
  expect(report(trackedSecrets(repositoryWith({ "README.md": "# Nothing here\n" }, ["README.md"])))).toEqual([]);
});
