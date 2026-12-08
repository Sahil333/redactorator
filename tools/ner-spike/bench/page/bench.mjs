// The bench page: loads one ONNX file into ONNX Runtime Web and runs prepared windows on it.
// No pre- or post-processing: input tensors come as raw .bin files the Python side wrote, and the
// raw outputs go back to the driver (base64 of the float32 bytes, so -inf survives).
// run.mjs calls these functions through page.evaluate; each returns plain JSON.

const BUNDLES = { wasm: "/ort/ort.wasm.min.mjs", webgpu: "/ort/ort.webgpu.min.mjs" };
let ort = null, session = null, config = null;
const now = () => performance.now();
const errorText = (e) => ({ message: String(e?.message ?? e), name: e?.name, stack: String(e?.stack ?? "").split("\n").slice(0, 8).join("\n") });
const log = (s) => { document.getElementById("log").textContent += s + "\n"; };

async function adapterInfo() {
  if (!("gpu" in navigator)) return { available: false, why: "navigator.gpu is missing" };
  try {
    const a = await navigator.gpu.requestAdapter();
    if (!a) return { available: false, why: "requestAdapter() returned null" };
    const i = a.info ?? {};
    return { available: true, vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description,
      isFallbackAdapter: i.isFallbackAdapter, features: [...a.features].sort(), shaderF16: a.features.has("shader-f16") };
  } catch (e) { return { available: false, why: errorText(e).message }; }
}

async function environment() {
  return {
    userAgent: navigator.userAgent, crossOriginIsolated, hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory, sharedArrayBuffer: typeof SharedArrayBuffer === "function",
    webgpu: await adapterInfo(),
  };
}

