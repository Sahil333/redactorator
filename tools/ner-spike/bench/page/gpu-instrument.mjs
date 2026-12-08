// WebGPU memory RCA: counts GPU buffers from inside the page. Imported before ONNX Runtime loads.
// Wraps GPUDevice.createBuffer, GPUBuffer.destroy, GPUQueue.writeBuffer and GPUBuffer.mapAsync, and
// WebAssembly.Memory (to read the runtime's memory size). A FinalizationRegistry counts buffers that
// were garbage-collected without destroy() (their GPU memory is freed only when that happens).
// window.gpuStats() returns the counters; window.gpuMark(label) stamps the timeline.

const t0 = performance.now();
const live = new Map(); // buffer id -> { size, usage }; ids only, so the wrap never keeps a buffer from being collected
const s = {
  created: 0, createdBytes: 0, destroyed: 0, destroyedBytes: 0, liveBytes: 0, peakBytes: 0, peakCount: 0,
  collectedUndestroyed: 0, collectedUndestroyedBytes: 0, mappedAtCreation: 0, mappedAtCreationBytes: 0,
  writeBuffer: 0, writeBufferBytes: 0, mapRead: 0, mapReadBytes: 0, usage: {}, sizes: {},
  timeline: [], marks: [], peakSinceMark: 0,
};
const ids = new WeakMap();
let nextId = 1;
// A buffer collected without destroy(): its GPU memory went back only through garbage collection.
const gone = new FinalizationRegistry((id) => {
  const e = live.get(id);
  if (e) { live.delete(id); s.collectedUndestroyed++; s.collectedUndestroyedBytes += e.size; s.liveBytes -= e.size; stamp(); }
});
let lastStamp = 0;
const stamp = (force) => {
  const t = performance.now() - t0;
  if (force || t - lastStamp >= 50) { s.timeline.push([Math.round(t), live.size, s.liveBytes]); lastStamp = t; }
};
const USAGE = { 1: "MAP_READ", 2: "MAP_WRITE", 4: "COPY_SRC", 8: "COPY_DST", 16: "INDEX", 32: "VERTEX", 64: "UNIFORM", 128: "STORAGE", 256: "INDIRECT", 512: "QUERY_RESOLVE" };
const usageName = (u) => Object.entries(USAGE).filter(([b]) => u & b).map(([, n]) => n).join("|");
const bucketOf = (n) => (n <= 1 << 20 ? "<=1MiB" : n <= 16 << 20 ? "1-16MiB" : n <= 64 << 20 ? "16-64MiB" : n <= 160 << 20 ? "64-160MiB" : n <= 400 << 20 ? "160-400MiB" : ">400MiB");

if (typeof GPUDevice !== "undefined") {
  const create = GPUDevice.prototype.createBuffer;
  GPUDevice.prototype.createBuffer = function (desc) {
    const b = create.call(this, desc);
    const id = nextId++;
    ids.set(b, id);
    live.set(id, { size: desc.size, usage: desc.usage });
    gone.register(b, id);
    s.created++; s.createdBytes += desc.size; s.liveBytes += desc.size;
    if (desc.mappedAtCreation) { s.mappedAtCreation++; s.mappedAtCreationBytes += desc.size; }
    const u = usageName(desc.usage);
    s.usage[u] = (s.usage[u] ?? 0) + 1;
    const k = bucketOf(desc.size);
    (s.sizes[k] ??= { created: 0, bytes: 0 }); s.sizes[k].created++; s.sizes[k].bytes += desc.size;
    if (s.liveBytes > s.peakBytes) { s.peakBytes = s.liveBytes; s.peakCount = live.size; }
    if (s.liveBytes > s.peakSinceMark) s.peakSinceMark = s.liveBytes;
    stamp();
    return b;
  };
  const destroy = GPUBuffer.prototype.destroy;
  GPUBuffer.prototype.destroy = function () {
    const id = ids.get(this), e = live.get(id);
    if (e) {
      live.delete(id);
      s.destroyed++; s.destroyedBytes += e.size; s.liveBytes -= e.size;
      stamp();
    }
    return destroy.call(this);
  };
  const write = GPUQueue.prototype.writeBuffer;
  GPUQueue.prototype.writeBuffer = function (buffer, offset, data, dataOffset, size) {
    s.writeBuffer++;
    s.writeBufferBytes += size ?? (data.byteLength ?? 0) - (dataOffset ?? 0);
    return write.apply(this, arguments);
  };
  const map = GPUBuffer.prototype.mapAsync;
  GPUBuffer.prototype.mapAsync = function (mode, offset, size) {
    if (mode & 1) { s.mapRead++; s.mapReadBytes += size ?? this.size; }
    return map.apply(this, arguments);
  };
}

// The runtime's WebAssembly memory (emscripten makes one shared Memory with threads).
const memories = [];
const Mem = WebAssembly.Memory;
WebAssembly.Memory = function (desc) { const m = new Mem(desc); memories.push(m); return m; };
WebAssembly.Memory.prototype = Mem.prototype;

window.gpuMark = (label) => { stamp(true); s.marks.push({ label, t: Math.round(performance.now() - t0), liveCount: live.size, liveBytes: s.liveBytes, peakSinceLastMark: s.peakSinceMark }); s.peakSinceMark = s.liveBytes; return true; };
window.gpuStats = ({ timeline = false } = {}) => {
  const byUsageLive = {};
  for (const e of live.values()) { const u = usageName(e.usage); byUsageLive[u] = (byUsageLive[u] ?? 0) + e.size; }
  const bySizeLive = {};
  for (const e of live.values()) { const k = bucketOf(e.size); bySizeLive[k] = (bySizeLive[k] ?? 0) + e.size; }
  return { ...s, timeline: timeline ? s.timeline : s.timeline.length, liveCount: live.size, byUsageLive, bySizeLive,
    wasmMemoryBytes: memories.map((m) => m.buffer.byteLength), jsHeap: performance.memory?.usedJSHeapSize };
};
