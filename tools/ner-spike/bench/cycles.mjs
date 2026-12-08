// Cycle mode (`run.mjs --cycle`): where the model's bytes come from in a real tab, and unloading.
// Small on purpose (about ten minutes). Per configuration, in a fresh Chrome with a fresh profile:
//   1. store the file once in OPFS and in Cache Storage (time each; a refusal is a result);
//   2. three cycles: fresh worker -> read from OPFS -> create -> run 3 windows -> release -> terminate;
//   3. one reuse cycle: release the session but keep the worker, then read and create again in it;
//   4. one read of the file from Cache Storage in a fresh worker, for its time.
// Memory of the Chrome process tree is sampled from outside Chrome (memory.mjs) through every stage.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, homedir, tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { Sampler, processTree } from "./memory.mjs";
import { DEFAULTS, startServer } from "./server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const MODELS = resolve(opt("models", DEFAULTS.models));
const INPUTS = resolve(opt("inputs", DEFAULTS.inputs));
const manifest = JSON.parse(readFileSync(join(MODELS, "manifest.json"), "utf8"));
const THREADS = Number(opt("threads", 4));
const runName = opt("run-name", `cycle-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
const OUT = join(resolve(opt("out", join(homedir(), "redactorator-data", "phase-6", "runs", "bench"))), runName);
mkdirSync(OUT, { recursive: true });

const cfg = {
  labelSet: "small", windows: 3, passes: 2, cycles: 3, waitMs: 4000, terminateWaitMs: 12000, baselineMs: 3000,
  intervalMs: 200, footprintMs: Number(opt("footprint-interval", 500)), budgetSeconds: 420, // the optional fourth configuration starts only before this
  configs: [
    { precision: "fp32", backendKey: "wasm-N", backend: "wasm", threads: THREADS },
    { precision: "fp32", backendKey: "webgpu", backend: "webgpu", threads: THREADS },
    { precision: "fp16", backendKey: "wasm-N", backend: "wasm", threads: THREADS },
    { precision: "fp32", backendKey: "wasm-1", backend: "wasm", threads: 1, optional: true },
  ],
};
// For testing the mode: --only fp16:wasm-N,... and --cycles N.
// --configs int8emb:wasm-N,int8emb:webgpu replaces the list (any manifest precision; wasm-N, wasm-1, webgpu).
const KEYS = { "wasm-N": { backend: "wasm", threads: THREADS }, "wasm-1": { backend: "wasm", threads: 1 }, webgpu: { backend: "webgpu", threads: THREADS } };
if (opt("configs")) cfg.configs = opt("configs").split(",").map((c) => { const [precision, backendKey] = c.split(":"); return { precision, backendKey, ...KEYS[backendKey] }; });
cfg.labelSet = opt("label-set", cfg.labelSet);
if (opt("only")) cfg.configs = cfg.configs.filter((c) => opt("only").split(",").includes(`${c.precision}:${c.backendKey}`));
cfg.cycles = Number(opt("cycles", cfg.cycles));
const PORT = 4321, ORIGIN = `http://127.0.0.1:${PORT}`;
const LAUNCH = { channel: "chrome", headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--js-flags=--expose-gc"] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MB = 1 << 20;
const mb = (b) => (b == null ? "-" : (b / MB).toFixed(0));
const ms = (x) => (x == null ? "-" : x >= 100 ? x.toFixed(0) : x.toFixed(1));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// The browser process of a persistent context: the one holding our profile and no --type= switch.
async function browserPid(profile) {
  const out = execFileSync("ps", ["-A", "-o", "pid=,command="], { maxBuffer: 64 << 20 }).toString().split("\n");
  const row = out.find((l) => l.includes(`--user-data-dir=${profile}`) && !l.includes("--type="));
  return row ? Number(row.trim().split(/\s+/)[0]) : null;
}

async function runConfig(c) {
  const profile = mkdtempSync(join(tmpdir(), "ner-bench-profile-"));
  const events = { console: [], pageErrors: [], blocked: [], crashed: false };
  const result = { ...c, file: manifest.files[c.precision].file, fileBytes: manifest.files[c.precision].bytes, cycles: [], steps: [] };
  let context, sampler;
  try {
    context = await chromium.launchPersistentContext(profile, LAUNCH);
    const pid = await browserPid(profile);
    result.rootPid = pid;
    result.treeAtStart = (await processTree(pid)).map((r) => r.type);
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(ORIGIN + "/")) return route.continue();
      events.blocked.push(u.slice(0, 200));
      return route.abort("blockedbyclient");
    });
    const page = context.pages()[0] ?? await context.newPage();
    page.on("console", (m) => events.console.length < 100 && events.console.push(`${m.type()}: ${m.text().slice(0, 400)}`));
    page.on("pageerror", (e) => events.pageErrors.push(String(e.message).slice(0, 400)));
    page.on("crash", () => { events.crashed = true; });
    await page.goto(`${ORIGIN}/page/cycle.html`);
    await page.waitForFunction(() => window.cycleReady === true);
    result.chrome = context.browser()?.version() ?? null;
    sampler = new Sampler(pid, { intervalMs: cfg.intervalMs, footprintMs: cfg.footprintMs });
    sampler.start();
    const phase = (p) => sampler.setPhase(p);
    const call = async (cmd, arg) => {
      const r = await page.evaluate(([cmd, arg]) => window.cycle.call(cmd, arg), [cmd, arg]);
      result.steps.push({ cmd, ok: r.ok, error: r.error });
      return r;
    };
    const name = result.file;

    phase("store");
    result.store = await page.evaluate((a) => window.cycle.store(a), { url: `${ORIGIN}/models/${name}`, name });
    log(`  store: OPFS ${result.store.opfs.ok ? `${ms(result.store.opfs.ms)} ms` : `REFUSED ${result.store.opfs.error.message}`}; ` +
      `Cache ${result.store.cache.ok ? `${ms(result.store.cache.ms)} ms` : `REFUSED ${result.store.cache.error?.message}`}; quota ${mb(result.store.before.quota)} MB`);
    if (!result.store.opfs.ok) return result;

    const init = () => call("init", { backend: c.backend, threads: c.threads });
    for (let k = 1; k <= cfg.cycles; k++) {
      const cy = { cycle: k };
      phase(`c${k}:baseline`); await sleep(cfg.baselineMs);
      phase(`c${k}:load`);
      await page.evaluate(() => window.cycle.start());
      cy.init = await init();
      cy.read = await call("read", { source: "opfs", name });
      if (cy.read.ok) cy.create = await call("create", { backend: c.backend });
      if (cy.create?.ok) { phase(`c${k}:run`); cy.run = await call("run", { inputsBase: "/inputs", labelSet: cfg.labelSet, limit: cfg.windows, passes: cfg.passes }); }
      phase(`c${k}:released`); cy.release = await call("release"); await sleep(cfg.waitMs);
      phase(`c${k}:terminated`); await page.evaluate(() => window.cycle.terminate()); await sleep(cfg.terminateWaitMs);
      result.cycles.push(cy);
      log(`  cycle ${k}: read ${ms(cy.read.result?.ms)} create ${ms(cy.create?.result?.ms)} first ${ms(cy.run?.result?.firstMs)} steady ${ms(cy.run?.result?.steadyMs)} ms` +
        (cy.read.ok && cy.create?.ok && cy.run?.ok ? "" : ` FAILED: ${cy.read.error?.message ?? cy.create?.error?.message ?? cy.run?.error?.message}`));
    }

    // Reuse: the worker is kept; a second session is created in the same WebAssembly memory.
    const re = {};
    phase("r:baseline"); await sleep(cfg.baselineMs);
    phase("r:load1");
    await page.evaluate(() => window.cycle.start());
    re.init = await init();
    re.read1 = await call("read", { source: "opfs", name });
    re.create1 = await call("create", { backend: c.backend });
    phase("r:created1"); await sleep(cfg.waitMs);
    re.release1 = await call("release");
    phase("r:released1"); await sleep(cfg.waitMs);
    phase("r:load2");
    re.read2 = await call("read", { source: "opfs", name });
    re.create2 = await call("create", { backend: c.backend });
    phase("r:created2"); await sleep(cfg.waitMs);
    if (re.create2.ok) re.run2 = await call("run", { inputsBase: "/inputs", labelSet: cfg.labelSet, limit: cfg.windows, passes: 1 });
    re.release2 = await call("release");
    phase("r:released2"); await sleep(cfg.waitMs);
    phase("r:terminated"); await page.evaluate(() => window.cycle.terminate()); await sleep(cfg.terminateWaitMs);
    result.reuse = re;

    // Cache Storage read time, in a fresh worker.
    if (result.store.cache.ok) {
      phase("cache-read");
      await page.evaluate(() => window.cycle.start());
      await init();
      result.cacheRead = await call("read", { source: "cache", name });
      await page.evaluate(() => window.cycle.terminate());
      await sleep(cfg.waitMs);
    }
    phase("end");
    return result;
  } catch (e) {
    result.driverError = String(e.message).slice(0, 1000);
    return result;
  } finally {
    if (sampler?.running) {
      result.memory = await sampler.stop();
      result.afterTerminate = afterTerminate(sampler);
    }
    result.events = events;
    await context?.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true });
  }
}

