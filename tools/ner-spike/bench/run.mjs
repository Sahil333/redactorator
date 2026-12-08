// Bench driver: runs the ONNX files in Chrome (Playwright, channel "chrome") and measures cold
// load, time per window, the browser's outputs against Python's, and the memory of Chrome's whole
// process tree read from outside Chrome. See README.md.
//
//   node tools/ner-spike/bench/run.mjs --all      the full matrix (run on a quiet machine)
//   node tools/ner-spike/bench/run.mjs --quick    one precision, few windows: a working test
//   node tools/ner-spike/bench/run.mjs --cycle    storage, and load/unload cycles in a worker (cycles.mjs)
//
// Options: --run-name NAME  --models DIR  --inputs DIR  --out DIR  --precisions fp32,fp16,int8
//   --backends webgpu,wasm-1,wasm-N  --label-sets small,trained42  --windows N  --repeats N
//   --threads N (the "several threads" count, default 4: ONNX Runtime Web's own default here)
//   --hog-mb 300  --interval 200 (ps sampling, ms)  --footprint-interval 1000
//   --no-hog  --no-throttle  --headed  --session-options '{"enableCpuMemArena":false}'

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, totalmem, cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { compareArrays, summarise, argmax } from "./compare.mjs";
import { forgetBlobs, fromB64, labelSets, readFloat32, readIndex } from "./inputs.mjs";
import { Sampler } from "./memory.mjs";
import { DEFAULTS, startServer } from "./server.mjs";
import { makeTables } from "./tables.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const list = (n, d) => opt(n, d)?.split(",").filter(Boolean);