// precision file URL, backend "wasm" | "webgpu", threads for env.wasm.numThreads.
async function load({ modelUrl, backend, threads, sessionOptions = {}, logLevel = "warning", bundle = null }) {
  const out = { modelUrl, backend, threads };
  try {
    ort = await import(bundle ?? BUNDLES[backend]); // bundle: RCA only, a patched copy under /ortpatched/
    ort.env.wasm.wasmPaths = bundle ? bundle.slice(0, bundle.lastIndexOf("/") + 1) : "/ort/";
    ort.env.wasm.numThreads = threads;
    ort.env.logLevel = logLevel; // "verbose" prints the node placement (WebGPU memory RCA)
    out.ortVersion = ort.env.versions;
    out.bundle = bundle ?? BUNDLES[backend];
  } catch (e) { return { ...out, ok: false, stage: "import", error: errorText(e) }; }
  let bytes;
  try {
    const t0 = now();
    const res = await fetch(modelUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${modelUrl}`);
    bytes = new Uint8Array(await res.arrayBuffer());
    out.fetchMs = now() - t0;
    out.bytes = bytes.byteLength;
  } catch (e) { return { ...out, ok: false, stage: "fetch", error: errorText(e) }; }
  try {
    const options = { executionProviders: [backend], graphOptimizationLevel: "all", ...sessionOptions }; // run.mjs --session-options
    out.sessionOptions = options;
    const t0 = now();
    session = await ort.InferenceSession.create(bytes, options);
    out.createMs = now() - t0;
    out.effectiveThreads = ort.env.wasm.numThreads; // the runtime drops to 1 when threads are unavailable
    out.inputNames = session.inputNames;
    out.outputNames = session.outputNames;
  } catch (e) { return { ...out, ok: false, stage: "create", error: errorText(e) }; }
  bytes = null; // the runtime holds its own copy
  // Chrome is launched with --js-flags=--expose-gc, so the fetched copy is collected now and does not
  // sit in the steady-state memory. The app could not do this; the load peak still includes both copies.
  out.gcAfterCreate = typeof globalThis.gc === "function";
  globalThis.gc?.();
  if (backend === "webgpu") {
    try {
      const d = await ort.env.webgpu.device;
      const i = d?.adapterInfo ?? {};
      out.webgpuDevice = { vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description,
        features: d ? [...d.features].sort() : null };
    } catch (e) { out.webgpuDevice = { error: errorText(e) }; }
  }
  config = out;
  log(`loaded ${modelUrl} on ${backend} (${threads} threads)`);
  return { ...out, ok: true };
}

const TYPED = { int64: BigInt64Array, float32: Float32Array, int32: Int32Array };
// One tensor from inputs.bin, by the offset and length index.json gives (export/README.md, "Bench inputs").
function tensor(blob, spec) {
  return new ort.Tensor(spec.dtype, new TYPED[spec.dtype](blob.slice(spec.offset, spec.offset + spec.bytes)), spec.shape);
}

function toB64(t) {
  const u8 = new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];

// Every window: one first run (reported apart), then `repeats` timed runs.
async function run({ inputsBase, labelSet, limit, repeats, returnOutputs = true }) {
  if (!session) return { ok: false, error: { message: "no session" } };
  const base = `${inputsBase}/${labelSet}/`;
  let index, blob;
  try {
    index = await (await fetch(base + "index.json")).json();
    const res = await fetch(base + "inputs.bin");
    if (!res.ok) throw new Error(`HTTP ${res.status} for inputs.bin`);
    blob = await res.arrayBuffer();
  } catch (e) { return { ok: false, stage: "inputs", error: errorText(e) }; }
  const windows = limit ? index.windows.slice(0, limit) : index.windows;
  const results = [];
  for (const w of windows) {
    const r = { id: w.id, tokens: w.tokens, words: w.words };
    try {
      const feeds = {};
      for (const name of session.inputNames) feeds[name] = tensor(blob, w.inputs[name]);
      let t0 = now();
      let outs = await session.run(feeds);
      r.firstMs = now() - t0;
      const times = [];
      for (let i = 0; i < repeats; i++) {
        for (const o of Object.values(outs)) o.dispose?.();
        t0 = now();
        outs = await session.run(feeds);
        times.push(now() - t0);
      }
      const s = [...times].sort((a, b) => a - b);
      Object.assign(r, { times, medianMs: percentile(s, 0.5), p90Ms: percentile(s, 0.9), minMs: s[0], maxMs: s[s.length - 1] });
      if (returnOutputs) {
        r.outputs = {};
        for (const [name, t] of Object.entries(outs)) r.outputs[name] = { dtype: t.type, shape: t.dims, b64: toB64(t) };
      }
      for (const o of Object.values(outs)) o.dispose?.();
    } catch (e) { r.error = errorText(e); }
    results.push(r);
  }
  return { ok: results.every((r) => !r.error), labelSet, windows: results, sessionFirstRunMs: results[0]?.firstMs };
}

// A stand-in for a second heavy consumer in the tab (the app's PDF worker holding a big document):
// a Web Worker that allocates `mb` megabytes and writes to every 4 KB page so it is resident.
let hogWorker = null;
function hog(mb) {
  return new Promise((ok) => {
    const t0 = now();
    hogWorker = new Worker("./hog-worker.js");
    hogWorker.onmessage = (m) => ok({ ...m.data, ms: now() - t0 });
    hogWorker.onerror = (e) => ok({ ok: false, error: { message: e.message } });
    hogWorker.postMessage({ mb });
  });
}
function stopHog() { hogWorker?.terminate(); hogWorker = null; return true; }

// A fixed busy loop on the main thread and on a fresh Worker: shows whether a CPU throttle reaches each.
function busy(n) { let x = 0; for (let i = 0; i < n; i++) x = (x + Math.sqrt(i) * 1.0000001) % 1e9; return x; }
// The first call also starts a worker that is kept, so later calls time one worker started before
// any throttle (like WebAssembly's thread pool) and one started fresh.
let keptWorker = null;
const timeOn = (w, n) => new Promise((ok) => { w.onmessage = (m) => ok(m.data.ms); w.postMessage({ n }); });
async function probe(n = 2e8) {
  let t0 = now(); busy(n); const mainMs = now() - t0;
  const fresh = new Worker("./probe-worker.js");
  const workerMs = await timeOn(fresh, n);
  fresh.terminate();
  keptWorker ??= new Worker("./probe-worker.js");
  const keptWorkerMs = await timeOn(keptWorker, n);
  return { iterations: n, mainMs, workerMs, keptWorkerMs };
}

// What the page itself can see. For comparison only; the driver reads memory from outside Chrome.
async function pageMemory(timeoutMs = 20000) {
  const out = {};
  if (performance.memory) out.jsHeap = { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize };
  if (performance.measureUserAgentSpecificMemory) {
    try {
      const pending = performance.measureUserAgentSpecificMemory();
      globalThis.gc?.(); // the measurement resolves at a garbage collection; without one it can take 20 s or more
      const m = await Promise.race([pending,
        new Promise((_, bad) => setTimeout(() => bad(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs))]);
      out.uaSpecificBytes = m.bytes;
      out.uaSpecificBreakdown = m.breakdown.filter((b) => b.bytes > 1 << 20).map((b) => ({ bytes: b.bytes, types: b.types }));
    } catch (e) { out.uaSpecificError = errorText(e).message; }
  } else out.uaSpecificError = "measureUserAgentSpecificMemory is not available";
  return out;
}

async function release() { await session?.release(); session = null; return true; }

// WebGPU memory RCA: run a given sequence of windows once each, stamping the GPU buffer timeline
// (page/gpu-instrument.mjs, when loaded) before and after each run.
const blobs = new Map();
async function runSeq({ items }) {
  const out = [];
  for (const { inputsBase, labelSet, id } of items) {
    const base = `${inputsBase}/${labelSet}/`;
    if (!blobs.has(base)) blobs.set(base, { index: await (await fetch(base + "index.json")).json(), blob: await (await fetch(base + "inputs.bin")).arrayBuffer() });
    const { index, blob } = blobs.get(base);
    const w = id === "longest" ? index.windows.reduce((a, x) => (x.tokens > a.tokens ? x : a)) : index.windows.find((x) => x.id === id);
    const feeds = {};
    for (const name of session.inputNames) feeds[name] = tensor(blob, w.inputs[name]);
    window.gpuMark?.(`before ${w.tokens}`);
    const t0 = now();
    try {
      const outs = await session.run(feeds);
      const ms = now() - t0;
      for (const o of Object.values(outs)) o.dispose?.();
      window.gpuMark?.(`after ${w.tokens}`);
      out.push({ tokens: w.tokens, ms, stats: window.gpuStats?.() });
    } catch (e) { out.push({ tokens: w.tokens, error: errorText(e), stats: window.gpuStats?.() }); break; }
  }
  return out;
}

window.bench = { environment, load, run, runSeq, hog, stopHog, probe, pageMemory, release, config: () => config };
window.benchReady = true;
