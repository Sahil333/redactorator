// "Redact is untouched": runs today's Redact writer (engine/pdf/write, unchanged) on every leak
// entry, with the build "mupdf" is bound to (see vite.config.ts), and writes each output's page
// content streams and its bytes without the trailer's /ID. Run it with both builds, then
// compare the two files: `node .build/compare.mjs` is not needed, a diff of the JSON is the test.
import * as mupdf from "mupdf";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { redact, redactionsByPage } from "../../../engine/pdf/write/redact";
import { contentOf } from "./check";
import { valueIn } from "./inline";
import { leakInputs } from "./leaks";

const here = fileURLToPath(new URL("../..", import.meta.url));
const repo = `${here}../..`;
const build = process.argv[2] ?? "unnamed";
const results: Record<string, { streams: string[]; sha256: string }> = {};
for (const input of leakInputs(repo)) {
  const original = new mupdf.PDFDocument(input.prepared);
  const value = valueIn(original.loadPage(input.page), input.select, input.standIn);
  const edits = [{ kind: "text" as const, page: input.page, start: value.start, end: value.end, text: value.text, label: "Person" }];
  const written = redact(input.prepared, redactionsByPage(original, edits), { colour: "#000000", label: true });
  const output = new mupdf.PDFDocument(written);
  const streams = Array.from({ length: output.countPages() }, (_, page) => contentOf(output, page));
  const withoutId = Buffer.from(written).toString("latin1").replace(/\/ID\s*\[[^\]]*\]/, "");
  results[input.id] = { streams, sha256: createHash("sha256").update(withoutId, "latin1").digest("hex") };
}
mkdirSync(`${here}out`, { recursive: true });
writeFileSync(`${here}out/redact-${build}.json`, JSON.stringify(results, null, 1));
console.log(`wrote out/redact-${build}.json: ${Object.keys(results).length} leak entries`);
