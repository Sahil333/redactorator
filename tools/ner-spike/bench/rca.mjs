// WebGPU memory RCA, experiments: int8emb, label set trained42org, on WebGPU unless an experiment says
// otherwise. Each experiment runs in a fresh Chrome on page/rca.html (GPU buffer counters) with the
// footprint of every Chrome process sampled every 200 ms, split by process type.
//
//   caffeinate -dimsu node tools/ner-spike/bench/rca.mjs [--only e1,e2] [--run-name NAME]
//
// Inputs: ~/redactorator-data/phase-6/runs/bench-inputs-followup/b{512,1024,2048}/trained42org.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, totalmem } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { Sampler } from "./memory.mjs";
import { DEFAULTS, startServer } from "./server.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const DATA = join(homedir(), "redactorator-data", "phase-6");
const OUT = join(DATA, "runs", "bench", opt("run-name", "webgpu-memory-rca"));
mkdirSync(OUT, { recursive: true });
const PORT = 4321, ORIGIN = `http://127.0.0.1:${PORT}`;
const LAUNCH = { channel: "chrome", headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--js-flags=--expose-gc"] };
const manifest = JSON.parse(readFileSync(join(DEFAULTS.models, "manifest.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const W = (size, id = "longest") => ({ inputsBase: "/inputs", labelSet: `b${size}/trained42org`, id });
const rep = (n, x) => Array.from({ length: n }, () => x);
const spread2048 = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => W(2048, i)); // the 8 prepared windows, 303 to 2,048 tokens
const SEQ = [...spread2048, W(2048), W(2048)]; // the mitigation sequence
const gpu = (extra = {}) => ({ executionProviders: [{ name: "webgpu", ...extra }] });

const EXPERIMENTS = {
  t512: { what: "instrumentation test: the 512-token window three times, then release (allowed beside accuracy jobs with --allow-busy)", small: true, steps: [{ run: rep(3, W(512)) }, { release: true }, { wait: 3000 }] },
  t512g: { what: "int8embgather at 512 tokens, verbose placement (allowed beside accuracy jobs)", small: true, file: "int8embgather", logLevel: "verbose", sessionOptions: { logSeverityLevel: 0, logVerbosityLevel: 0 }, steps: [{ run: rep(3, W(512)) }, { release: true }, { wait: 3000 }] },
  e1: { what: "one 2,048-token window, run once", steps: [{ run: [W(2048)] }] },
  e2: { what: "the 2,048-token window five times; then release; then close the page", steps: [{ run: rep(5, W(2048)) }, { release: true }, { wait: 5000 }, { closePage: true }, { wait: 5000 }] },
  e3: { what: "ascending: 512, 1,024, 2,048", steps: [{ run: [W(512), W(1024), W(2048)] }] },
  e4: { what: "descending: 2,048, 1,024, 512", steps: [{ run: [W(2048), W(1024), W(512)] }] },
  e5: { what: "2,048 once, then 512 five times", steps: [{ run: [W(2048), ...rep(5, W(512))] }] },
  e6: { what: "verbose log: node placement, one 512-token window (placement does not depend on length)", small: true, logLevel: "verbose", sessionOptions: { logSeverityLevel: 0, logVerbosityLevel: 0 }, steps: [{ run: [W(512)] }] },
  // Mitigations, on the same sequence: the 8 windows of 303 to 2,048 tokens, then the 2,048 one twice.
  m0: { what: "mitigation baseline: default (storageBufferCacheMode bucket)", steps: [{ run: SEQ }] },
  m1: { what: "storageBufferCacheMode disabled", sessionOptions: gpu({ storageBufferCacheMode: "disabled" }), steps: [{ run: SEQ }] },
  m2: { what: "storageBufferCacheMode lazyRelease", sessionOptions: gpu({ storageBufferCacheMode: "lazyRelease" }), steps: [{ run: SEQ }] },
  m3: { what: "storageBufferCacheMode simple", sessionOptions: gpu({ storageBufferCacheMode: "simple" }), steps: [{ run: SEQ }] },
  g0: { what: "graph change: int8embgather (flat Gather instead of expanded int64 index), default cache mode", file: "int8embgather", steps: [{ run: SEQ }] },
  g1: { what: "int8embgather with storageBufferCacheMode disabled", file: "int8embgather", sessionOptions: gpu({ storageBufferCacheMode: "disabled" }), steps: [{ run: SEQ }] },
  p1: { what: "PATCHED runtime copy (experiment only): enableInt64 passed to the WebGPU EP", patched: true, sessionOptions: gpu({ enableInt64: true }), steps: [{ run: SEQ }] },
  t512p: { what: "PATCHED runtime, enableInt64, 512 tokens, verbose placement (test)", small: true, patched: true, logLevel: "verbose", sessionOptions: { ...gpu({ enableInt64: true }), logSeverityLevel: 0, logVerbosityLevel: 0 }, steps: [{ run: rep(3, W(512)) }] },
  p2: { what: "int8embgather + PATCHED runtime with enableInt64 (experiment only)", file: "int8embgather", patched: true, sessionOptions: gpu({ enableInt64: true }), steps: [{ run: SEQ }] },
  p3: { what: "PATCHED runtime: maxNumPendingDispatches 1 (submit after every dispatch), int8emb", patched: true, sessionOptions: gpu({ maxNumPendingDispatches: 1 }), steps: [{ run: SEQ }] },
  k616: { what: "cap test, default: the 616-token window twice", steps: [{ run: rep(2, W(2048, 1)) }] },
  k850: { what: "cap test, default: the 850-token window twice", steps: [{ run: rep(2, W(2048, 3)) }] },
  k1197: { what: "cap test, default: the 1,197-token window twice", steps: [{ run: rep(2, W(2048, 5)) }] },
  k1197gp: { what: "cap test, int8embgather + patched enableInt64: the 1,197-token window twice", file: "int8embgather", patched: true, sessionOptions: gpu({ enableInt64: true }), steps: [{ run: rep(2, W(2048, 5)) }] },
  m4: { what: "session released and created again before each window over 1,024 tokens", steps: SEQ.flatMap((w, i) => (i > 0 && (i >= 6)) ? [{ release: true }, { load: true }, { run: [w] }] : [{ run: [w] }]) },
};

async function experiment(name, e) {
  const server = await chromium.launchServer(LAUNCH);
  const sampler = new Sampler(server.process().pid, { intervalMs: 200, footprintMs: 200 });
  const events = { console: [], crashed: false, blocked: 0 };
  const out = { name, what: e.what, file: e.file ?? "int8emb", sessionOptions: e.sessionOptions ?? {}, steps: [] };
  let browser;
  try {
    browser = await chromium.connect(server.wsEndpoint());
    const context = await browser.newContext();
    await context.route("**/*", (r) => (r.request().url().startsWith(ORIGIN + "/") ? r.continue() : (events.blocked++, r.abort("blockedbyclient"))));
    let page = await context.newPage();
    events.placed = [];
    page.on("console", (m) => {
      const t = m.text();
      if (/placed on|Memcpy|Number of nodes|Node\(s\)|copy node|fallback/i.test(t) && !/Candidate for fallback/.test(t)) events.placed.push(t.slice(0, 20000));
      if (events.console.length < 4000) events.console.push(t.slice(0, 300));
    });
    page.on("crash", () => { events.crashed = true; });
    await page.goto(`${ORIGIN}/page/rca.html`);
    await page.waitForFunction(() => window.benchReady === true);
    out.chrome = browser.version();
    sampler.start();
    sampler.setPhase("baseline"); await sleep(2000);
    const load = async () => page.evaluate((a) => window.bench.load(a),
      { modelUrl: `${ORIGIN}/models/${manifest.files[e.file ?? "int8emb"].file}`, backend: "webgpu", threads: 4, sessionOptions: e.sessionOptions ?? {}, logLevel: e.logLevel ?? "warning", bundle: e.patched ? "/ortpatched/ort.webgpu.mjs" : null });
    sampler.setPhase("load");
    out.load = await load();
    out.afterLoad = await page.evaluate(() => window.gpuStats());
    let k = 0;
    for (const st of e.steps) {
      const phase = `s${k++}:${Object.keys(st)[0]}`;
      sampler.setPhase(phase);
      const r = { phase };
      if (st.run) r.runs = await page.evaluate((items) => window.bench.runSeq({ items }), st.run);
      if (st.release) r.release = await page.evaluate(() => window.bench.release().then(() => (globalThis.gc?.(), true)));
      if (st.load) r.load = await load();
      if (st.wait) await sleep(st.wait);
      if (st.closePage) { await page.close(); page = await context.newPage(); r.closed = true; }
      r.gpu = st.closePage ? null : await page.evaluate(() => window.gpuStats?.() ?? null).catch(() => null);
      r.t = Date.now() - sampler.t0;
      out.steps.push(r);
      const runs = r.runs ?? [];
      log(`  ${name} ${phase}: ${runs.map((x) => `${x.tokens}:${x.error ? "ERR " + x.error.message : Math.round(x.ms) + "ms"}`).join(" ")} ` +
        (r.gpu ? `live GPU ${(r.gpu.liveBytes / 2 ** 20).toFixed(0)} MiB peak ${(r.gpu.peakBytes / 2 ** 20).toFixed(0)} MiB` : ""));
    }
    sampler.setPhase("end"); await sleep(2000);
    if (!page.isClosed()) out.final = await page.evaluate(() => window.gpuStats({ timeline: true })).catch(() => null);
  } catch (e2) { out.driverError = String(e2.message).slice(0, 800); }
  finally {
    out.memory = sampler.running ? await sampler.stop() : null;
    out.fp = sampler.fp.map((x) => ({ t: x.t, phase: x.phase, total: x.total, byType: x.byType }));
    out.events = { crashed: events.crashed, blocked: events.blocked, consoleCount: events.console.length,
      placed: events.placed, placement: events.console.filter((c) => /assigned|Node placements|CPUExecutionProvider|WebGpuExecutionProvider|fallback|MemcpyToHost|MemcpyFromHost/i.test(c)).slice(0, 400),
      errors: events.console.filter((c) => /error|fail/i.test(c)).slice(0, 20) };
    await browser?.close().catch(() => {});
    await server.close().catch(() => {});
  }
  return out;
}

const only = opt("only")?.split(",");
const PATCHED = "/private/tmp/claude-501/s/693643039783/scratchpad/bench/ort-patched";
const { server } = await startServer({ port: PORT, inputs: join(DATA, "runs", "bench-inputs-followup"), ortPatched: PATCHED });
const results = { started: new Date().toISOString(), experiments: {} };
const path = join(OUT, "experiments.json");
try { Object.assign(results.experiments, JSON.parse(readFileSync(path, "utf8")).experiments); } catch {}
try {
  for (const [name, e] of Object.entries(EXPERIMENTS)) {
    if (only && !only.includes(name)) continue;
    // Wait until no accuracy job is alive: a run that can reach 18 GB must not overlap one.
    let waited = 0;
    while (!(EXPERIMENTS[name].small && argv.includes("--allow-busy")) && execFileSync("bash", ["-c", "ps aux | grep -E 'followup_runs\\.sh|harness\\.|export\\.compare' | grep -v grep | wc -l"]).toString().trim() !== "0") { await sleep(15000); waited += 15; }
    if (waited) log(`${name}: waited ${waited} s for accuracy jobs to end`);
    log(`${name}: ${e.what}`);
    const r = await experiment(name, e);
    r.quiet = e.small && argv.includes("--allow-busy") ? { checkedAtStart: false, note: "512-token test run beside accuracy jobs" } : { checkedAtStart: true, waitedSeconds: waited };
    const fpMax = Math.max(...r.fp.map((x) => x.total ?? 0));
    log(`  footprint peak ${(fpMax / 2 ** 30).toFixed(2)} GiB; GPU process peak ${(Math.max(...r.fp.map((x) => x.byType?.gpu ?? 0)) / 2 ** 30).toFixed(2)} GiB; final ${((r.fp.at(-1)?.total ?? 0) / 2 ** 30).toFixed(2)} GiB` +
      (r.driverError ? ` DRIVER ERROR ${r.driverError}` : "") + (r.events.crashed ? " CRASHED" : ""));
    results.experiments[name] = r;
    writeFileSync(path, JSON.stringify(results, null, 1));
  }
} finally { server.close(); }
log(`wrote ${path}`);
