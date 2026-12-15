// The OCR engine's parity tiers (docs/designs/ocr-and-images.md, slice S5), against
// parity.fixture.json, which tools/ocr/reference.py wrote from made-up pictures.
//
// The first, in every test run: each step of the port given the reference's own input to that
// step, the models' recorded outputs included, against what the reference made of it; then the
// whole reading from the recorded outputs, its words equal and their boxes within one pixel.
//
// The second, only when the variable PARITY is set (`pnpm parity`): the two models on ONNX Runtime
// Web under Node, against their recorded outputs, and the whole reading against the reference's
// words; and the self-test.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import * as ort from "onnxruntime-web/wasm";
import { describe, expect, test } from "vitest";
import { isName, isOffset, isRecord, isText, parseAll } from "../../model/guards";
import type { EnginePixels, EngineWord } from "../ocrEngine";
import selfTest from "../assets/self-test.json";
import { passesSelfTest } from "../selfTest";
import { boxes } from "./boxes";
import { crop, rasterOf, resize, type Corners, type Crop, type Point, type Projective, type Raster } from "./crops";
import { detectorSize, detectorTensor, type Model, type Tensor, type TextMap } from "./detector";
import { batches, decode, recognizerTensor, type Line, type Span } from "./recognizer";
import { charsOf, readPicture, wordsOf } from "./words";

/**
 * A resized pixel may differ from OpenCV's by one level: OpenCV computes most of a row's second
 * pass with vector instructions that round each product down before the sum (crops.ts, `resize`).
 */
const RESIZE_LEVELS = 1;
/** A crop's pixel may differ from OpenCV's by one level: OpenCV computes a row's last pixels, after its last whole vector, otherwise (crops.ts, `warp`). */
const WARP_LEVELS = 1;
/** OpenCV finds a box's rectangle and corners in 32-bit floats; the port in 64. */
const BOX_PIXELS = 1e-3;
/** The words of the whole reading: boxes within one pixel (the slice's rule). */
const WORD_PIXELS = 1;
/** The same sums in 64 bits, in another order. */
const SUMS = 1e-9;
/** A probability or a line's score from ONNX Runtime Web against Python's: the runtimes sum in other orders. The maps differed by at most 3.4e-5. */
const RUNTIME_PROBABILITY = 1e-3;
const RUNTIME_SCORES = 1e-3;

const asset = (name: string) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
const chars = charsOf(asset("latin_dict.txt").toString("utf8"));
const sha256 = (data: Uint8Array | Float32Array) => createHash("sha256").update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).digest("hex");

// ---------------------------------------------------------------------------------------------
// The fixture

interface FixtureBatch {
  readonly crops: readonly number[];
  readonly width: number;
  readonly used: readonly number[];
  readonly resized: readonly Raster[];
  readonly tensor: string;
  readonly steps: number;
  readonly best: Uint16Array<ArrayBuffer>;
  readonly maxima: Float32Array<ArrayBuffer>;
}

interface FixturePicture {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly rgb: Uint8Array<ArrayBuffer>;
  readonly detector: { readonly resized: Raster; readonly tensor: string; readonly map: TextMap };
  readonly quads: readonly Corners[];
  readonly crops: readonly Crop[];
  readonly batches: readonly FixtureBatch[];
  readonly lines: readonly Line[];
  readonly words: readonly EngineWord[];
}

/** An array the reference wrote: its bytes, little-endian, deflated and in base64. */
const unpacked = (value: unknown): Uint8Array<ArrayBuffer> | undefined => (isText(value) ? new Uint8Array(inflateSync(Buffer.from(value, "base64"))) : undefined);
const floats = (bytes: Uint8Array<ArrayBuffer>) => new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNumbers = (value: unknown): value is readonly number[] => Array.isArray(value) && value.every(isNumber);
const isPoint = (value: unknown): value is Point => isNumbers(value) && value.length === 2;

function parseCorners(value: unknown): Corners | undefined {
  if (!Array.isArray(value)) return undefined;
  const [a, b, c, d] = value;
  return value.length === 4 && isPoint(a) && isPoint(b) && isPoint(c) && isPoint(d) ? [a, b, c, d] : undefined;
}