// After each terminate: the last sample of the wait, and how many seconds until the figure fell
// below halfway between the run level and the baseline (null: it did not within the wait).
function afterTerminate(sampler) {
  const out = {};
  for (const which of ["rss", "fp"]) for (const p of new Set(sampler[which].map((x) => x.phase))) {
    if (!p.endsWith(":terminated")) continue;
    const k = p.split(":")[0];
    const med = (ph) => { const v = sampler[which].filter((x) => x.phase === ph && x.total != null).map((x) => x.total).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; };
    const base = med(`${k}:baseline`), high = med(k === "r" ? "r:released2" : `${k}:released`);
    const xs = sampler[which].filter((x) => x.phase === p && x.total != null);
    if (!xs.length) continue;
    const mid = base != null && high != null ? (base + high) / 2 : null;
    const drop = mid == null ? undefined : xs.find((x) => x.total <= mid);
    (out[k] ??= {})[which === "fp" ? "footprint" : "rss"] = { last: xs[xs.length - 1].total, secondsToHalfway: drop ? (drop.t - xs[0].t) / 1000 : null };
  }
  return out;
}

// Memory figure for one stage: max for load phases, median otherwise.
function stage(memory, which, phase, how) {
  const s = memory?.[which]?.[phase];
  return s ? (how === "max" ? s.max : s.median) : null;
}

