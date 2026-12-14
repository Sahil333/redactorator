// M0, part 1: the memory table of m0.md, from <data>/m0/runs/*.json (run.mjs).
//
//   node phase-7-research/m0/memory/table.mjs

import { readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DATA = process.env.REDACTORATOR_OCR_DATA ?? join(homedir(), "redactorator-data", "phase-7");
const folder = join(DATA, "m0", "runs");
const runs = readdirSync(folder).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(folder, f), "utf8")));
const ORDER = ["orig", "orig-mupdf", "p2550", "p2550-mupdf", "sq3300", "sq3300-mupdf", "sq3300-mupdf-100", "sq3300-mupdf-empty"];
const LABEL = {
  orig: "the spike's pages, 2,634 × 3,629", p2550: "2,550 × 3,300", sq3300: "3,300 × 3,300",
};
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const gb = (b) => (b / 1e9).toFixed(2);
const range = (v) => (v.length > 1 ? `${gb(median(v))} (${gb(Math.min(...v))}–${gb(Math.max(...v))})` : gb(v[0]));

console.log("| Picture | MuPDF in the worker | Runs | Tab peak, sampled (GB) | Page process's own peak (GB) | Idle (GB) | Read (s/page) | Decode (ms/page) |");
console.log("| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const config of ORDER) {
  const set = runs.filter((r) => r.config === config && !r.error && r.pages.length === 40);
  if (!set.length) continue;
  const base = config.split("-")[0];
  const mupdf = !config.includes("mupdf") ? "no" : config.endsWith("-100") ? "yes, a 100-page PDF open" : config.endsWith("-empty") ? "yes, a one-page PDF, store emptied after each decode" : "yes, a one-page PDF";
  const tab = set.map((r) => r.memory.tabPeak);
  const own = set.map((r) => r.memory.rendererLifetimePeak);
  const idle = set.map((r) => r.memory.idleRenderer + r.memory.idleGpu);
  const read = set.map((r) => median(r.pages.map((p) => p.totalMs - p.decodeMs)));
  const decode = set.map((r) => median(r.pages.map((p) => p.decodeMs)));
  console.log(`| ${LABEL[base]} | ${mupdf} | ${set.length} | ${range(tab)} | ${range(own)} | ${gb(median(idle))} | ${(median(read) / 1000).toFixed(2)} | ${Math.round(median(decode))} |`);
}
const failed = runs.filter((r) => r.error || r.pages.length !== 40);
if (failed.length) console.log(`\nRuns not counted: ${failed.map((r) => `${r.config}-${r.run}`).join(", ")}`);
console.log(`\nChrome ${[...new Set(runs.map((r) => r.chrome))].join(", ")}; threads ${[...new Set(runs.map((r) => r.load?.threads))].join(", ")}; pages refused ${runs.reduce((a, r) => a + r.refused.length, 0)}`);
