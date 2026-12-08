// Slice S0 of the model stage (docs/designs/model-stage.md, Technical Plan, section 14, and goal
// G26): the built model worker starts ONNX Runtime Web in a module worker, under the preview
// server's security policy and its two isolation headers, with its threads. Nothing is stored, so
// once the runtime has started the worker answers that the model is missing.
import { readdirSync } from "node:fs";
import { expect } from "@playwright/test";
import { parseModelReply } from "../../engine/model-protocol/parse";
import { fixturePath, openApp } from "./app";
import { test } from "./coverage";

// The browser tests run against the build vite.config.ts writes: dist-coverage with COVERAGE=1.
const assets = fixturePath(`${process.env.COVERAGE === "1" ? "dist-coverage" : "dist"}/assets`);

/**
 * Run in the page: starts the worker at `url`, sends it `load`, and gives its first reply, or the
 * error it ended with. `endModel` then ends the worker.
 */
function loadModel(url: string): Promise<unknown> {
  const worker = new Worker(url, { type: "module" });
  Reflect.set(globalThis, "endModel", () => worker.terminate());
  return new Promise((resolve) => {
    worker.addEventListener("message", (event) => resolve(event.data));
    worker.addEventListener("error", (event) => resolve({ workerError: event.message || "the worker failed" }));
    worker.postMessage({ type: "load", run: 1, kinds: ["person"] });
  });
}

// Read in the test, not when the file is loaded: Playwright loads test files before its web server builds the app.
test("the model worker starts the runtime with its threads, then says the model is missing", async ({ page, context, baseURL }) => {
  const scripts = readdirSync(assets).filter((name) => /^modelWorker-[\w-]{8}\.js$/.test(name));
  expect(scripts).toHaveLength(1);
  await openApp(page);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const threads = await page.evaluate(() => Math.min(4, Math.ceil(navigator.hardwareConcurrency / 2)));
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));

  const answer = await page.evaluate(loadModel, `/assets/${scripts[0]}`);

  // `runtime-failed` here means the runtime did not start, or not with its threads.
  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "model-missing", threads });
  // The runtime's threads are workers running its loader: one fewer than its thread count, as the
  // worker that started it is one. Each started from the app's own address under `worker-src 'self'`.
  const appOrigin = new URL(baseURL ?? "").origin;
  const loaderWorkers = () => page.workers().filter((worker) => /^\/assets\/ort-wasm-simd-threaded-[\w-]{8}\.mjs$/.test(new URL(worker.url()).pathname));
  expect(loaderWorkers().map((worker) => new URL(worker.url()).origin)).toEqual(Array<string>(threads - 1).fill(appOrigin));
  // The runtime's loader and WebAssembly come from the app's own address, and nothing else is asked for.
  const paths = requested.map((url) => new URL(url));
  expect(paths.filter((url) => url.origin !== appOrigin)).toEqual([]);
  expect([...new Set(paths.map(({ pathname }) => pathname.replace(/-[\w-]{8}(\.\w+)$/, "$1")))].sort()).toEqual([
    "/assets/modelWorker.js",
    "/assets/ort-wasm-simd-threaded.mjs",
    "/assets/ort-wasm-simd-threaded.wasm",
  ]);

  // Ending the model worker ends its threads. They wait on shared memory, so they could not answer
  // the coverage fixture either.
  await page.evaluate(() => Reflect.get(globalThis, "endModel")());
  await expect.poll(() => loaderWorkers().length).toBe(0);
});