if (flag("cycle")) { await import("./cycles.mjs"); process.exit(0); } // load/unload cycles: cycles.mjs
const quick = flag("quick");
if (!quick && !flag("all")) { console.error("say --all, --quick or --cycle (see the top of run.mjs)"); process.exit(2); }
const MODELS = resolve(opt("models", DEFAULTS.models));
const INPUTS = resolve(opt("inputs", DEFAULTS.inputs));
const manifest = JSON.parse(readFileSync(join(MODELS, "manifest.json"), "utf8"));
const THREADS = Number(opt("threads", 4));
const cfg = {
  precisions: list("precisions", quick ? "int8" : Object.keys(manifest.files).join(",")),
  backends: list("backends", "webgpu,wasm-1,wasm-N"),
  labelSets: list("label-sets", labelSets(INPUTS).join(",")),
  windows: opt("windows") ? Number(opt("windows")) : quick ? 3 : 0, // 0: every prepared window
  repeats: Number(opt("repeats", quick ? 2 : 5)),
  hogMb: flag("no-hog") ? 0 : Number(opt("hog-mb", 300)),
  hogWindows: quick ? 2 : 4, throttleWindows: quick ? 2 : 4,
  throttle: !flag("no-throttle"), headless: !flag("headed"),
  intervalMs: Number(opt("interval", 200)), footprintMs: Number(opt("footprint-interval", 1000)),
  pageMemoryTimeoutMs: 25000, // measureUserAgentSpecificMemory answered in about 15 s here
};
const runName = opt("run-name", `${quick ? "quick" : "all"}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
const OUT = join(resolve(opt("out", join(homedir(), "redactorator-data", "phase-6", "runs", "bench"))), runName);
mkdirSync(OUT, { recursive: true });

const PORT = 4321, ORIGIN = `http://127.0.0.1:${PORT}`;
// Chrome itself may resolve no host but 127.0.0.1; the context also aborts any request to another origin.
const LAUNCH = { channel: "chrome", headless: cfg.headless,
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--js-flags=--expose-gc"] };
// --session-options '<json>': merged into InferenceSession.create's options (export/README.md, memory options).
const SESSION_OPTIONS = JSON.parse(opt("session-options", "{}"));
// RCA only: --reference P compares with Python's outputs of precision P (for an exact rewrite of P's
// graph); --ort-patched DIR serves a patched runtime copy at /ortpatched/ and loads its ort.webgpu.mjs.
const REFERENCE = opt("reference");
const ORT_PATCHED = opt("ort-patched");
const BACKENDS = Object.fromEntries(Object.entries({ webgpu: { backend: "webgpu", threads: THREADS }, "wasm-1": { backend: "wasm", threads: 1 }, "wasm-N": { backend: "wasm", threads: THREADS } })
  .map(([k, v]) => [k, { ...v, sessionOptions: SESSION_OPTIONS }]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MB = 1 << 20;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function withTimeout(p, ms, what) {
  let t;
  return Promise.race([p, new Promise((_, bad) => { t = setTimeout(() => bad(new Error(`${what}: no answer in ${ms / 1000} s`)), ms); })])
    .finally(() => clearTimeout(t));
}

// One fresh Chrome per call. `body(page, ctx)` does the work; the browser always closes.
async function withBrowser(body) {
  const server = await chromium.launchServer(LAUNCH);
  const pid = server.process().pid;
  const sampler = new Sampler(pid, { intervalMs: cfg.intervalMs, footprintMs: cfg.footprintMs });
  const events = { console: [], pageErrors: [], blocked: [], crashed: false };
  let browser;
  try {
    browser = await chromium.connect(server.wsEndpoint());
    const context = await browser.newContext();
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(ORIGIN + "/")) return route.continue();
      events.blocked.push(u.slice(0, 200));
      return route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    page.on("console", (m) => events.console.length < 200 && events.console.push(`${m.type()}: ${m.text().slice(0, 500)}`));
    page.on("pageerror", (e) => events.pageErrors.push(String(e.message).slice(0, 500)));
    page.on("crash", () => { events.crashed = true; });
    await page.goto(`${ORIGIN}/page/${opt("page", "index.html")}`); // --page rca.html: with GPU buffer counters
    await page.waitForFunction(() => window.benchReady === true);
    sampler.start();
    let result;
    try { result = await body(page, { sampler, browser, context }); }
    catch (e) { result = { ok: false, driverError: String(e.message).slice(0, 1000) }; }
    const memory = await sampler.stop();
    return { ...result, memory, events, chromeVersion: browser.version() };
  } finally {
    if (sampler.running) await sampler.stop().catch(() => {});
    await browser?.close().catch(() => {});
    await server.close().catch(() => {});
    await server.kill().catch(() => {});
  }
}

const modelUrl = (p) => `${ORIGIN}/models/${manifest.files[p].file}`;
const ev = (page, fn, arg, ms, what) => withTimeout(page.evaluate(fn, arg), ms, what);
const pageMemory = (page) => ev(page, (t) => window.bench.pageMemory(t), cfg.pageMemoryTimeoutMs, cfg.pageMemoryTimeoutMs + 5000, "pageMemory").catch((e) => ({ error: e.message }));

async function loadAndRun(page, sampler, { precision, backendKey, labelSet, windows, repeats, phasePrefix = "" }) {
  const b = BACKENDS[backendKey];
  sampler.setPhase(phasePrefix + "baseline");
  await sleep(2000);
  sampler.setPhase(phasePrefix + "load");
  const load = await ev(page, (a) => window.bench.load(a), { modelUrl: modelUrl(precision), ...b, ...(ORT_PATCHED ? { bundle: "/ortpatched/ort.webgpu.mjs" } : {}) }, 20 * 60e3, "load");
  sampler.setPhase(phasePrefix + "settle");
  await sleep(1000);
  const memAfterLoad = await pageMemory(page);
  if (!load.ok) return { load, memAfterLoad };
  sampler.setPhase(phasePrefix + "run");
  const run = await ev(page, (a) => window.bench.run(a), { inputsBase: "/inputs", labelSet, limit: windows, repeats }, 60 * 60e3, "run");
  sampler.setPhase(phasePrefix + "after");
  await sleep(1000);
  const memAfterRun = await pageMemory(page);
  const gpu = await page.evaluate(() => window.gpuStats?.() ?? null);
  return { load, run, memAfterLoad, memAfterRun, gpu };
}

// Compare and strip the raw outputs (they are not stored).
function check(run, precision, labelSet) {
  precision = REFERENCE ?? precision;
  if (!run?.windows) return null;
  const index = readIndex(INPUTS, labelSet);
  const byId = new Map(index.windows.map((w) => [w.id, w]));
  const perWindow = [];
  for (const w of run.windows) {
    const ref = byId.get(w.id)?.outputs?.[precision];
    if (!w.outputs || !ref) { perWindow.push({ id: w.id, missing: !ref ? "no Python output for this precision" : "no browser output" }); delete w.outputs; continue; }
    const r = { id: w.id, outputs: {} };
    for (const [name, o] of Object.entries(w.outputs)) {
      const a = fromB64(o.b64), b = readFloat32(INPUTS, labelSet, precision, ref[name]);
      r.outputs[name] = compareArrays(a, b);
      if (name === "count_logits") r.countArgmaxSame = argmax(a) === argmax(b);
    }
    perWindow.push(r);
    delete w.outputs;
  }
  forgetBlobs();
  const s = summarise(perWindow.filter((w) => !w.missing));
  const missing = perWindow.filter((w) => w.missing).length;
  const passed = missing === 0 && s.countArgmaxDiffer === 0 && Object.values(s.outputs).every((o) =>
    o.errors === 0 && o.nan === 0 && o.finiteMismatch === 0 && Object.values(o.thresholds).every((t) => t.windowsDiffering === 0));
  return { passed, missing, ...s, perWindow };
}

const results = { runName, quick, config: cfg, matrix: [], hog: [], throttle: null };
const save = () => writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));

// Try to send the throttle to the page's worker targets as well, through the browser's CDP session.
async function throttleWorkers(browser, rate) {
  const cdp = await browser.newBrowserCDPSession();
  const out = [];
  try {
    const { targetInfos } = await cdp.send("Target.getTargets");
    const workers = targetInfos.filter((t) => t.type === "worker");
    for (const w of workers) {
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: w.targetId, flatten: false });
        const reply = new Promise((ok) => {
          const on = (m) => {
            const msg = m.sessionId === sessionId ? JSON.parse(m.message) : null;
            if (msg?.id === 1) { cdp.off("Target.receivedMessageFromTarget", on); ok(msg); }
          };
          cdp.on("Target.receivedMessageFromTarget", on);
        });
        await cdp.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: 1, method: "Emulation.setCPUThrottlingRate", params: { rate } }) });
        out.push({ url: w.url.slice(-60), reply: await withTimeout(reply, 5000, "worker reply").catch((e) => ({ error: e.message })) });
      } catch (e) { out.push({ url: w.url.slice(-60), error: String(e.message).slice(0, 300) }); }
    }
    return { workers: workers.length, attempts: out };
  } catch (e) { return { error: String(e.message).slice(0, 300) }; }
  finally { await cdp.detach().catch(() => {}); }
}