function parseRaster(bytes: Uint8Array<ArrayBuffer> | undefined, width: unknown, height: unknown): Raster | undefined {
  return bytes !== undefined && isOffset(width) && isOffset(height) && bytes.length === width * height * 3 ? { width, height, data: bytes } : undefined;
}

function parseProjective(value: unknown): Projective | undefined {
  if (!isNumbers(value) || value.length !== 9) return undefined;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0] = value;
  return [a, b, c, d, e, f, g, h, i];
}

function parseCrop(value: unknown): Crop | undefined {
  if (!isRecord(value) || typeof value.turned !== "boolean" || !isNumbers(value.box) || value.box.length !== 2) return undefined;
  const image = parseRaster(unpacked(value.pixels), value.width, value.height);
  const back = parseProjective(value.back);
  const [w = 0, h = 0] = value.box;
  return image && back && { image, back, box: [w, h], turned: value.turned };
}

function parseBatch(value: unknown): FixtureBatch | undefined {
  if (!isRecord(value) || !isNumbers(value.crops) || !isOffset(value.width) || !isNumbers(value.used) || !Array.isArray(value.resized) || !isText(value.tensor) || !isOffset(value.steps)) return undefined;
  const { width, used } = value;
  const resized = value.resized.map((image: unknown, at) => parseRaster(unpacked(image), used[at], 48));
  const best = unpacked(value.best);
  const maxima = unpacked(value.maxima);
  if (best === undefined || maxima === undefined || !resized.every((image) => image !== undefined)) return undefined;
  return { crops: value.crops, width, used, resized: resized.flatMap((image) => image ?? []), tensor: value.tensor, steps: value.steps, best: new Uint16Array(best.buffer, best.byteOffset, best.byteLength / 2), maxima: floats(maxima) };
}

const isSpan = (value: unknown): value is Span => Array.isArray(value) && value.length === 3 && isText(value[0]) && isNumber(value[1]) && isNumber(value[2]);

const parseLine = (value: unknown): Line | undefined =>
  isRecord(value) && isText(value.text) && isNumber(value.score) && Array.isArray(value.spans) && value.spans.every(isSpan) ? { text: value.text, score: value.score, spans: value.spans } : undefined;

function parseWord(value: unknown): EngineWord | undefined {
  if (!isRecord(value) || !isName(value.text) || !isOffset(value.line) || !isNumber(value.score)) return undefined;
  const quad = parseCorners(value.quad);
  return quad && { text: value.text, quad, line: value.line, score: value.score };
}

function parseDetector(value: unknown): FixturePicture["detector"] | undefined {
  if (!isRecord(value) || !isText(value.tensor)) return undefined;
  const resized = parseRaster(unpacked(value.resized), value.width, value.height);
  const probability = unpacked(value.prob);
  return resized && probability && { resized, tensor: value.tensor, map: { width: resized.width, height: resized.height, probability: floats(probability) } };
}

function parsePicture(value: unknown): FixturePicture | undefined {
  if (!isRecord(value) || !isName(value.name) || !isOffset(value.width) || !isOffset(value.height)) return undefined;
  const { name, width, height } = value;
  const rgb = unpacked(value.rgb);
  const detector = parseDetector(value.detector);
  const quads = parseAll(value.quads, parseCorners);
  const crops = parseAll(value.crops, parseCrop);
  const batched = parseAll(value.batches, parseBatch);
  const lines = parseAll(value.lines, parseLine);
  const words = parseAll(value.words, parseWord);
  if (rgb === undefined || detector === undefined || quads === undefined || crops === undefined || batched === undefined || lines === undefined || words === undefined) return undefined;
  return { name, width, height, rgb, detector, quads, crops, batches: batched, lines, words };
}

/** OpenCV's resize of a picture: what it was given, and what it gave. */
interface FixtureResize {
  readonly from: Raster;
  readonly to: Raster;
}

function parseResize(value: unknown): FixtureResize | undefined {
  if (!isRecord(value)) return undefined;
  const from = parseRaster(unpacked(value.from), value.fromWidth, value.fromHeight);
  const to = parseRaster(unpacked(value.to), value.width, value.height);
  return from && to && { from, to };
}

