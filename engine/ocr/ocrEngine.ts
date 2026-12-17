// The OCR engine (docs/designs/ocr-and-images.md, section 13, T42, T45, "Shapes decided here"):
// PaddleOCR PP-OCRv5's mobile detector and Latin recognizer on ONNX Runtime Web, on WebAssembly.
// It is the one seam browser tests replace: it is built as a file of its own, which the OCR worker
// imports only when the engine is first needed, so a test can serve a fake in its place as the
// browser asks for it. No other file imports it but by type, or the build would put it inside the
// worker's own file. Its models, its dictionary and the runtime's files are the app's own files.
import * as ort from "onnxruntime-web/wasm";
import loaderUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { OcrEngineErrorCode } from "../model/errors";
import type { PageIndex } from "../model/geometry";
import type { OcrStamp } from "../ocr-protocol/messages";
import recognizerUrl from "./assets/latin_PP-OCRv5_mobile_rec.onnx?url";
import dictionary from "./assets/latin_dict.txt?raw";
import { engine as engineName, files } from "./assets/manifest.json";
import detectorUrl from "./assets/PP-OCRv5_mobile_det.onnx?url";
import type { Model } from "./paddle/detector";
import { charsOf, readPicture } from "./paddle/words";
import { MAX_SIDE } from "./limits";
import { passesSelfTest } from "./selfTest";

/** A picture as the engine reads it: after T10's turn and T42's scaling, `width` by `height` pixels, four bytes each (red, green, blue, alpha). */
export interface EnginePixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** A point in an `EnginePixels`, origin top-left. */
type PixelPoint = readonly [number, number];

/**
 * A word the engine read: its text, its four corners in the pixels it read, from the word's start,
 * clockwise, the number of its line in the picture, its score, 0 to 1, and the edges between its
 * letters, each a fraction of its length from its start (docs/designs/ocr-and-images.md, T47).
 */
export interface EngineWord {
  readonly text: string;
  readonly quad: readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint];
  readonly line: number;
  readonly score: number;
  readonly edges?: readonly number[];
}

export interface OcrEngine {
  readonly stamp: OcrStamp;
  /** The words in `pixels`. `picture` names the picture by its page and its place in that page's pictures (`Reading.pictures`); the fake finds its words by it. */
  read(pixels: EnginePixels, picture: { readonly page: PageIndex; readonly index: number }): Promise<EngineWord[]>;
}

/** T42: the machine's cores less two, at least one and at most four. */
const threads = (cores: number) => Math.min(4, Math.max(1, cores - 2));

const sha256Of = (name: string) => files.find((file) => file.name === name)?.sha256 ?? "";

const hex = (digest: ArrayBuffer) => Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A session's one input and first output, as a `Model`. */
const modelOf =
  (session: ort.InferenceSession): Model =>
  async ({ data, dims }) => {
    const [input = "", output = ""] = [session.inputNames[0], session.outputNames[0]];
    const answer = (await session.run({ [input]: new ort.Tensor("float32", data, dims) }))[output];
    if (answer === undefined || !(answer.data instanceof Float32Array)) throw new Error("A model answered no tensor of floats");
    return { data: answer.data, dims: answer.dims };
  };

/** The file at `url`, or undefined when it cannot be had whole. */
const download = (url: string): Promise<ArrayBuffer | undefined> =>
  fetch(url)
    .then((response) => (response.ok ? response.arrayBuffer() : undefined))
    .catch(() => undefined);

/** The model in the build's file `name` at `url`, checked against the manifest; rejects with `engine-missing` when the file cannot be had, and `engine-load` when it is not that file or the runtime cannot make its session. */
async function model(url: string, name: string): Promise<Model> {
  const body = await download(url);
  if (body === undefined) throw "engine-missing" satisfies OcrEngineErrorCode;
  const bytes = new Uint8Array(body);
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== sha256Of(name)) throw "engine-load" satisfies OcrEngineErrorCode;
  return modelOf(
    await ort.InferenceSession.create(bytes).catch(() => {
      throw "engine-load" satisfies OcrEngineErrorCode;
    }),
  );
}

const DETECTOR = "PP-OCRv5_mobile_det.onnx";
const RECOGNIZER = "latin_PP-OCRv5_mobile_rec.onnx";

/** Loads the engine and runs its self-test; rejects with an engine code. */
export async function load(): Promise<OcrEngine> {
  ort.env.wasm.wasmPaths = { mjs: loaderUrl, wasm: wasmUrl };
  ort.env.wasm.numThreads = threads(navigator.hardwareConcurrency);
  ort.env.logLevel = "error";
  const [detector, recognizer] = await Promise.all([model(detectorUrl, DETECTOR), model(recognizerUrl, RECOGNIZER)]);
  const paddle = { detector, recognizer, chars: charsOf(dictionary) };
  const read = (pixels: EnginePixels) => readPicture(paddle, pixels);
  if (!(await passesSelfTest(read).catch(() => false))) throw "self-test" satisfies OcrEngineErrorCode;
  return { stamp: { engine: engineName, detector: sha256Of(DETECTOR), recognizer: sha256Of(RECOGNIZER), maxSide: MAX_SIDE }, read };
}