const label = (o) => `${o.precision} ${o.backendKey} ${o.labelSet ?? ""}`.trim();
const t0 = Date.now();
let chromeVersion = null;
log(`run ${runName} -> ${OUT}`);
log(`precisions ${cfg.precisions} backends ${cfg.backends} label sets ${cfg.labelSets} windows ${cfg.windows || "all"} repeats ${cfg.repeats}`);
if (!cfg.labelSets.length) { console.error(`no prepared inputs in ${INPUTS}`); process.exit(2); }

const { server } = await startServer({ port: PORT, models: MODELS, inputs: INPUTS, ortPatched: ORT_PATCHED });
const stop = async () => { server.close(); };
process.on("SIGINT", async () => { await stop(); process.exit(130); });
try {
  // 1. The matrix: precision x backend x label set, a fresh browser each.
  for (const precision of cfg.precisions) for (const backendKey of cfg.backends) for (const labelSet of cfg.labelSets) {
    const o = { precision, backendKey, labelSet, ...BACKENDS[backendKey], file: manifest.files[precision].file, fileBytes: manifest.files[precision].bytes };
    log(`matrix: ${label(o)}`);
    const r = await withBrowser((page, { sampler }) => loadAndRun(page, sampler, { ...o, windows: cfg.windows, repeats: cfg.repeats }));
    chromeVersion ??= r.chromeVersion;
    r.check = check(r.run, precision, labelSet);
    results.matrix.push({ ...o, ...r });
    const w = r.run?.windows ?? [];
    log(`  load ${r.load?.ok ? `ok fetch ${r.load.fetchMs?.toFixed(0)} ms create ${r.load.createMs?.toFixed(0)} ms` : `FAILED ${r.load?.stage ?? ""} ${r.load?.error?.message ?? r.driverError ?? ""}`}` +
      (w.length ? `; ${w.length} windows, median of medians ${median(w.map((x) => x.medianMs)).toFixed(0)} ms` : "") +
      (r.check ? `; output check ${r.check.passed ? "passed" : "FAILED"} (max |diff| span ${r.check.outputs.span_logits?.maxAbs.toExponential(2)})` : "") +
      `; rss peak ${mb(r.memory?.rss?.load?.max)} load / ${mb(r.memory?.rss?.run?.max)} run` + (r.events.crashed ? "; TAB CRASHED" : ""));
    save();
  }
  // 2. A second heavy consumer in the tab (stand-in), then load and a short run.
  if (cfg.hogMb > 0) {
    const ls = cfg.labelSets[0];
    const pairs = quick ? [[cfg.precisions[0], "wasm-N"]] : cfg.precisions.flatMap((p) => cfg.backends.map((b) => [p, b]));
    for (const [precision, backendKey] of pairs) {
      const o = { precision, backendKey, labelSet: ls, ...BACKENDS[backendKey], hogMb: cfg.hogMb, file: manifest.files[precision].file };
      log(`with a ${cfg.hogMb} MB stand-in worker: ${label(o)}`);
      const r = await withBrowser(async (page, { sampler }) => {
        sampler.setPhase("before-hog"); await sleep(1500);
        sampler.setPhase("hog");
        const hog = await ev(page, (mb) => window.bench.hog(mb), cfg.hogMb, 5 * 60e3, "hog");
        const rest = await loadAndRun(page, sampler, { ...o, windows: cfg.hogWindows, repeats: 2 });
        return { hog, ...rest };
      });
      r.check = check(r.run, precision, ls);
      results.hog.push({ ...o, standIn: `a Web Worker holding ${cfg.hogMb} MB of touched ArrayBuffers; a stand-in for the app's PDF worker, not the app`, ...r });
      log(`  hog ${r.hog?.ok ? "ok" : "FAILED"}; load ${r.load?.ok ? "ok" : `FAILED ${r.load?.error?.message ?? r.driverError ?? ""}`}; run ${r.run?.ok ? "ok" : "not ok"}; rss peak ${mb(r.memory?.rss?.run?.max ?? r.memory?.rss?.load?.max)}` + (r.events.crashed ? "; TAB CRASHED" : ""));
      save();
    }
  }
  // 3. Throttled run: the smallest file that passed the output check, WebAssembly with several threads.
  if (cfg.throttle) {
    const passing = results.matrix.filter((m) => m.backendKey === "wasm-N" && m.check?.passed).sort((a, b) => a.fileBytes - b.fileBytes);
    const loaded = results.matrix.filter((m) => m.backendKey === "wasm-N" && m.load?.ok && m.run?.ok).sort((a, b) => a.fileBytes - b.fileBytes);
    const pick = passing[0] ?? loaded[0];
    const why = passing[0] ? "the smallest file that passed the output check on wasm-N"
      : "NO file passed the output check on wasm-N; this is the smallest file that loaded and ran there";
    if (!pick) results.throttle = { skipped: "no file loaded and ran on wasm-N" };
    else {
      const o = { precision: pick.precision, backendKey: "wasm-N", labelSet: cfg.labelSets[0], ...BACKENDS["wasm-N"], rate: 4 };
      log(`throttled x4: ${label(o)}`);
      const r = await withBrowser(async (page, { sampler, browser, context }) => {
        const probe = () => ev(page, () => window.bench.probe(1e8), null, 5 * 60e3, "probe");
        const runShort = () => ev(page, (a) => window.bench.run(a), { inputsBase: "/inputs", labelSet: o.labelSet, limit: cfg.throttleWindows, repeats: 2, returnOutputs: false }, 30 * 60e3, "run");
        const out = { probeBefore: await probe() };
        out.load = await ev(page, (a) => window.bench.load(a), { modelUrl: modelUrl(o.precision), ...BACKENDS["wasm-N"] }, 20 * 60e3, "load");
        if (!out.load.ok) return out;
        sampler.setPhase("run-unthrottled"); out.runBefore = await runShort();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        out.probePageThrottled = await probe();
        sampler.setPhase("run-page-throttled"); out.runPageThrottled = await runShort();
        out.workerThrottle = await throttleWorkers(browser, 4);
        out.probeWorkersToo = await probe();
        sampler.setPhase("run-workers-too"); out.runWorkersToo = await runShort();
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        return out;
      });
      results.throttle = { ...o, why, ...r };
      const m = (x) => median((x?.windows ?? []).map((w) => w.medianMs));
      log(`  probe main ${r.probeBefore?.mainMs?.toFixed(0)} -> ${r.probePageThrottled?.mainMs?.toFixed(0)} ms, fresh worker ${r.probeBefore?.workerMs?.toFixed(0)} -> ${r.probePageThrottled?.workerMs?.toFixed(0)} ms, kept worker ${r.probeBefore?.keptWorkerMs?.toFixed(0)} -> ${r.probePageThrottled?.keptWorkerMs?.toFixed(0)} ms; ` +
        `run ${m(r.runBefore).toFixed(0)} -> ${m(r.runPageThrottled).toFixed(0)} -> ${m(r.runWorkersToo).toFixed(0)} ms (unthrottled, page throttled, after the attempt on worker targets: ${(r.workerThrottle?.attempts ?? []).map((a) => a.reply?.error?.message ?? a.reply?.error ?? a.error ?? "accepted").join("; ")})`);
    }
    save();
  }
} finally {
  await stop();
}

