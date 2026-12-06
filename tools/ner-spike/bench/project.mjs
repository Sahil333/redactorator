// Projected time for a 100-page document, from measured time per window. A projection, not a measurement.
//
//   node tools/ner-spike/bench/project.mjs <results.json> <windows.jsonl>... [--inputs DIR] [--prompt-tokens N] [--json]
//
// For each precision x backend x label set in results.json: a least-squares line through the measured
// (tokens, median ms) of every window; each window of the windows files is priced on that line, and
// the total is scaled to 100 pages using the files' own pages-to-windows figure.
//
// The windows files (written by the harness) hold one JSON object per line with doc, page, window and
// tokens, where tokens are the window's text tokens only. The bench windows' token counts include the
// label prompt, so the prompt length of each label set is added: index.json's prompt_tokens, unless
// --prompt-tokens is given.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULTS } from "./server.mjs";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
const inputsDir = resolve(opt("inputs") ?? DEFAULTS.inputs);
const promptOverride = opt("prompt-tokens");
const asJson = argv.includes("--json") && argv.splice(argv.indexOf("--json"), 1);
const [resultsPath, ...windowFiles] = argv;
if (!resultsPath || !windowFiles.length) { console.error("usage: project.mjs <results.json> <windows.jsonl>... [--inputs DIR] [--prompt-tokens N]"); process.exit(2); }

const results = JSON.parse(readFileSync(resultsPath, "utf8"));
const windows = windowFiles.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)));
const pages = new Set(windows.map((w) => `${w.doc}\u0000${w.page}`)).size;
const perPage = windows.length / pages;
const meanText = windows.reduce((a, w) => a + w.tokens, 0) / windows.length;

function promptTokens(labelSet) {
  if (promptOverride != null) return Number(promptOverride);
  return JSON.parse(readFileSync(join(inputsDir, labelSet, "index.json"), "utf8")).prompt_tokens;
}

function fit(points) { // ms = a + b * tokens
  const n = points.length, mx = points.reduce((s, p) => s + p[0], 0) / n, my = points.reduce((s, p) => s + p[1], 0) / n;
  const sxx = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0), sxy = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
  const b = sxx ? sxy / sxx : 0;
  const a = my - b * mx;
  const ssr = points.reduce((s, p) => s + (p[1] - a - b * p[0]) ** 2, 0), sst = points.reduce((s, p) => s + (p[1] - my) ** 2, 0);
  return { a, b, r2: sst ? 1 - ssr / sst : 1, n, tokenRange: [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))] };
}

const machine = results.machine ?? {};
console.log(`# Projected time for a 100-page document (a projection from measured numbers, not a measurement)\n`);
console.log(`_this machine only: Apple M3 Pro, ${Math.round((machine.memoryBytes ?? 0) / 2 ** 30)} GB, Chrome ${machine.chrome ?? "?"}_\n`);
console.log(`Windows files: ${windowFiles.join(", ")}: ${windows.length} windows over ${pages} pages, so **${perPage.toFixed(2)} windows per page** ` +
  `(the figure used), mean ${meanText.toFixed(0)} text tokens per window. Bench results: ${resultsPath} (${results.runName}${results.quick ? ", quick run: not a measurement" : ""}).\n`);
console.log("| precision | backend | label set | prompt tokens | fit ms = a + b x tokens | r2 | fitted token range | projected s / 100 pages | windows outside fitted range |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
const out = [];
for (const r of results.matrix) {
  const w = (r.run?.windows ?? []).filter((x) => !x.error && x.medianMs != null);
  if (w.length < 2) { console.log(`| ${r.precision} | ${r.backendKey} | ${r.labelSet} | - | not enough measured windows | | | - | |`); continue; }
  const f = fit(w.map((x) => [x.tokens, x.medianMs]));
  const prompt = promptTokens(r.labelSet);
  const totals = windows.map((x) => x.tokens + prompt);
  const outside = totals.filter((t) => t < f.tokenRange[0] || t > f.tokenRange[1]).length;
  const msTotal = totals.reduce((s, t) => s + f.a + f.b * t, 0);
  const per100 = (msTotal / pages) * 100 / 1000;
  out.push({ precision: r.precision, backend: r.backendKey, labelSet: r.labelSet, prompt, fit: f, windowsPerPage: perPage, secondsPer100Pages: per100, outside });
  console.log(`| ${r.precision} | ${r.backendKey}${r.backend === "wasm" ? ` (${r.threads} thr)` : ""} | ${r.labelSet} | ${prompt} | ${f.a.toFixed(1)} + ${f.b.toFixed(3)} x t | ${f.r2.toFixed(3)} | ${f.tokenRange.join("-")} | ${per100.toFixed(1)} | ${outside} of ${totals.length} |`);
}
console.log("\nWindows outside the fitted token range are priced by extending the line; the attention cost grows faster than linearly with length, so long windows are likely under-priced.");
if (asJson) console.log(JSON.stringify(out));