const fixture: unknown = JSON.parse(readFileSync(new URL("parity.fixture.json", import.meta.url), "utf8"));
const pictures = isRecord(fixture) ? parseAll(fixture.pictures, parsePicture) : undefined;
const resizes = isRecord(fixture) ? parseAll(fixture.resizes, parseResize) : undefined;
if (!isRecord(fixture) || pictures === undefined || resizes === undefined || !isRecord(fixture.models)) throw new Error("parity.fixture.json is not a file tools/ocr/reference.py wrote: make it again");
const { models } = fixture;

// ---------------------------------------------------------------------------------------------
// Comparing

/** The largest difference between two pictures' levels; undefined when their sizes differ. */
function levels(a: Raster, b: Raster): number | undefined {
  if (a.width !== b.width || a.height !== b.height) return undefined;
  let most = 0;
  for (const [at, value] of a.data.entries()) most = Math.max(most, Math.abs(value - (b.data[at] ?? Infinity)));
  return most;
}

/** The largest distance between two lists of points, place by place. */
const farthest = (a: readonly Point[], b: readonly Point[]) => Math.max(...a.map(([x, y], at) => Math.hypot(x - (b[at]?.[0] ?? Infinity), y - (b[at]?.[1] ?? Infinity))));

const raster = ({ width, height, rgb }: FixturePicture): Raster => {
  const data = new Uint8Array(rgb.length);
  for (let at = 0; at < data.length; at += 3) data.set([rgb[at + 2] ?? 0, rgb[at + 1] ?? 0, rgb[at] ?? 0], at);
  return { width, height, data };
};

const pixelsOf = ({ width, height, rgb }: FixturePicture): EnginePixels => {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < width * height; at++) rgba.set([rgb[at * 3] ?? 0, rgb[at * 3 + 1] ?? 0, rgb[at * 3 + 2] ?? 0, 255], at * 4);
  return { width, height, rgba };
};

/** Words the same, in order, each on its line, its box within `pixels` and its score within `score`. */
function expectWords(words: readonly EngineWord[], expected: readonly EngineWord[], pixels: number, score = SUMS): void {
  expect(words.map(({ text, line }) => ({ text, line }))).toStrictEqual(expected.map(({ text, line }) => ({ text, line })));
  for (const [at, word] of words.entries()) {
    expect(farthest(word.quad, expected[at]?.quad ?? [])).toBeLessThanOrEqual(pixels);
    expect(Math.abs(word.score - (expected[at]?.score ?? Infinity))).toBeLessThan(score);
  }
}

/** The recognizer's output as the reference recorded it: at each step, its class at its probability, every other class at none. */
function recordedRecognizer(picture: FixturePicture): Model {
  let next = 0;
  return async (input: Tensor) => {
    const batch = picture.batches[next++];
    if (batch === undefined || input.dims[0] !== batch.crops.length || input.dims[3] !== batch.width) throw new Error("The port asked for a batch the reference did not make");
    const data = new Float32Array(batch.best.length * chars.length);
    for (const [at, best] of batch.best.entries()) data[at * chars.length + best] = batch.maxima[at] ?? 0;
    return { data, dims: [batch.crops.length, batch.steps, chars.length] };
  };
}

// ---------------------------------------------------------------------------------------------
// The first tier

test("the fixture was made with the models and the dictionary the app ships", () => {
  const manifest: unknown = JSON.parse(asset("manifest.json").toString("utf8"));
  const files = isRecord(manifest) && Array.isArray(manifest.files) ? manifest.files : [];
  expect(Object.fromEntries(files.flatMap((file: unknown) => (isRecord(file) && isText(file.name) ? [[file.name, file.sha256]] : [])))).toStrictEqual(models);
  for (const [name, hash] of Object.entries(models)) expect(sha256(asset(name)), name).toBe(hash);
});

