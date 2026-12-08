// One tables.md, results.json and run.json for the follow-up run (followup.sh): int8emb, label set
// trained42org, windows of 512, 1,024 and 2,048 tokens. Reads the sub-runs under <dir>, runs the
// projection for each size against that size's windows file, and writes the summary into <dir>.
//
//   node tools/ner-spike/bench/followup-summary.mjs ~/redactorator-data/phase-6/runs/bench/followup-2048

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
const D = join(homedir(), "redactorator-data", "phase-6", "runs");
const SIZES = { 512: ["b512"], 1024: ["b1024"], 2048: ["b2048", "b2048-wasm1"] };
const read = (n) => (existsSync(join(dir, n, "results.json")) ? JSON.parse(readFileSync(join(dir, n, "results.json"), "utf8")) : null);
const runs = Object.fromEntries(["b512", "b1024", "b2048", "b2048-wasm1", "b2048-noprepack"].map((n) => [n, read(n)]));
const any = Object.values(runs).find(Boolean);
const header = `_this machine only: Apple M3 Pro, ${Math.round((any?.machine?.memoryBytes ?? 0) / 2 ** 30)} GB, Chrome ${any?.machine?.chrome ?? "?"}_`;
const MB = 1 << 20, mb = (b) => (b == null ? "-" : (b / MB).toFixed(0));
const ms = (x) => (x == null || !Number.isFinite(x) ? "-" : x >= 100 ? x.toFixed(0) : x.toFixed(1));
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const row = (c) => `| ${c.join(" | ")} |`;
const table = (h, rows) => [row(h), row(h.map(() => "---")), ...rows.map(row)].join("\n");
const be = (m) => (m.backendKey === "webgpu" ? "WebGPU" : `WASM ${m.threads} thr`);
const quiet = existsSync(join(dir, "quiet.log")) ? readFileSync(join(dir, "quiet.log"), "utf8").trim() : "(no quiet.log)";

const rowsFor = (name, size, extra = "") => (runs[name]?.matrix ?? []).map((m) => ({ size, name, extra, m }));
const all = [...SIZES[512].flatMap((n) => rowsFor(n, 512)), ...SIZES[1024].flatMap((n) => rowsFor(n, 1024)), ...SIZES[2048].flatMap((n) => rowsFor(n, 2048)),
  ...rowsFor("b2048-noprepack", 2048, " (disable_prepacking)")];

const out = ["# Follow-up: int8emb, label set trained42org, windows of 512, 1,024 and 2,048 tokens", "",
  `Sub-runs in this folder (each with its own results.json, tables.md and run.json): ${Object.entries(runs).filter(([, r]) => r).map(([n]) => n).join(", ")}. ` +
  "Footprint sampled every 300 ms. Windows per size are spread from the shortest to the longest the size allows (export/prepare_bench.py `pick`).", "",
  "Was the machine quiet (no `harness.` or `export.compare` process when each step started)?", "", "```", quiet, "```", ""];

out.push("## Time per window and memory", "", header, "",
  "Times: per window, the median and 90th percentile of the timed repeats after its first run; below, the median of the windows' medians, the worst window's 90th percentile, and the longest window's median. " +
  "Memory: macOS footprint of Chrome's whole process tree (de-duplicated), MB.", "",
  table(["tokens", "backend", "windows (tokens)", "repeats", "loaded", "median of medians ms", "worst p90 ms", "longest window median ms", "footprint baseline", "load peak", "run peak", "run steady", "output check"],
    all.map(({ size, extra, m }) => {
      const w = (m.run?.windows ?? []).filter((x) => !x.error);
      const longest = w.reduce((a, x) => (a && a.tokens >= x.tokens ? a : x), null);
      const F = m.memory?.footprint ?? {};
      return [size, be(m) + extra, `${w.length}${m.run?.windows?.length > w.length ? ` (+${m.run.windows.length - w.length} failed)` : ""} (${w.length ? `${Math.min(...w.map((x) => x.tokens))}-${Math.max(...w.map((x) => x.tokens))}` : "-"})`,
        m.run?.windows?.[0]?.times?.length ?? "-", m.load?.ok ? "yes" : `**no**: \`${m.load?.error?.message ?? m.driverError ?? ""}\``,
        ms(median(w.map((x) => x.medianMs))), ms(w.length ? Math.max(...w.map((x) => x.p90Ms)) : null), ms(longest?.medianMs),
        mb(F.baseline?.median), mb(F.load?.max), mb(F.run?.max), mb(F.run?.median),
        !m.check ? "-" : m.check.passed ? `passed (span max abs ${m.check.outputs.span_logits?.maxAbs.toExponential(1)})` :
          `**failed** (span max abs ${m.check.outputs.span_logits?.maxAbs.toExponential(1)}; cells differing at 0.3/0.5/0.7: ${Object.values(m.check.outputs.span_logits?.thresholds ?? {}).map((t) => t.windowsDiffering).join("/")} windows)`];
    })), "");

