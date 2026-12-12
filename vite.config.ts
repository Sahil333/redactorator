import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createInstrumenter } from "istanbul-lib-instrument";
import { defaultClientConditions, defineConfig, type Connect, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import type { ModelFiles } from "./engine/fetch-protocol/messages";
import { agreedMarker, modelsFolder, storedMarker, storedPath } from "./engine/model/modelFiles";
import { modelSpec } from "./engine/model/modelSpec";
import { isolationHeaders, securityHeaders } from "./server/headers";
import { dataFolder, publishedFile } from "./server/models";

// The host the model's pieces are fetched from, when the spec names one other than our own
// origin (docs/designs/model-stage.md, Technical Plan, section 11). In this phase it does not.
const modelHost = URL.canParse(modelSpec.base) ? new URL(modelSpec.base).origin : undefined;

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

/**
 * `model-files.json`: what the download worker knows of the model, made from the spec, which the
 * worker's zone may not import. Each file's pieces are at `<base><file's hash>/<piece number>`.
 */
const modelFiles: ModelFiles = {
  stallSeconds: modelSpec.stallSeconds,
  folder: modelsFolder,
  agreed: agreedMarker,
  files: modelSpec.files.map((file) => ({
    marker: storedMarker(file),
    pieces: file.pieces.map(({ size, sha256 }, piece) => ({ address: `${modelSpec.base}${file.sha256}/${piece}`, size, sha256, path: storedPath(file, piece) })),
  })),
};

const data = dataFolder(process.env.REDACTORATOR_DATA);

/** Serves `/models/` from the published pieces, and "not found" for anything else there, as when the data folder is absent. */
const servePieces: Connect.NextHandleFunction = (request, response) => {
  const file = request.method === "GET" ? publishedFile(data, request.url ?? "/") : undefined;
  if (file === undefined) {
    response.statusCode = 404;
    response.end();
    return;
  }
  response.setHeader("Content-Type", "application/octet-stream");
  response.setHeader("Content-Length", file.size);
  createReadStream(file.path).pipe(response);
};

function modelPieces(): Plugin {
  return {
    name: "model-files",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "model-files.json", source: JSON.stringify(modelFiles) });
    },
    configureServer(server) {
      server.middlewares.use("/model-files.json", (_request, response) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(modelFiles));
      });
      server.middlewares.use("/models", servePieces);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/models", servePieces);
    },
  };
}

/**
 * In the build Playwright makes (`--mode e2e`), the record's test public key in place of the real
 * ones, so the test server can sign records; no other build refers to it.
 */
function testRecordKeys(): Plugin {
  const real = `${repo}app/account/keys.ts`;
  return {
    name: "test-record-keys",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!/\/keys(\.ts)?$/.test(source)) return undefined;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return resolved?.id === real ? `${repo}tests/e2e/recordKeys.ts` : undefined;
    },
  };
}

/**
 * The service worker that keeps a copy of every built file in the browser, so the app opens with no
 * connection (docs/designs/accounts-and-offline.md, Technical Plan, section 9). It is written as
 * `sw.js` beside `index.html`, with its runtime, not under `assets/`, so the server has the browser
 * check it on every load. The app registers it itself (app/serviceWorker.ts), once an account is
 * let in, and asks before it loads a new release. No web app manifest: the app is not installable.
 * The build mode `remove-worker` makes the emergency release, whose worker removes itself and the
 * files it kept (server/README.md).
 */
function savedCopy(mode: string): Plugin[] {
  return VitePWA({
    injectRegister: false,
    registerType: "prompt",
    manifest: false,
    selfDestroying: mode === "remove-worker",
    workbox: {
      globPatterns: ["**/*"],
      // Above the largest built file, the model runtime's WebAssembly at about 15 MB. A file over
      // it would be left out of the copy, so the plugin fails the build instead.
      maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
      // The tab that installs the worker is run by it from then on, as later tabs are.
      clientsClaim: true,
      navigateFallback: "index.html",
      // The account calls and the model's pieces always go to the server, navigations included.
      navigateFallbackDenylist: [/^\/(api|models)(\/|$)/],
      // The start page is saved with the headers the server sent, and its revision is a hash of its
      // content alone. A release that changes only the headers would leave the old ones in every
      // saved copy, so they count in the start page's revision too.
      manifestTransforms: [
        (entries) => ({
          manifest: entries.map((entry) =>
            entry.url === "index.html" ? { ...entry, revision: createHash("md5").update(`${entry.revision}${JSON.stringify(securityHeaders())}`).digest("hex") } : entry,
          ),
          warnings: [],
        }),
      ],
    },
  });
}

export default defineConfig(({ mode }) => ({
  root: "app",
  plugins: [react(), tailwindcss(), modelPieces(), ...(coverage ? [instrument()] : []), ...(mode === "e2e" ? [testRecordKeys()] : []), savedCopy(mode)],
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
  // `pnpm server` runs the Node server beside this one, on the port .env.example gives it.
  server: { headers: isolationHeaders, proxy: { "/api": "http://127.0.0.1:8787" } },
  // The dev server's dependency scan starts from the app's pages and does not follow a worker's
  // entry, so it found the runtime only when the model worker first asked for it: it then bundled
  // its dependencies again and reloaded the page, in the middle of a run, and the worker's import
  // of the old bundle failed. Bundled at the start, nothing changes when the worker starts.
  optimizeDeps: { include: ["onnxruntime-web/wasm"] },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    headers: securityHeaders(modelHost),
  },
}));
