// Projected time for a 100-page document, from measured time per window. A projection, not a measurement.
//
//   node tools/ner-spike/bench/project.mjs <results.json>[,<more results.json>] <windows.jsonl>... [--inputs DIR] [--prompt-tokens N] [--json]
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

// Several results files may be given joined by commas (runs of one size split by backend); their matrices are pooled.
const resultFiles = resultsPath.split(",");
const results = resultFiles.map((f) => JSON.parse(readFileSync(f, "utf8"))).reduce((a, r) => ({ ...a, ...r, matrix: [...(a.matrix ?? []), ...r.matrix] }), {});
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

// ms = a + b t + c t^2, least squares (normal equations), for the faster-than-linear growth of attention.
function fit2(points) {
  if (points.length < 3) return null;
  const S = (f) => points.reduce((s, [t, y]) => s + f(t, y), 0);
  const M = [[points.length, S((t) => t), S((t) => t * t)], [S((t) => t), S((t) => t * t), S((t) => t ** 3)], [S((t) => t * t), S((t) => t ** 3), S((t) => t ** 4)]];
  const v = [S((t, y) => y), S((t, y) => t * y), S((t, y) => t * t * y)];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(M);
  if (!d) return null;
  const [a, b, c] = [0, 1, 2].map((k) => det(M.map((row, i) => row.map((x, j) => (j === k ? v[i] : x)))) / d);
  const my = S((t, y) => y) / points.length;
  const ssr = S((t, y) => (y - a - b * t - c * t * t) ** 2), sst = S((t, y) => (y - my) ** 2);
  return { a, b, c, r2: sst ? 1 - ssr / sst : 1 };
}

const machine = results.machine ?? {};
console.log(`# Projected time for a 100-page document (a projection from measured numbers, not a measurement)\n`);
console.log(`_this machine only: Apple M3 Pro, ${Math.round((machine.memoryBytes ?? 0) / 2 ** 30)} GB, Chrome ${machine.chrome ?? "?"}_\n`);
console.log(`Windows files: ${windowFiles.join(", ")}: ${windows.length} windows over ${pages} pages, so **${perPage.toFixed(2)} windows per page** ` +
  `(the figure used), mean ${meanText.toFixed(0)} text tokens per window. Bench results: ${resultsPath} (${results.runName}${results.quick ? ", quick run: not a measurement" : ""}).\n`);
console.log("| precision | backend | label set | prompt tokens | fit ms = a + b x tokens | r2 | projected s / 100 pages (line) | quadratic fit r2 | projected s / 100 pages (quadratic) | fitted token range | windows outside fitted range |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
const out = [];
for (const r of results.matrix) {
  const w = (r.run?.windows ?? []).filter((x) => !x.error && x.medianMs != null);
  if (w.length < 2) { console.log(`| ${r.precision} | ${r.backendKey} | ${r.labelSet} | - | not enough measured windows | | | | | | |`); continue; }
  const f = fit(w.map((x) => [x.tokens, x.medianMs]));
  const prompt = promptTokens(r.labelSet);
  const totals = windows.map((x) => x.tokens + prompt);
  const outside = totals.filter((t) => t < f.tokenRange[0] || t > f.tokenRange[1]).length;
  const msTotal = totals.reduce((s, t) => s + f.a + f.b * t, 0);
  const per100 = (msTotal / pages) * 100 / 1000;
  const q = fit2(w.map((x) => [x.tokens, x.medianMs]));
  const per100q = q ? (totals.reduce((s, t) => s + q.a + q.b * t + q.c * t * t, 0) / pages) * 100 / 1000 : null;
  out.push({ precision: r.precision, backend: r.backendKey, labelSet: r.labelSet, prompt, fit: f, quadratic: q, windowsPerPage: perPage, secondsPer100Pages: per100, secondsPer100PagesQuadratic: per100q, outside });
  console.log(`| ${r.precision} | ${r.backendKey}${r.backend === "wasm" ? ` (${r.threads} thr)` : ""} | ${r.labelSet} | ${prompt} | ${f.a.toFixed(1)} + ${f.b.toFixed(3)} x t | ${f.r2.toFixed(3)} | ${per100.toFixed(1)} | ${q ? q.r2.toFixed(3) : "-"} | ${per100q == null ? "-" : per100q.toFixed(1)} | ${f.tokenRange.join("-")} | ${outside} of ${totals.length} |`);
}
console.log("\nWindows outside the fitted token range are priced by extending the fit. The attention cost grows faster than linearly with length, so the straight line under-prices long windows; the quadratic fit is given beside it.");
if (asJson) console.log(JSON.stringify(out));