function tables(results, run) {
  const header = `_this machine only: Apple M3 Pro, ${Math.round(totalmem() / 2 ** 30)} GB, Chrome ${results.chrome ?? "?"}_`;
  const be = (r) => (r.backendKey === "webgpu" ? "WebGPU" : `WASM ${r.threads} thr`);
  const row = (c) => `| ${c.join(" | ")} |`;
  const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
  const out = [`# Load and unload cycles: ${results.runName}`, "", `Command: \`${run.command}\` on ${run.date}. ONNX Runtime Web ${run.versions.onnxruntimeWeb}, ` +
    `in a dedicated module Worker that owns the runtime and the session. Label set ${cfg.labelSet}, ${cfg.windows} windows x ${cfg.passes} passes per cycle. ` +
    `Launch: \`chromium.launchPersistentContext(<fresh temp profile>, ${JSON.stringify(LAUNCH)})\`; every origin but ${ORIGIN} is refused.`, ""];
  if (results.leftOut.length) out.push(`Left out: ${results.leftOut.join("; ")}.`, "");

  out.push("## How the bytes reach the session (read from the installed package, not measured)", "",
    "`InferenceSession.create` in onnxruntime-web 1.31.1 accepts a URL string, an `ArrayBuffer` (optionally with offset and length) or a `Uint8Array` " +
    "(onnxruntime-common `inference-session.d.ts`), and `externalData` for weights kept in separate files (`onnx-model.d.ts`). In `dist/ort.wasm.mjs`, " +
    "every path ends in one whole JavaScript copy: a URL is fetched by `loadFile` into one `ArrayBuffer` (streamed into a pre-sized buffer above 1 GiB, " +
    "still whole), a `Blob` goes through `arrayBuffer()`, and external data files are loaded the same way and mounted. `createSession` then copies the " +
    "bytes into the WebAssembly memory with `_malloc` + `HEAPU8.set`, unless the `Uint8Array` already lies in that memory, which the public API gives no way " +
    "to arrange. So no cheap variant avoids two copies during load, and none was measured: this mode reads the file into one `Uint8Array` (OPFS sync access " +
    "handle), passes it to `create`, and drops it straight after.", "");
  out.push("## Storing the file once", "", header, "",
    "One fetch from the local server per store, streamed to disk (OPFS: `createWritable` + `pipeTo`; Cache Storage: `cache.put`, then `cache.match`). Quota from `navigator.storage.estimate()` in this fresh profile.", "",
    table(["file", "MB", "OPFS write ms", "Cache write ms", "Cache read ms (fresh worker)", "quota MB", "usage after MB", "refusals"],
      results.configs.map((r) => [r.file, mb(r.fileBytes), r.store?.opfs?.ok ? ms(r.store.opfs.ms) : "**refused**", r.store?.cache?.ok ? ms(r.store.cache.ms) : "**refused**",
        r.cacheRead?.ok ? ms(r.cacheRead.result.ms) : "-", mb(r.store?.before?.quota), mb(r.store?.after?.usage),
        [r.store?.opfs?.error?.message, r.store?.cache?.error?.message, r.driverError].filter(Boolean).map((m) => `\`${m}\``).join("; ") || "none"])), "");

  out.push("## Times per cycle", "", header, "",
    "Each cycle: a fresh worker reads the file from OPFS (sync access handle) into one Uint8Array, creates the session from it, then runs the windows. " +
    "First: the session's first run; steady: median of the other runs.", "",
    table(["file", "backend", "cycle", "read ms", "create ms", "first run ms", "steady run ms", "result"],
      results.configs.flatMap((r) => [...r.cycles.map((c) => [r.file, be(r), c.cycle, ms(c.read.result?.ms), ms(c.create?.result?.ms), ms(c.run?.result?.firstMs), ms(c.run?.result?.steadyMs),
        [c.init, c.read, c.create, c.run, c.release].every((x) => x?.ok) ? "ok" : `**failed**: \`${[c.init, c.read, c.create, c.run, c.release].find((x) => x && !x.ok)?.error?.message ?? "not reached"}\``]),
        ...(r.reuse ? [[r.file, be(r), "reuse: 2nd session, same worker", ms(r.reuse.read2?.result?.ms), ms(r.reuse.create2?.result?.ms), ms(r.reuse.run2?.result?.firstMs), ms(r.reuse.run2?.result?.steadyMs),
          r.reuse.create2?.ok && r.reuse.run2?.ok ? "ok" : `**failed**: \`${r.reuse.create2?.error?.message ?? r.reuse.run2?.error?.message ?? "not reached"}\``]] : [])])), "");

  for (const [which, name] of [["footprint", "macOS footprint (de-duplicated, dirty + compressed)"], ["rss", "summed RSS"]]) {
    out.push(`## Memory per stage: ${name}, MB`, "", header, "",
      `Chrome's whole process tree from outside Chrome (\`ps\` every ${cfg.intervalMs} ms, \`footprint\` every ${cfg.footprintMs} ms). Baseline: median of ${cfg.baselineMs / 1000} s before the worker starts. ` +
      `Load peak: max while reading and creating. Run: median while running. After release: median of the ${cfg.waitMs / 1000} s wait. After terminate: the last sample of a ${cfg.terminateWaitMs / 1000} s wait, and when the figure first fell halfway from the after-release level to the baseline.`, "",
      table(["file", "backend", "cycle", "baseline", "load peak", "run", "after release", `after terminate (last sample, ${cfg.terminateWaitMs / 1000} s on)`, "s until halfway down"],
        results.configs.flatMap((r) => r.cycles.map((c) => {
          const t = r.afterTerminate?.[`c${c.cycle}`]?.[which];
          return [r.file, be(r), c.cycle, ...[["baseline"], ["load", "max"], ["run"], ["released"]].map(([p, how]) => mb(stage(r.memory, which, `c${c.cycle}:${p}`, how))),
            mb(t?.last), t ? (t.secondsToHalfway == null ? "not within the wait" : t.secondsToHalfway.toFixed(1)) : "-"];
        }))), "",
      table(["file", "backend", "reuse: baseline", "after 1st create", "after release", "2nd load peak", "after 2nd create", "after 2nd release", "after terminate (last sample)"],
        results.configs.filter((r) => r.reuse).map((r) => [r.file, be(r), ...[["baseline"], ["created1"], ["released1"], ["load2", "max"], ["created2"], ["released2"]]
          .map(([p, how]) => mb(stage(r.memory, which, `r:${p}`, how))), mb(r.afterTerminate?.r?.[which]?.last)])), "");
  }
  out.push("## Failures", "", header, "");
  const fails = results.configs.filter((r) => r.driverError || r.events?.crashed || r.steps.some((s) => !s.ok) || r.events?.pageErrors?.length);
  if (!fails.length) out.push("None.");
  for (const r of fails) out.push(`- ${r.file} ${be(r)}: ${r.driverError ? `driver: \`${r.driverError}\`. ` : ""}${r.events.crashed ? "tab crashed. " : ""}` +
    r.steps.filter((s) => !s.ok).map((s) => `${s.cmd}: \`${s.error?.message}\``).join("; ") + (r.events.pageErrors.length ? ` page errors: \`${r.events.pageErrors.slice(0, 2).join(" | ")}\`` : ""));
  out.push("", `Requests to other origins refused: ${results.configs.reduce((a, r) => a + (r.events?.blocked?.length ?? 0), 0)}.`, "", "## What the numbers show", "", "_Written by hand after the run; see the report._", "");
  return out.join("\n");
}

