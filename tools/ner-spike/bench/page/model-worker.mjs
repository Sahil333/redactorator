// A dedicated worker that owns ONNX Runtime Web and the session (cycle mode). A WebAssembly memory
// cannot shrink; terminating this worker is the only way to hand it back. The page only starts it,
// sends commands and terminates it. Commands: init, read, create, run, release.

const BUNDLES = { wasm: "/ort/ort.wasm.min.mjs", webgpu: "/ort/ort.webgpu.min.mjs" };
let ort = null, session = null, bytes = null, inputs = null;
const now = () => performance.now();
const errorText = (e) => ({ message: String(e?.message ?? e), name: e?.name });
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

const handlers = {
  async init({ backend, threads }) {
    ort = await import(BUNDLES[backend]);
    ort.env.wasm.wasmPaths = "/ort/";
    ort.env.wasm.numThreads = threads;
    ort.env.logLevel = "error";
    return { bundle: BUNDLES[backend], version: ort.env.versions?.web, crossOriginIsolated: self.crossOriginIsolated };
  },
  // The stored file into one Uint8Array: OPFS through a sync access handle, or Cache Storage.
  async read({ source, name }) {
    const t0 = now();
    if (source === "opfs") {
      const file = await (await navigator.storage.getDirectory()).getFileHandle(name);
      const handle = await file.createSyncAccessHandle();
      try {
        bytes = new Uint8Array(handle.getSize());
        const n = handle.read(bytes, { at: 0 });
        if (n !== bytes.byteLength) throw new Error(`read ${n} of ${bytes.byteLength} bytes`);
      } finally { handle.close(); }
    } else {
      const res = await (await caches.open("model")).match(`/stored/${name}`);
      if (!res) throw new Error(`no cache entry for /stored/${name}`);
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    return { source, ms: now() - t0, bytes: bytes.byteLength };
  },
  // The runtime copies the bytes into its WebAssembly memory; our copy is dropped and collected
  // straight after (the worker runs with --expose-gc).
  async create({ backend }) {
    const t0 = now();
    session = await ort.InferenceSession.create(bytes, { executionProviders: [backend], graphOptimizationLevel: "all" });
    const ms = now() - t0;
    bytes = null;
    globalThis.gc?.();
    return { ms, effectiveThreads: ort.env.wasm.numThreads };
  },
  // Each window `passes` times. The session's very first run is reported apart; steady is the median of the rest.
  async run({ inputsBase, labelSet, limit, passes }) {
    if (!inputs) {
      const base = `${inputsBase}/${labelSet}/`;
      const index = await (await fetch(base + "index.json")).json();
      inputs = { windows: index.windows.slice(0, limit), blob: await (await fetch(base + "inputs.bin")).arrayBuffer() };
    }
    const TYPED = { int64: BigInt64Array, float32: Float32Array };
    const times = [];
    for (let p = 0; p < passes; p++) for (const w of inputs.windows) {
      const feeds = {};
      for (const name of session.inputNames) {
        const s = w.inputs[name];
        feeds[name] = new ort.Tensor(s.dtype, new TYPED[s.dtype](inputs.blob.slice(s.offset, s.offset + s.bytes)), s.shape);
      }
      const t0 = now();
      const out = await session.run(feeds);
      times.push({ id: w.id, tokens: w.tokens, ms: now() - t0 });
      for (const o of Object.values(out)) o.dispose?.();
    }
    return { times, firstMs: times[0].ms, steadyMs: median(times.slice(1).map((t) => t.ms)) };
  },
  async release() {
    await session?.release();
    session = null; bytes = null;
    globalThis.gc?.();
    return true;
  },
};

onmessage = async ({ data: { id, cmd, arg } }) => {
  try { postMessage({ id, ok: true, result: await handlers[cmd](arg ?? {}) }); }
  catch (e) { postMessage({ id, ok: false, error: errorText(e) }); }
};
