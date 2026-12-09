// Slice S0 of the model stage (docs/designs/model-stage.md, Technical Plan, section 14, and goal
// G26): the built model worker starts ONNX Runtime Web in a module worker, under the preview
// server's security policy and its two isolation headers, with its threads. Nothing is stored, so
// once the runtime has started the worker answers that the model is missing. And, from slice A2,
// a stored model it cannot read whole is missing or damaged.
import { readdirSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { storedMarker, storedPath } from "../../engine/model/modelFiles";
import { modelSpec } from "../../engine/model/modelSpec";
import { parseModelReply } from "../../engine/model-protocol/parse";
import { builtAssets, openApp, unhashed } from "./app";
import { test } from "./coverage";

/**
 * Run in the page: starts the worker at `url`, sends it `messages`, and gives what it did up to its
 * first reply: each error, then that reply; or only errors, one for each message, when it never
 * replies. `endModel` then ends the worker.
 */
function startModel({ url, messages }: { readonly url: string; readonly messages: readonly unknown[] }): Promise<unknown[]> {
  const worker = new Worker(url, { type: "module" });
  Reflect.set(globalThis, "modelWorker", worker);
  const seen: unknown[] = [];
  return new Promise((resolve) => {
    worker.addEventListener("message", (event) => resolve([...seen, event.data]));
    worker.addEventListener("error", () => {
      seen.push("worker error");
      if (seen.length === messages.length) resolve(seen);
    });
    for (const message of messages) worker.postMessage(message);
  });
}

const load = { type: "load", run: 1, kinds: ["person"] };

/** Opens the app, which must be cross-origin isolated, and starts the built model worker with `messages`. */
async function sendModel(page: Page, ...messages: readonly unknown[]): Promise<unknown[]> {
  // Read in the test, not when the file is loaded: Playwright loads test files before its web server builds the app.
  const scripts = readdirSync(builtAssets).filter((name) => unhashed(name) === "modelWorker.js");
  expect(scripts).toHaveLength(1);
  await openApp(page);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  return page.evaluate(startModel, { url: `/assets/${scripts[0]}`, messages });
}

/** A file to store: its bytes, or a size it is filled to with zeros. */
type StoredFile = { readonly path: string; readonly bytes: readonly number[] } | { readonly path: string; readonly zeros: number };

/** Writes each file into the browser's private storage before the app opens, from a static file of the app's own address. */
async function storeFiles(page: Page, files: readonly StoredFile[]): Promise<void> {
  await page.goto("/favicon.svg");
  await page.evaluate(async (files) => {
    for (const file of files) {
      const names = file.path.split("/");
      const name = names.pop() ?? "";
      let folder = await navigator.storage.getDirectory();
      for (const each of names) folder = await folder.getDirectoryHandle(each, { create: true });
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await ("zeros" in file ? writable.truncate(file.zeros) : writable.write(Uint8Array.from(file.bytes)));
      await writable.close();
    }
  }, files);
}

/** The spec's model file. */
function modelFile() {
  const file = modelSpec.files.find(({ name }) => name === "model.onnx");
  if (file === undefined) throw new Error("The spec lists no model.onnx");
  return file;
}

const defaultThreads = (page: Page) => page.evaluate(() => Math.min(4, Math.ceil(navigator.hardwareConcurrency / 2)));

/** The runtime's thread workers: workers running its loader. */
const threadWorkers = (page: Page) => page.workers().filter((worker) => unhashed(new URL(worker.url()).pathname) === "/assets/ort-wasm-simd-threaded.mjs");

/** Ends the model worker, which ends its threads. They wait on shared memory, so they could not answer the coverage fixture either. */
async function endModel(page: Page): Promise<void> {
  await page.evaluate(() => {
    const worker: unknown = Reflect.get(globalThis, "modelWorker");
    if (worker instanceof Worker) worker.terminate();
  });
  await expect.poll(() => threadWorkers(page).length).toBe(0);
}

test("the model worker starts the runtime with its threads, then says the model is missing", async ({ page, context, baseURL }) => {
  const requested: string[] = [];
  context.on("request", (request) => requested.push(request.url()));

  const [answer] = await sendModel(page, load);

  // `runtime-failed` here means the runtime did not start, or not with its threads.
  const threads = await defaultThreads(page);
  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "model-missing", threads });
  // One thread is the model worker; each other is a worker started from the app's own address under `worker-src 'self'`.
  const appOrigin = new URL(baseURL ?? "").origin;
  await expect.poll(() => threadWorkers(page).map((worker) => new URL(worker.url()).origin)).toEqual(Array<string>(threads - 1).fill(appOrigin));
  // The runtime's loader and WebAssembly come from the app's own address, as every request does.
  const urls = requested.map((url) => new URL(url));
  expect(urls.filter((url) => url.origin !== appOrigin)).toEqual([]);
  expect(urls.map(({ pathname }) => unhashed(pathname))).toEqual(
    expect.arrayContaining(["/assets/modelWorker.js", "/assets/ort-wasm-simd-threaded.mjs", "/assets/ort-wasm-simd-threaded.wasm"]),
  );

  await endModel(page);
});

test("a model file whose marker is stored but not its pieces is missing", async ({ page }) => {
  await storeFiles(page, [{ path: storedMarker(modelFile()), bytes: [] }]);

  const [answer] = await sendModel(page, load);

  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "model-missing", threads: await defaultThreads(page) });
  await endModel(page);
});

test("a stored piece of the wrong size is damaged", async ({ page }) => {
  await storeFiles(page, [
    { path: storedMarker(modelFile()), bytes: [] },
    { path: storedPath(modelFile(), 0), bytes: [1, 2, 3] },
  ]);

  const [answer] = await sendModel(page, load);

  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "model-damaged", threads: await defaultThreads(page) });
  await endModel(page);
});

test("a stored model read whole that is not a model is runtime-failed", async ({ page }) => {
  await storeFiles(
    page,
    modelSpec.files.flatMap((file) => [{ path: storedMarker(file), bytes: [] }, ...file.pieces.map(({ size }, piece) => ({ path: storedPath(file, piece), zeros: size }))]),
  );

  const [answer] = await sendModel(page, load);

  // Every piece was read, at its size; the tokenizer and the session could not be made from zeros.
  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "runtime-failed", threads: await defaultThreads(page) });
  await endModel(page);
});

test("a runtime that cannot start is runtime-failed, with no thread count", async ({ page, context }) => {
  await context.route("**/assets/ort-wasm-simd-threaded-*.wasm", (route) =>
    route.fulfill({ contentType: "application/wasm", headers: { "Cross-Origin-Embedder-Policy": "require-corp" }, body: "not WebAssembly" }),
  );

  const [answer] = await sendModel(page, load);

  expect(parseModelReply(answer) ?? answer).toEqual({ type: "failed", run: 1, code: "runtime-failed" });
  await endModel(page);
});

test("the model worker fails on a message other than load, for no model is loaded, and still answers load", async ({ page }) => {
  const [refused, answer] = await sendModel(page, { type: "page", run: 1, page: 0, chars: ["J", "o"] }, load);

  expect(refused).toBe("worker error");
  expect(parseModelReply(answer)).toMatchObject({ type: "failed", run: 1, code: "model-missing" });
  await endModel(page);
});