function median(a) { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; }
function mb(b) { return b == null ? "-" : `${(b / MB).toFixed(0)} MB`; }

const pkg = JSON.parse(readFileSync(join(HERE, "node_modules", "onnxruntime-web", "package.json"), "utf8"));
const lock = readFileSync(join(HERE, "pnpm-lock.yaml"), "utf8");
const machine = execFileSync("sysctl", ["-n", "machdep.cpu.brand_string"]).toString().trim();
results.machine = { cpu: machine, logicalCpus: cpus().length, memoryBytes: totalmem(), chrome: chromeVersion };
save();
const runJson = {
  command: `node ${process.argv.slice(1).join(" ")}`, cwd: process.cwd(), date: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000),
  versions: { onnxruntimeWeb: pkg.version, onnxruntimeWebIntegrity: /onnxruntime-web@[\d.]+:\s*\n\s*resolution: \{integrity: ([^}]+)\}/.exec(lock)?.[1],
    chrome: chromeVersion, playwright: JSON.parse(readFileSync(join(HERE, "..", "..", "..", "node_modules", "@playwright", "test", "package.json"), "utf8")).version,
    node: process.version },
  launchOptions: LAUNCH, contextRule: `every request not starting ${ORIGIN}/ is aborted`, machine: results.machine,
  models: { dir: MODELS, manifest: Object.fromEntries(Object.entries(manifest.files).map(([k, v]) => [k, { file: v.file, bytes: v.bytes, sha256: v.sha256 }])) },
  inputs: INPUTS, config: cfg,
};
writeFileSync(join(OUT, "run.json"), JSON.stringify(runJson, null, 1));
writeFileSync(join(OUT, "tables.md"), makeTables(results, runJson));
log(`wrote ${OUT}/results.json, tables.md, run.json`);