test.each(resizes)("OpenCV's resize to $to.width by $to.height: within one level, exact at half each side", ({ from, to }) => {
  const exactly = from.width === 2 * to.width && from.height === 2 * to.height;
  expect(levels(resize(from, to.width, to.height), to)).toBeLessThanOrEqual(exactly ? 0 : RESIZE_LEVELS);
});

/** The self-test's words, as the reference read them, with a score. */
const selfTestWords: EngineWord[] = selfTest.words.flatMap((word) => {
  const quad = parseCorners(word.quad);
  return quad === undefined ? [] : [{ text: word.text, quad, line: word.line, score: 1 }];
});

test("the self-test passes the words the reference read in its picture, and fails a word out of its place, one missing or one more", async () => {
  const given: EnginePixels[] = [];
  const reading = (words: readonly EngineWord[]) => async (pixels: EnginePixels) => {
    given.push(pixels);
    return words;
  };
  const right = ([x, y]: Point): Point => [x + 3, y];
  const moved = selfTestWords.map((word, at): EngineWord => (at === 1 ? { ...word, quad: [right(word.quad[0]), right(word.quad[1]), right(word.quad[2]), right(word.quad[3])] } : word));
  expect(await passesSelfTest(reading(selfTestWords))).toBe(true);
  expect(await passesSelfTest(reading(moved))).toBe(false);
  expect(await passesSelfTest(reading(selfTestWords.slice(1)))).toBe(false);
  expect(await passesSelfTest(reading([...selfTestWords, ...selfTestWords.slice(0, 1)]))).toBe(false);
  expect(given[0]).toMatchObject({ width: selfTest.width, height: selfTest.height });
});

describe.each(pictures)("$name", (picture) => {
  test("the picture reaches the models in OpenCV's order, blue, green, red", () => {
    expect(rasterOf(pixelsOf(picture))).toStrictEqual(raster(picture));
  });

  test("the detector's input: the picture resized within one level, then its tensor exactly", () => {
    const { resized, tensor } = picture.detector;
    expect(detectorSize(picture.width, picture.height)).toStrictEqual([resized.width, resized.height]);
    expect(levels(resize(raster(picture), resized.width, resized.height), resized)).toBeLessThanOrEqual(RESIZE_LEVELS);
    expect(sha256(detectorTensor(resized).data)).toBe(tensor);
  });

  test("the boxes, from the detector's recorded map", () => {
    const found = boxes(picture.detector.map, picture.width, picture.height);
    expect(found).toHaveLength(picture.quads.length);
    for (const [at, quad] of found.entries()) expect(farthest(quad, picture.quads[at] ?? [])).toBeLessThan(BOX_PIXELS);
  });

  test("the crops, from the reference's boxes: the same size and turn, the pixels within one level, and the map back", () => {
    for (const [at, quad] of picture.quads.entries()) {
      const expected = picture.crops[at];
      const made = crop(raster(picture), quad);
      expect({ box: made.box, turned: made.turned }).toStrictEqual({ box: expected?.box, turned: expected?.turned });
      expect(levels(made.image, expected?.image ?? made.image)).toBeLessThanOrEqual(WARP_LEVELS);
      expect(Math.max(...made.back.map((value, index) => Math.abs(value - (expected?.back[index] ?? Infinity)) / Math.max(1, Math.abs(value))))).toBeLessThan(SUMS);
    }
  });

  test("the recognizer's batches, from the reference's crops: the same crops and widths, each crop resized within one level, then the tensors exactly", () => {
    const made = batches(picture.crops.map(({ image }) => image));
    expect(made.map(({ crops, width, resized }) => ({ crops, width, used: resized.map((image) => image.width) }))).toStrictEqual(picture.batches.map(({ crops, width, used }) => ({ crops, width, used })));
    for (const [at, batch] of made.entries()) {
      const expected = picture.batches[at];
      for (const [item, image] of batch.resized.entries()) expect(levels(image, expected?.resized[item] ?? image)).toBeLessThanOrEqual(RESIZE_LEVELS);
      expect(sha256(recognizerTensor({ ...batch, resized: expected?.resized ?? [] }).data)).toBe(expected?.tensor);
    }
  });

  test("the lines, from the recognizer's recorded steps", () => {
    for (const batch of picture.batches) {
      for (const [item, crop] of batch.crops.entries()) {
        const at = (from: number) => from * batch.steps;
        const line = decode({ best: batch.best.slice(at(item), at(item + 1)), probability: batch.maxima.slice(at(item), at(item + 1)) }, chars, batch.width, batch.used[item] ?? 0);
        const expected = picture.lines[crop];
        expect({ text: line.text, words: line.spans.map(([text]) => text) }).toStrictEqual({ text: expected?.text, words: expected?.spans.map(([text]) => text) });
        expect(Math.abs(line.score - (expected?.score ?? Infinity))).toBeLessThan(SUMS);
        expect(farthest(line.spans.map(([, from, to]) => [from, to]), expected?.spans.map(([, from, to]) => [from, to]) ?? [])).toBeLessThan(SUMS);
      }
    }
  });

  test("the words, from the reference's crops and lines", () => {
    expectWords(wordsOf(picture.crops, picture.lines), picture.words, SUMS);
  });

  test("the whole reading, from the models' recorded outputs: the same words, their boxes within one pixel", async () => {
    const { resized, map } = picture.detector;
    const detector: Model = async (input) => {
      expect(input.dims).toStrictEqual([1, 3, resized.height, resized.width]);
      return { data: map.probability, dims: [1, 1, map.height, map.width] };
    };
    expectWords(await readPicture({ detector, recognizer: recordedRecognizer(picture), chars }, pixelsOf(picture)), picture.words, WORD_PIXELS);
  });
});

