// Local server for the bench page. Binds 127.0.0.1 only, serves four read-only roots and nothing
// else, makes no outbound request. Sends COOP/COEP so WebAssembly threads (SharedArrayBuffer) work.
//
//   /page/...     tools/ner-spike/bench/page/
//   /ort/...      tools/ner-spike/bench/node_modules/onnxruntime-web/dist/
//   /models/...   the ONNX folder (default ~/redactorator-data/phase-6/models/onnx)
//   /inputs/...   the prepared bench inputs (default ~/redactorator-data/phase-6/runs/bench-inputs)
//
// Use: node server.mjs [--port 4321] [--models DIR] [--inputs DIR], or import { startServer }.

import { createReadStream, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(homedir(), "redactorator-data", "phase-6");
export const DEFAULTS = {
  port: 4321,
  models: join(DATA, "models", "onnx"),
  inputs: join(DATA, "runs", "bench-inputs"),
};
const TYPES = {
  ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript",
  ".json": "application/json", ".wasm": "application/wasm", ".onnx": "application/octet-stream",
  ".bin": "application/octet-stream", ".map": "application/json",
};

export function startServer({ port = DEFAULTS.port, models = DEFAULTS.models, inputs = DEFAULTS.inputs, ortPatched = null } = {}) {
  const roots = {
    ...(ortPatched ? { ortpatched: resolve(ortPatched) } : {}), // RCA only: a patched runtime copy kept in scratch, never shipped
    page: join(HERE, "page"),
    ort: realpathSync(join(HERE, "node_modules", "onnxruntime-web", "dist")),
    models: resolve(models),
    inputs: resolve(inputs),
  };
  const server = createServer((req, res) => {
    const headers = {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "no-store",
    };
    const fail = (code) => { res.writeHead(code, headers); res.end(); };
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    const path = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (path === "/") { res.writeHead(302, { ...headers, Location: "/page/index.html" }); return res.end(); }
    const [, top, ...rest] = path.split("/");
    const root = roots[top];
    if (!root || rest.length === 0) return fail(404);
    const file = resolve(root, rest.join("/"));
    if (!file.startsWith(root + sep)) return fail(403);
    let stat;
    try { stat = statSync(file); } catch { return fail(404); }
    if (!stat.isFile()) return fail(404);
    headers["Content-Type"] = TYPES[extname(file)] ?? "application/octet-stream";
    headers["Accept-Ranges"] = "bytes";
    let start = 0, end = stat.size - 1, code = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range) {
      start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
      end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      if (start > end || start < 0) { res.writeHead(416, { ...headers, "Content-Range": `bytes */${stat.size}` }); return res.end(); }
      code = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers["Content-Length"] = end - start + 1;
    res.writeHead(code, headers);
    if (req.method === "HEAD") return res.end();
    createReadStream(file, { start, end }).pipe(res); // streamed: large files are never held whole
  });
  return new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(port, "127.0.0.1", () => ok({ server, roots, url: `http://127.0.0.1:${port}` }));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const { url, roots } = await startServer({
    port: Number(arg("port") ?? DEFAULTS.port), models: arg("models") ?? DEFAULTS.models, inputs: arg("inputs") ?? DEFAULTS.inputs,
  });
  console.log(url, roots);
}
