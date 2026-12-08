// Cycle mode, page side: stores the model in the browser's own storage, then starts, drives and
// terminates the model worker (model-worker.mjs), which owns ONNX Runtime Web.

const now = () => performance.now();
const errorText = (e) => ({ message: String(e?.message ?? e), name: e?.name });

async function storage() {
  const e = await navigator.storage.estimate();
  return { quota: e.quota, usage: e.usage, persisted: await navigator.storage.persisted() };
}

// Fetch the model once per store and stream it to disk: OPFS through a writable stream, and Cache
// Storage through cache.put. Neither holds the whole file in JavaScript memory.
async function store({ url, name }) {
  const out = { before: await storage() };
  try {
    const t0 = now();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const file = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
    await res.body.pipeTo(await file.createWritable());
    out.opfs = { ok: true, ms: now() - t0, bytes: (await file.getFile()).size };
  } catch (e) { out.opfs = { ok: false, error: errorText(e) }; }
  try {
    const t0 = now();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const cache = await caches.open("model");
    await cache.put(`/stored/${name}`, res);
    const back = await cache.match(`/stored/${name}`);
    out.cache = { ok: !!back, ms: now() - t0, bytes: Number(back?.headers.get("Content-Length")) || null };
  } catch (e) { out.cache = { ok: false, error: errorText(e) }; }
  out.after = await storage();
  return out;
}

let worker = null, nextId = 1;
const pending = new Map();
function start() {
  worker = new Worker("./model-worker.mjs", { type: "module" });
  worker.onmessage = ({ data }) => { pending.get(data.id)?.(data); pending.delete(data.id); };
  worker.onerror = (e) => { for (const done of pending.values()) done({ ok: false, error: { message: `worker error: ${e.message}` } }); pending.clear(); };
  return true;
}
function call(cmd, arg) {
  if (!worker) return Promise.resolve({ ok: false, error: { message: "no worker" } });
  const id = nextId++;
  return new Promise((ok) => { pending.set(id, ok); worker.postMessage({ id, cmd, arg }); });
}
function terminate() { worker?.terminate(); worker = null; return true; }

window.cycle = { storage, store, start, call, terminate };
window.cycleReady = true;