// ---------------------------------------------------------------------------------------------
// The second tier

/** A model's file as a `Model` on ONNX Runtime Web, its one input and first output. */
async function modelOnNode(name: string): Promise<Model> {
  // The runtime's web build starts threads only from a loader it can reach at its own origin, and
  // under Node every file's origin is "null" (as engine/detect-model's parity.model.test.ts found).
  // One thread, then.
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = "error";
  const session = await ort.InferenceSession.create(new Uint8Array(asset(name)));
  return async ({ data, dims }) => {
    const answer = (await session.run({ [session.inputNames[0] ?? ""]: new ort.Tensor("float32", data, dims) }))[session.outputNames[0] ?? ""];
    if (answer === undefined || !(answer.data instanceof Float32Array)) throw new Error(`${name} answered no tensor of floats`);
    return { data: new Float32Array(answer.data), dims: answer.dims };
  };
}

describe.runIf(process.env.PARITY !== undefined)("on ONNX Runtime Web, with the models", () => {
  // Made when a test first runs one: the run collects this block's tests even when it skips them.
  let made: Promise<readonly [Model, Model]> | undefined;
  const sessions = () => (made ??= Promise.all([modelOnNode("PP-OCRv5_mobile_det.onnx"), modelOnNode("latin_PP-OCRv5_mobile_rec.onnx")]));
  const detector: Model = async (input) => (await sessions())[0](input);
  const recognizer: Model = async (input) => (await sessions())[1](input);

  describe.each(pictures)("$name", (picture) => {
    test("the detector's map, from the reference's tensor, and the boxes from it", async () => {
      const map = await detector(detectorTensor(picture.detector.resized));
      let most = 0;
      for (const [at, value] of map.data.entries()) most = Math.max(most, Math.abs(value - (picture.detector.map.probability[at] ?? Infinity)));
      expect(most).toBeLessThan(RUNTIME_PROBABILITY);
      const found = boxes({ ...picture.detector.map, probability: map.data }, picture.width, picture.height);
      expect(found).toHaveLength(picture.quads.length);
      for (const [at, quad] of found.entries()) expect(farthest(quad, picture.quads[at] ?? [])).toBeLessThanOrEqual(WORD_PIXELS);
    });

    test("the whole reading: the same words, their boxes within one pixel", async () => {
      expectWords(await readPicture({ detector, recognizer, chars }, pixelsOf(picture)), picture.words, WORD_PIXELS, RUNTIME_SCORES);
    });
  });

  test("the self-test passes", async () => {
    expect(await passesSelfTest((pixels) => readPicture({ detector, recognizer, chars }, pixels))).toBe(true);
  });
});
