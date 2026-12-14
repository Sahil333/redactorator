// The M0 bench page: starts the OCR worker (the spike's, with MuPDF appended) as a module worker and
// hands the driver a small API on window.m0. Everything it loads comes from its own origin.

let worker = null;
let next = 0;
const waiting = new Map();

function ask(message) {
  if (!worker) {
    worker = new Worker("/worker.mjs", { type: "module" });
    worker.onmessage = ({ data }) => {
      const done = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.ok) done.ok(data); else done.bad(new Error(data.error));
    };
    worker.onerror = (e) => { for (const w of waiting.values()) w.bad(new Error(e.message)); waiting.clear(); };
  }
  const id = next++;
  return new Promise((ok, bad) => { waiting.set(id, { ok, bad }); worker.postMessage({ ...message, id }); });
}

// Only the sizes go back to the driver: the reading itself stays in the page.
const summary = (r) => ({ words: r.reading.words.length, decodeMs: r.decodeMs, detMs: r.detMs, recMs: r.recMs, totalMs: r.totalMs, width: r.width, height: r.height });

window.m0 = {
  environment: () => ({ userAgent: navigator.userAgent, crossOriginIsolated, hardwareConcurrency: navigator.hardwareConcurrency }),
  mupdfLoad: () => ask({ type: "mupdfLoad" }),
  load: () => ask({ type: "load", engine: "c2", backend: "wasm" }),
  read: async (url) => summary(await ask({ type: "read", url })),
  pdfOpen: (url) => ask({ type: "pdfOpen", url }),
  pdfRead: async (page, emptyStore = false) => summary(await ask({ type: "pdfRead", page, emptyStore })),
  pdfClose: () => ask({ type: "pdfClose" }),
  end: async () => { if (worker) { await ask({ type: "release" }); worker.terminate(); worker = null; } },
};

document.getElementById("state").textContent = "ready";