const t0 = Date.now();
const { server } = await startServer({ port: PORT, models: MODELS, inputs: INPUTS });
const results = { runName, mode: "cycle", config: cfg, configs: [], leftOut: opt("configs") ? ["every configuration not named in --configs", "the output check (outputs are not compared in this mode)"]
  : ["int8 (wrong outputs everywhere in the full bench)", "fp16 on WebGPU (wrong outputs there)", "label set trained42", "the output check (outputs are not compared in this mode)"] };
const save = () => writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
log(`cycle run ${runName} -> ${OUT}`);
try {
  for (const c of cfg.configs) {
    if (c.optional && (Date.now() - t0) / 1000 > cfg.budgetSeconds) { results.leftOut.push(`${c.precision} ${c.backendKey}: the time budget of ${cfg.budgetSeconds} s was spent`); continue; }
    log(`${c.precision} ${c.backendKey}`);
    const r = await runConfig(c);
    results.chrome ??= r.chrome;
    results.configs.push(r);
    save();
  }
} finally { server.close(); }

const pkg = JSON.parse(readFileSync(join(HERE, "node_modules", "onnxruntime-web", "package.json"), "utf8"));
const run = {
  command: `node ${process.argv.slice(1).join(" ")}`, cwd: process.cwd(), date: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000),
  versions: { onnxruntimeWeb: pkg.version, chrome: results.chrome, node: process.version,
    playwright: JSON.parse(readFileSync(join(HERE, "..", "..", "..", "node_modules", "@playwright", "test", "package.json"), "utf8")).version },
  launch: { how: "chromium.launchPersistentContext(fresh temporary profile, deleted afterwards)", options: LAUNCH }, contextRule: `every request not starting ${ORIGIN}/ is aborted`,
  machine: { cpu: execFileSync("sysctl", ["-n", "machdep.cpu.brand_string"]).toString().trim(), logicalCpus: cpus().length, memoryBytes: totalmem() },
  models: Object.fromEntries(Object.entries(manifest.files).map(([k, v]) => [k, { file: v.file, bytes: v.bytes, sha256: v.sha256 }])), config: cfg,
};
save();
writeFileSync(join(OUT, "run.json"), JSON.stringify(run, null, 1));
writeFileSync(join(OUT, "tables.md"), tables(results, run));
log(`wrote ${OUT}/results.json, tables.md, run.json in ${run.seconds} s`);
