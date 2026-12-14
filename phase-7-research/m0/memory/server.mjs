// M0, part 1: the bench's server. The spike's server (tools/ocr-spike/browser/server.mjs at b80d1ba)
// with the same page policy and isolation headers, on another port, and two more roots:
//
//   /page/...     this folder's page/ (the M0 bench page)
//   /worker.mjs   the spike's OCR worker (tools/ocr-spike/browser/page/ocr-worker.mjs, unchanged),
//                 followed by page/mupdf-appendix.mjs, served as one module: MuPDF in the same worker
//   /ort/...      the repository's onnxruntime-web 1.31.1 dist/
//   /mupdf/...    the repository's MuPDF build (vendor/mupdf/package/dist), read only
//   /models/...   <data>/downloads/
//   /sets/...     <data>/sets/
//   /m0/...       <data>/m0/ (pictures.py and pdfs.mjs)
//
// 127.0.0.1 only, GET and HEAD only, no request leaves the machine.

import { createReadStream, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const DATA = process.env.REDACTORATOR_OCR_DATA ?? join(homedir(), "redactorator-data", "phase-7");

const contentSecurityPolicy = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "connect-src 'self'", "img-src 'self'",
  "font-src 'self'", "style-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join("; ");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json",
  ".wasm": "application/wasm", ".onnx": "application/octet-stream", ".jpg": "image/jpeg", ".png": "image/png", ".pdf": "application/pdf",
};

export function startServer({ port, spike }) {
  const roots = {
    page: join(HERE, "page"),
    ort: realpathSync(join(REPO, "node_modules", "onnxruntime-web", "dist")),
    mupdf: realpathSync(join(REPO, "vendor", "mupdf", "package", "dist")),
    models: join(DATA, "downloads"),
    sets: join(DATA, "sets"),
    m0: join(DATA, "m0"),
  };
  const worker = () => `${readFileSync(join(spike, "tools/ocr-spike/browser/page/ocr-worker.mjs"), "utf8")}\n${readFileSync(join(HERE, "page/mupdf-appendix.mjs"), "utf8")}`;
  const server = createServer((req, res) => {
    const headers = {
      "Content-Security-Policy": contentSecurityPolicy, "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "no-store",
    };
    const fail = (code) => { res.writeHead(code, headers); res.end(); };
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    const path = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (path === "/worker.mjs") {
      const body = worker();
      res.writeHead(200, { ...headers, "Content-Type": "text/javascript", "Content-Length": Buffer.byteLength(body) });
      return res.end(req.method === "HEAD" ? undefined : body);
    }
    const [, top, ...rest] = path.split("/");
    const root = roots[top];
    if (!root || rest.length === 0) return fail(404);
    let file = resolve(root, rest.join("/"));
    if (!file.startsWith(root + sep)) return fail(403);
    let stat;
    try { file = realpathSync(file); stat = statSync(file); } catch { return fail(404); }
    if (!stat.isFile()) return fail(404);
    res.writeHead(200, { ...headers, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Content-Length": stat.size });
    if (req.method === "HEAD") return res.end();
    createReadStream(file).pipe(res);
  });
  return new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(port, "127.0.0.1", () => ok({ server, url: `http://127.0.0.1:${port}` }));
  });
}
