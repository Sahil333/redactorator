// Memory of a Chrome process tree, read from outside Chrome.
//
// Two samplers run side by side while a phase label is set by the driver:
//  - `ps -A -o pid=,ppid=,rss=,command=` every `intervalMs`: the tree is the root pid and all its
//    descendants; RSS is summed over them. Summed RSS counts shared pages (the Chrome framework,
//    shared memory between renderer and GPU process) once per process, so it over-counts.
//  - macOS `footprint --noCategories -f bytes -p <pid>...` every `footprintMs`: its "Summary
//    Footprint" over the same pids is the phys_footprint (dirty + compressed memory charged to each
//    process), which does not double-count shared clean pages. It does not include clean file-backed
//    pages, so it can under-count what the processes keep resident.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function processType(command) {
  const m = / --type=([a-z-]+)/.exec(command);
  if (!m) return "browser";
  if (m[1] === "gpu-process") return "gpu";
  if (m[1] === "utility") return /--utility-sub-type=([\w.]+)/.exec(command)?.[1] ?? "utility";
  return m[1];
}

export async function processTree(root) {
  const { stdout } = await run("ps", ["-A", "-o", "pid=,ppid=,rss=,command="], { maxBuffer: 64 << 20 });
  const rows = stdout.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], rss: +m[3] * 1024, type: processType(m[4]) }));
  const keep = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows) if (!keep.has(r.pid) && keep.has(r.ppid)) { keep.add(r.pid); grew = true; }
  }
  return rows.filter((r) => keep.has(r.pid));
}

export async function footprint(pids) {
  if (!pids.length) return null;
  try {
    const { stdout } = await run("footprint", ["--noCategories", "-f", "bytes", ...pids.flatMap((p) => ["-p", String(p)])],
      { maxBuffer: 64 << 20 });
    const per = {};
    for (const m of stdout.matchAll(/\[(\d+)\]: [^\n]*Footprint: (\d+) B[\s\S]*?phys_footprint_peak: (\d+) B/g))
      per[m[1]] = { footprint: +m[2], peak: +m[3] };
    const summary = /Summary Footprint: (\d+) B/.exec(stdout);
    const total = summary ? +summary[1] : Object.values(per).reduce((a, b) => a + b.footprint, 0);
    return { total, per };
  } catch (e) { return { error: String(e.message).slice(0, 300) }; }
}

export class Sampler {
  constructor(root, { intervalMs = 200, footprintMs = 1000 } = {}) {
    Object.assign(this, { root, intervalMs, footprintMs, phase: "start", rss: [], fp: [], running: false, pids: [] });
  }
  setPhase(phase) { this.phase = phase; }
  start() {
    this.running = true;
    this.t0 = Date.now();
    this.loops = [this.#rssLoop(), this.#fpLoop()];
  }
  async #rssLoop() {
    while (this.running) {
      const t = Date.now();
      try {
        const tree = await processTree(this.root);
        this.pids = tree.map((r) => r.pid);
        this.types = new Map(tree.map((r) => [String(r.pid), r.type]));
        const byType = {};
        for (const r of tree) byType[r.type] = (byType[r.type] ?? 0) + r.rss;
        this.rss.push({ t: t - this.t0, phase: this.phase, total: tree.reduce((a, r) => a + r.rss, 0), byType, n: tree.length });
      } catch (e) { this.rss.push({ t: t - this.t0, phase: this.phase, error: String(e.message) }); }
      await sleep(Math.max(0, this.intervalMs - (Date.now() - t)));
    }
  }
  async #fpLoop() {
    while (this.running) {
      const t = Date.now(), phase = this.phase;
      const f = await footprint(this.pids);
      if (f && !f.error) {
        const byType = {};
        for (const [pid, v] of Object.entries(f.per)) { const k = this.types?.get(pid) ?? "?"; byType[k] = (byType[k] ?? 0) + v.footprint; }
        this.fp.push({ t: t - this.t0, phase, total: f.total, byType });
      }
      else if (f) this.fp.push({ t: t - this.t0, phase, error: f.error });
      await sleep(Math.max(0, this.footprintMs - (Date.now() - t)));
    }
  }
  async stop() {
    this.running = false;
    await Promise.all(this.loops);
    // Each process's own lifetime peak footprint; their sum is an upper bound (peaks at different times).
    this.peaks = await footprint(this.pids);
    return this.summary();
  }
  summary() {
    const stats = (samples, phase) => {
      const v = samples.filter((s) => s.phase === phase && s.total != null).map((s) => s.total).sort((a, b) => a - b);
      return v.length ? { n: v.length, median: v[v.length >> 1], max: v[v.length - 1], min: v[0] } : null;
    };
    const phases = [...new Set(this.rss.map((s) => s.phase))];
    const byPhase = (samples) => Object.fromEntries(phases.map((p) => [p, stats(samples, p)]));
    const peakByType = {};
    for (const s of this.rss) for (const [k, v] of Object.entries(s.byType ?? {})) peakByType[k] = Math.max(peakByType[k] ?? 0, v);
    const fpPeakByType = {};
    for (const s of this.fp) for (const [k, v] of Object.entries(s.byType ?? {})) fpPeakByType[k] = Math.max(fpPeakByType[k] ?? 0, v);
    return {
      rss: byPhase(this.rss), footprint: byPhase(this.fp), rssPeakByProcessType: peakByType, footprintPeakByProcessType: fpPeakByType,
      sumOfProcessPeakFootprints: this.peaks?.per ? Object.values(this.peaks.per).reduce((a, b) => a + b.peak, 0) : null,
      footprintErrors: this.fp.filter((s) => s.error).length, samples: { rss: this.rss.length, footprint: this.fp.length },
    };
  }
}
