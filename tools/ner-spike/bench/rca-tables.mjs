// WebGPU memory RCA: tables.md, results.json and run.json from rca.mjs's experiments.json and
// rca_shapes.py's shapes*.json, in the same folder.
//
//   node tools/ner-spike/bench/rca-tables.mjs ~/redactorator-data/phase-6/runs/bench/webgpu-memory-rca

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const J = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : null);
const ex = J("experiments.json")?.experiments ?? {};
const shapes = { int8emb: J("shapes.json"), int8embgather: J("shapes-gather.json") };
const GiB = (b) => (b == null ? "-" : (b / 2 ** 30).toFixed(2));
const MiB = (b) => (b == null ? "-" : Math.round(b / 2 ** 20));
const row = (c) => `| ${c.join(" | ")} |`;
const table = (h, rows) => [row(h), row(h.map(() => "---")), ...rows.map(row)].join("\n");
const any = Object.values(ex).find((e) => e.chrome);
const header = `_this machine only: Apple M3 Pro, 18 GB, Chrome ${any?.chrome ?? "?"}_`;

function summary(e) {
  const fp = e.fp ?? [];
  const runPh = new Set(e.steps?.filter((s) => s.runs).map((s) => s.phase));
  const max = (f, pred = () => true) => fp.filter(pred).reduce((m, x) => Math.max(m, f(x) ?? 0), 0);
  const last = fp.at(-1);
  const lastRun = [...(e.steps ?? [])].reverse().find((s) => s.runs);
  const afterRunSample = fp.filter((x) => runPh.has(x.phase)).at(-1);
  const g = lastRun?.gpu, l = e.afterLoad;
  const runs = (e.steps ?? []).flatMap((s) => s.runs ?? []);
  const marks = e.final?.marks?.filter((m) => m.label.startsWith("after")) ?? [];
  return {
    peakTree: max((x) => x.total), peakGpuProc: max((x) => x.byType?.gpu), peakRenderer: max((x) => x.byType?.renderer),
    peakRun: max((x) => x.total, (x) => runPh.has(x.phase)),
    afterRun: afterRunSample?.total, final: last?.total, finalGpuProc: last?.byType?.gpu, finalRenderer: last?.byType?.renderer,
    gpuPeak: g?.peakBytes, gpuAfterRun: g?.liveBytes, weights: l?.liveBytes, wasm: g?.wasmMemoryBytes?.[0] ?? l?.wasmMemoryBytes?.[0],
    uploadsMiB: g && l ? MiB(g.mappedAtCreationBytes - l.mappedAtCreationBytes) : "-", uploads: g && l ? g.mappedAtCreation - l.mappedAtCreation : "-",
    downloadsMiB: g ? MiB(g.mapReadBytes) : "-", createdRunsMiB: g && l ? MiB(g.createdBytes - l.createdBytes) : "-",
    destroyed: g?.destroyed, collected: g?.collectedUndestroyed, bySizeLive: g?.bySizeLive,
    runs: runs.map((r) => `${r.tokens}:${r.error ? "ERR" : Math.round(r.ms)}`).join(" "),
    perRunPeak: marks.map((m) => `${m.label.slice(6)}:${MiB(m.peakSinceLastMark)}`).join(" "),
  };
}

const out = ["# WebGPU memory RCA: tables", "", `int8emb (and the int8embgather variant), label set trailed42org, WebGPU, ONNX Runtime Web 1.31.1 (\`ort.webgpu.min.mjs\`: the native WebGPU execution provider, not JSEP). Each experiment in a fresh Chrome. See rca.md for the reading.`.replace("trailed", "trained"), ""];

out.push("## 1. Tensor accounting (exported graph, Python shape inference; rca_shapes.py)", "", "Bytes of every node output for the longest window of each size, 44 labels. 'All' is what a runtime that frees nothing until the end of a run would hold (outputs of Reshape/Squeeze/Unsqueeze/Identity counted apart, as they can alias their input). 'Eager peak' is the largest set alive at once in the stored node order (a lower bound: views are not followed).", "",
  table(["file", "tokens", "words", "all intermediates GiB", "views GiB", "eager peak GiB", "tensors > 160 MiB", "their GiB", "int64 GiB", "per layer GiB", "weights GiB"],
    Object.entries(shapes).flatMap(([f, s]) => Object.values(s ?? {}).map((r) => {
      const layers = Object.entries(r.per_layer).filter(([k]) => k.startsWith("layer")).map(([, v]) => v);
      return [f, r.tokens, r.words, GiB(r.total_bytes), GiB(r.view_bytes), GiB(r.eager_peak_bytes), r.over_160mb, GiB(r.over_160mb_bytes), GiB(r.by_type.INT64),
        layers.length ? `${GiB(Math.min(...layers))}-${GiB(Math.max(...layers))}` : "-", GiB(r.initializer_bytes)];
    }))), "");
