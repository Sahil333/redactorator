// The Web Worker entry of the model stage (docs/designs/model-stage.md, Technical Plan, section 5):
// the only file in engine/detect-model that imports ONNX Runtime Web, opens stored files or knows
// it runs in a worker.
import * as ort from "onnxruntime-web/wasm";
import loaderUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { privateStore } from "../browser-store/store";
import type { ModelStageErrorCode } from "../model/errors";
import { storedMarker, storedPath } from "../model/modelFiles";
import { modelSpec, type ModelFile } from "../model/modelSpec";
import { parseModelRequest } from "../model-protocol/parse";
import type { Store } from "../storage/store";
import { adapterFor, type Adapter, type Graph } from "./adapter";
import { modelHandler, type Loaded } from "./handler";
import { answersProbe, probe } from "./probe";

// The runtime's loader and WebAssembly are the app's own files, so it never looks for them
// anywhere else. Its thread count is left at its default: the smaller of four and half the
// machine's cores, rounded up, when the page is cross-origin isolated, and one when it is not.
ort.env.wasm.wasmPaths = { mjs: loaderUrl, wasm: wasmUrl };

/** Starts the runtime with the probe and gives its thread count, or undefined when it did not start or answered wrong. */
async function startRuntime(): Promise<number | undefined> {
  try {
    const session = await ort.InferenceSession.create(probe.graph);
    const { name, values } = probe.input;
    const output = await session.run({ [name]: new ort.Tensor("float32", Float32Array.from(values), [values.length]) });
    const answered = answersProbe(output[probe.output]?.data);
    await session.release();
    return answered ? ort.env.wasm.numThreads : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `file`'s stored pieces, read one at a time straight into one buffer of the file's size, so the
 * file is never held twice.
 */
async function readFile(store: Store, file: ModelFile): Promise<Uint8Array<ArrayBuffer> | ModelStageErrorCode> {
  if ((await store.read(storedMarker(file))) === undefined) return "model-missing";
  const whole = new Uint8Array(file.size);
  let at = 0;
  for (const [piece, { size }] of file.pieces.entries()) {
    const bytes = await store.read(storedPath(file, piece));
    if (bytes === undefined) return "model-missing";
    if (bytes.length !== size) return "model-damaged";
    whole.set(bytes, at);
    at += size;
  }
  return whole;
}

/** Each of the spec's files, by name; or the code of the first that cannot be read. A store that fails counts as one that holds nothing. */
async function readFiles(): Promise<Map<ModelFile["name"], Uint8Array<ArrayBuffer>> | ModelStageErrorCode> {
  try {
    const store = await privateStore();
    const read = new Map<ModelFile["name"], Uint8Array<ArrayBuffer>>();
    for (const file of modelSpec.files) {
      const bytes = await readFile(store, file);
      if (typeof bytes === "string") return bytes;
      read.set(file.name, bytes);
    }
    return read;
  } catch {
    return "model-missing";
  }
}

/** Runs `session` once: the inputs as int64 tensors in; the values of its outputs out. */
const graphOf =
  (session: ort.InferenceSession): Graph =>
  async (inputs) => {
    const outputs = await session.run(Object.fromEntries(Object.entries(inputs).map(([name, { data, dims }]) => [name, new ort.Tensor("int64", data, dims)])));
    return Object.fromEntries(Object.entries(outputs).map(([name, output]) => [name, output.data]));
  };

/**
 * The adapter the spec names, over a session made from the stored files; undefined when the
 * tokenizer or the session cannot be made. The files' buffers are not kept: the session holds
 * the runtime's own copy of the model, and the adapter only what it made of the tokenizer files.
 */
async function makeAdapter(files: Map<ModelFile["name"], Uint8Array<ArrayBuffer>>): Promise<Adapter | undefined> {
  try {
    // The tokenizer first: it fails at once on files that are not the model's, before 649 MB are parsed.
    const over = adapterFor(modelSpec, files);
    const model = files.get("model.onnx");
    if (model === undefined) return undefined;
    return over(graphOf(await ort.InferenceSession.create(model)));
  } catch {
    return undefined;
  }
}

/** Steps 1 to 3 of loading; the handler runs the self-test, step 4. */
async function load(): Promise<Loaded> {
  const threads = await startRuntime();
  if (threads === undefined) return { failed: "runtime-failed" };
  const files = await readFiles();
  if (!(files instanceof Map)) return { failed: files, threads };
  const adapter = await makeAdapter(files);
  return adapter === undefined ? { failed: "runtime-failed", threads } : { adapter, threads };
}

const handle = modelHandler(modelSpec, load);

/**
 * Answers `load` and `page`. A message it cannot read, or a page for a run whose model is not
 * loaded, is a fault: it throws, and the core sees the worker fail. So does an answer that cannot
 * be made, with a message of its own, so that nothing of the page reaches the core in it.
 */
addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = parseModelRequest(event.data);
  if (request === undefined) throw new Error("The model worker was sent a message it cannot read");
  handle(request, (part) => postMessage(part)).then(
    (reply) => postMessage(reply),
    () =>
      setTimeout(() => {
        throw new Error("The model worker could not answer");
      }),
  );
});
