// The Web Worker entry of the model stage (docs/designs/model-stage.md, Technical Plan, section 5):
// the only file in engine/detect-model that imports ONNX Runtime Web, opens stored files or knows
// it runs in a worker.
import * as ort from "onnxruntime-web/wasm";
import loaderUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { privateStore } from "../browser-store/store";
import type { RunNumber } from "../model/detection";
import type { ModelStageErrorCode } from "../model/errors";
import { isRecord } from "../model/guards";
import { storedMarker, storedPath } from "../model/modelFiles";
import { modelSpec, type ModelFile } from "../model/modelSpec";
import type { ModelReply } from "../model-protocol/messages";
import { parseModelRequest } from "../model-protocol/parse";
import type { Store } from "../storage/store";
import { tokenizer } from "./adapters/gliner2/tokens";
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
 * file is never held twice. A missing marker or piece is `model-missing`, a piece of the wrong
 * size `model-damaged`.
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

function parsedJson(bytes: Uint8Array<ArrayBuffer> | undefined): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!isRecord(value)) throw new Error("A tokenizer file does not hold a JSON object");
  return value;
}

/** Makes the session and the tokenizer from the stored files; whether that worked. */
async function makeModel(files: Map<ModelFile["name"], Uint8Array<ArrayBuffer>>): Promise<boolean> {
  try {
    const model = files.get("model.onnx");
    if (model === undefined) return false;
    // Through tokens.ts, which drops the `Strip` step the library would get wrong.
    tokenizer(parsedJson(files.get("tokenizer.json")), parsedJson(files.get("tokenizer_config.json")));
    await ort.InferenceSession.create(model);
    return true;
  } catch {
    return false;
  }
}

async function load(run: RunNumber): Promise<ModelReply> {
  const threads = await startRuntime();
  if (threads === undefined) return { type: "failed", run, code: "runtime-failed" };
  const files = await readFiles();
  if (!(files instanceof Map)) return { type: "failed", run, code: files, threads };
  if (!(await makeModel(files))) return { type: "failed", run, code: "runtime-failed", threads };
  // There is no self-test to pass yet (slice A3).
  return { type: "failed", run, code: "self-test-failed", threads };
}

/**
 * Answers `load`. A message it cannot read, or a page, for which no model is ever loaded yet, is a
 * fault: it throws, and the core sees the worker fail.
 */
addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = parseModelRequest(event.data);
  if (request?.type !== "load") throw new Error("The model worker was sent a message it cannot answer");
  void load(request.run).then((reply) => postMessage(reply));
});