const s2048 = shapes.int8emb?.["2048"];
if (s2048) out.push("Largest tensors at 2,048 tokens (int8emb):", "", table(["MiB", "type", "shape", "op", "node"], s2048.largest.slice(0, 8).map((r) => [MiB(r.bytes), r.type, JSON.stringify(r.shape), r.op, r.node])), "");

out.push("## 2-4. Experiments", "", header, "",
  "Outside: macOS footprint of Chrome's process tree sampled every 200 ms (GPU process and renderer apart). Page: GPU buffers counted by wrapping createBuffer/destroy (page/gpu-instrument.mjs). Weights: live GPU bytes after the session was created. Uploads: buffers made with mappedAtCreation during the runs (the runtime's CPU-to-GPU copies); downloads: mapAsync(READ). GiB unless marked.", "",
  table(["exp", "what", "runs (tokens:ms)", "tree peak", "GPU proc peak", "renderer peak", "tree after runs", "tree at end", "GPU live peak", "GPU live after runs", "weights on GPU", "wasm memory", "uploads during runs", "downloads MiB", "GPU bytes created in runs"],
    Object.entries(ex).filter(([, e]) => e.fp).map(([n, e]) => {
      const s = summary(e);
      return [n, e.what, s.runs, GiB(s.peakTree), GiB(s.peakGpuProc), GiB(s.peakRenderer), GiB(s.afterRun), GiB(s.final), GiB(s.gpuPeak), GiB(s.gpuAfterRun), GiB(s.weights), GiB(s.wasm),
        `${s.uploads} (${s.uploadsMiB} MiB)`, s.downloadsMiB, `${s.createdRunsMiB} MiB`];
    })), "",
  "Peak live GPU bytes per run (MiB), from the marks before and after each run:", "",
  table(["exp", "tokens:peak MiB"], Object.entries(ex).filter(([, e]) => e.fp).map(([n, e]) => [n, summary(e).perRunPeak])), "");
// Output checks (rca-checks.sh): run.mjs on the 8 windows of 303-2,048 tokens, 3 repeats, against Python's int8emb outputs.
const checks = ["default", "gather", "patched-int64", "gather-patched-int64", "gather-wasm4"].map((n) => [n, J(`checks/${n}/results.json`)]).filter(([, r]) => r);
if (checks.length) {
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  out.push("## Mitigations with the output check (rca-checks.sh)", "", header, "",
    "run.mjs on the 8 prepared windows (303 to 2,048 tokens), first run plus 3 timed repeats each, outputs compared with Python ONNX Runtime's int8emb outputs (int8embgather is an exact rewrite of int8emb: Python max difference 0.0 on 30 windows). Footprint of the tree, GiB.", "",
    table(["run", "backend", "output check", "span max abs diff", "median of medians ms", "2,048-token window median ms", "worst p90 ms", "load peak", "run peak", "run steady", "after"],
      checks.map(([n, r]) => { const m = r.matrix[0], w = m.run?.windows ?? [], F = m.memory.footprint;
        return [n, m.backendKey, m.check?.passed ? "passed" : "**failed**", m.check?.outputs?.span_logits?.maxAbs.toExponential(2), Math.round(med(w.map((x) => x.medianMs))),
          Math.round(w.find((x) => x.tokens === 2048)?.medianMs), Math.round(Math.max(...w.map((x) => x.p90Ms))), GiB(F.load?.max), GiB(F.run?.max), GiB(F.run?.median), GiB(F.after?.median)]; })), "");
}
writeFileSync(join(dir, "tables.md"), out.join("\n"));
writeFileSync(join(dir, "results.json"), JSON.stringify({ shapes: Object.fromEntries(Object.entries(shapes).map(([f, s]) => [f, Object.fromEntries(Object.entries(s ?? {}).map(([k, r]) => [k, { ...r, rows: undefined }]))])),
  experiments: Object.fromEntries(Object.entries(ex).map(([n, e]) => [n, { ...e, summary: e.fp ? summary(e) : null, final: e.final ? { ...e.final, timeline: undefined } : null }])) }, null, 1));
console.log(`wrote ${dir}/tables.md, results.json`);
