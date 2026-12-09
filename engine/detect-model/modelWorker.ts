// The Web Worker entry of the model stage (docs/designs/model-stage.md, Technical Plan, section 5):
// the only file in engine/detect-model that imports ONNX Runtime Web or knows it runs in a worker.
import * as ort from "onnxruntime-web/wasm";
import loaderUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { RunNumber } from "../model/detection";
import type { ModelReply } from "../model-protocol/messages";
import { parseModelRequest } from "../model-protocol/parse";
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

async function load(run: RunNumber): Promise<ModelReply> {
  const threads = await startRuntime();
  if (threads === undefined) return { type: "failed", run, code: "runtime-failed" };
  // No model can be loaded yet: the spec lists no files until the real model arrives.
  return { type: "failed", run, code: "model-missing", threads };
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
