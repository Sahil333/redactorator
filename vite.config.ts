import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createInstrumenter } from "istanbul-lib-instrument";
import { defaultClientConditions, defineConfig, type Plugin } from "vite";

// Scripts, workers, fonts and connections come only from our own origin; WebAssembly
// needs 'wasm-unsafe-eval'. Sent as a header so the engine worker gets it too:
// a worker does not inherit a <meta> policy from the page.
const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

// Cross-origin isolation, so that the model's runtime can use several threads
// (docs/designs/model-stage.md, goal G26). With the embedder policy, every script and worker the
// page loads must come from our own origin or say it may be embedded.
const isolation = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

// `COVERAGE=1` builds into dist-coverage, never dist, with our sources instrumented, so the
// browser tests can count what they run and fallow can score complexity against it.
const coverage = process.env.COVERAGE === "1";
const repo = fileURLToPath(new URL(".", import.meta.url));

function instrument(): Plugin {
  // No `new Function` to find the global: the page's policy forbids eval.
  const options = { esModules: true, coverageGlobalScope: "globalThis", coverageGlobalScopeFunc: false };
  const ts = createInstrumenter({ ...options, parserPlugins: ["typescript"] });
  const tsx = createInstrumenter({ ...options, parserPlugins: ["typescript", "jsx"] });
  return {
    name: "instrument-for-coverage",
    enforce: "pre",
    transform(code, id) {
      if (!/^(app|engine)\/.*\.tsx?$/.test(relative(repo, id))) return undefined;
      const instrumenter = id.endsWith(".tsx") ? tsx : ts;
      // The counts already refer to the source as written, so no source map is needed.
      return { code: instrumenter.instrumentSync(code, id), map: null };
    },
  };
}

export default defineConfig({
  root: "app",
  plugins: [react(), tailwindcss(), ...(coverage ? [instrument()] : [])],
  build: { outDir: coverage ? "../dist-coverage" : "../dist", emptyOutDir: true, target: "esnext" },
  worker: { format: "es", plugins: () => (coverage ? [instrument()] : []) },
  // The dev server tags a file under node_modules with a hash of the lockfile and tells the
  // browser to keep it for a year. A new vendored MuPDF leaves the lockfile as it was, so a
  // browser kept the old glue code beside the new .wasm, and every MuPDF call failed. Outside
  // node_modules, the browser checks the file on every load.
  //
  // ONNX Runtime Web's entries, under this condition, load the runtime's loader from its own file
  // instead of carrying a second copy of it. The model worker names that file and the .wasm through
  // `?url` imports, which emit both as the app's own files.
  resolve: {
    alias: { mupdf: `${repo}vendor/mupdf/package/dist/mupdf.js` },
    conditions: [...defaultClientConditions, "onnxruntime-web-use-extern-wasm"],
  },
  server: { headers: isolation },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    headers: { "Content-Security-Policy": contentSecurityPolicy, ...isolation },
  },
});