out.push("## Per window", "", header, "",
  table(["tokens budget", "backend", "window tokens", "first run ms", "median ms", "p90 ms"],
    all.flatMap(({ size, extra, m }) => (m.run?.windows ?? []).map((w) => [size, be(m) + extra, w.tokens, ms(w.firstMs), w.error ? `**error**: \`${w.error.message}\`` : ms(w.medianMs), ms(w.p90Ms)]))), "");

const hog = runs.b512?.hog ?? [];
if (hog.length) out.push("## Beside a 300 MB stand-in worker (512-token inputs)", "", header, "",
  "A Web Worker allocates and touches 300 MB before the model loads: a stand-in for the app's PDF worker holding a large document, not the app.", "",
  table(["backend", "stand-in ok", "loaded", "run ok", "median ms", "footprint load peak", "footprint run peak", "crashed"],
    hog.map((h) => [be(h), h.hog?.ok ? "yes" : "**no**", h.load?.ok ? "yes" : `**no**: \`${h.load?.error?.message ?? h.driverError}\``, h.run?.ok ? "yes" : "**no**",
      ms(median((h.run?.windows ?? []).map((w) => w.medianMs))), mb(h.memory?.footprint?.load?.max), mb(h.memory?.footprint?.run?.max), h.events?.crashed ? "**yes**" : "no"])), "");

out.push("## Projection for 100 pages of the first set at each size (projected from measured numbers, not measured)", "", header, "");
const projections = {};
for (const [size, names] of Object.entries(SIZES)) {
  const files = names.map((n) => join(dir, n, "results.json")).filter(existsSync);
  if (!files.length) { out.push(`${size}: no results.`, ""); continue; }
  const text = execFileSync("node", [join(HERE, "project.mjs"), files.join(","), join(D, "windows", `gliner2-pii-trained42org-b${size}.jsonl`),
    "--inputs", join(D, "bench-inputs-followup", `b${size}`), "--json"]).toString();
  const lines = text.trim().split("\n");
  projections[size] = JSON.parse(lines.pop());
  out.push(`### ${size} tokens`, "", ...lines.slice(2), "");
}
out.push("### The three sizes side by side: projected seconds for 100 pages (quadratic fit; line in brackets)", "",
  table(["backend", "512", "1,024", "2,048"], ["webgpu", "wasm-N", "wasm-1"].map((b) => [b, ...[512, 1024, 2048].map((s) => {
    const p = projections[s]?.find((x) => x.backend === b);
    return p ? `${p.secondsPer100PagesQuadratic?.toFixed(0) ?? "-"} (${p.secondsPer100Pages.toFixed(0)}), ${p.windowsPerPage.toFixed(2)} windows/page` : "-";
  })])), "");

const fails = all.filter(({ m }) => !m.load?.ok || !m.run?.ok || m.events?.crashed || m.driverError);
out.push("## Failures", "", header, "", fails.length ? fails.map(({ size, extra, m }) => `- ${size} ${be(m)}${extra}: ${m.load?.ok ? "" : `load: \`${m.load?.error?.message}\` `}` +
  `${(m.run?.windows ?? []).filter((w) => w.error).map((w) => `${w.tokens} tokens: \`${w.error.message}\``).join("; ")}${m.events?.crashed ? " tab crashed" : ""}${m.driverError ? ` driver: \`${m.driverError}\`` : ""}` +
  ` console: \`${(m.events?.console ?? []).filter((c) => c.startsWith("error")).slice(-2).join(" | ").slice(0, 400)}\``).join("\n") : "None.", "");

writeFileSync(join(dir, "tables.md"), out.join("\n"));
writeFileSync(join(dir, "results.json"), JSON.stringify({ runs: Object.keys(runs).filter((n) => runs[n]), projections, quiet }, null, 1));
writeFileSync(join(dir, "run.json"), JSON.stringify({ command: "caffeinate -dimsu bash tools/ner-spike/bench/followup.sh", date: new Date().toISOString(),
  subRuns: Object.fromEntries(Object.keys(runs).filter((n) => runs[n]).map((n) => [n, JSON.parse(readFileSync(join(dir, n, "run.json"), "utf8")).command])) }, null, 1));
console.log(`wrote ${dir}/tables.md, results.json, run.json`);
