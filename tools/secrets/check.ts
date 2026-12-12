// The secrets check, run by `pnpm test:tools`: fails when a file git tracks holds a secret
// (tools/secrets/scan.ts says which). Run from the repository's root.
//
// Run: pnpm build:tools, then node tools/.build/secrets.mjs.
import { report, trackedSecrets } from "./scan";

const lines = report(trackedSecrets(process.cwd()));
for (const line of lines) console.error(line);
process.exitCode = lines.length === 0 ? 0 : 1;
