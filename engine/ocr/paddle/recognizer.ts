// The text recognizer's step (docs/designs/ocr-and-images.md, section 13): the lines' crops in
// batches, as PaddleOCR batches them, each crop resized to 48 pixels high and normalised; the model
// run; and each crop's characters read off its output by CTC's greedy rule, with the time step at
// which each was read, which places each word along the line.
import { resize, type Raster } from "./crops";
import type { Model, Tensor } from "./detector";

const HEIGHT = 48;
/** A batch is at least this many times as wide as high: PaddleOCR's 320 by 48. */
const MIN_RATIO = 320 / 48;
const BATCH = 6;
/** Class 0 of the recognizer's output is CTC's blank. */
const BLANK = 0;

/** A batch: its crops' places in the list, its width, and each crop resized to its height. */
export interface Batch {
  readonly crops: readonly number[];
  readonly width: number;
  readonly resized: readonly Raster[];
}

const ratio = (image: Raster) => image.width / image.height;

/** The crops in batches of six, narrowest first, as PaddleOCR orders them; the sort is stable. */
export function batches(crops: readonly Raster[]): Batch[] {
  const ratios = crops.map(ratio);
  const order = crops.map((_, index) => index).toSorted((a, b) => (ratios[a] ?? 0) - (ratios[b] ?? 0));
  const out: Batch[] = [];
  for (let start = 0; start < order.length; start += BATCH) {
    const indices = order.slice(start, start + BATCH);
    const images = indices.flatMap((index) => crops[index] ?? []);
    const width = Math.ceil(HEIGHT * Math.max(...images.map(ratio), MIN_RATIO));
    out.push({ crops: indices, width, resized: images.map((image) => resize(image, Math.min(width, Math.ceil((HEIGHT * image.width) / image.height)), HEIGHT)) });
  }
  return out;
}

/** The batch's tensor, n × 3 × 48 × width: each channel over 255, less a half, over a half, in 32-bit floats as NumPy computes them; zero past each crop's width. */
export function recognizerTensor({ resized, width }: Batch): Tensor {
  const plane = HEIGHT * width;
  const data = new Float32Array(resized.length * 3 * plane);
  for (const [item, image] of resized.entries()) {
    for (let channel = 0; channel < 3; channel++) {
      const base = (item * 3 + channel) * plane;
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < image.width; x++) {
          const scaled = Math.fround((image.data[(y * image.width + x) * 3 + channel] ?? 0) / 255);
          data[base + y * width + x] = Math.fround(Math.fround(scaled - 0.5) / 0.5);
        }
      }
    }
  }
  return { data, dims: [resized.length, 3, HEIGHT, width] };
}

/** For each crop of a batch, each time step's most likely class, the first on a tie, and its probability. */
export interface Steps {
  readonly best: Uint16Array<ArrayBuffer>;
  readonly probability: Float32Array<ArrayBuffer>;
}

/** The most likely class at each time step of the recognizer's output, n × steps × classes, for each of its n crops. */
function stepMaxima({ data, dims }: Tensor, classes: number): Steps[] {
  const [count = 0, steps = 0, size = 0] = dims;
  if (dims.length !== 3 || size !== classes) throw new Error("The text recognizer answered another number of classes than its characters");
  return Array.from({ length: count }, (_, item) => {
    const best = new Uint16Array(steps);
    const probability = new Float32Array(steps);
    for (let step = 0; step < steps; step++) {
      const at = (item * steps + step) * size;
      let top = 0;
      for (let c = 1; c < size; c++) if ((data[at + c] ?? 0) > (data[at + top] ?? 0)) top = c;
      best[step] = top;
      probability[step] = data[at + top] ?? 0;
    }
    return { best, probability };
  });
}

/** A word of a line: its text and its left and right edges, each a fraction of the crop's width. */
export type Span = readonly [string, number, number];

/** What a crop reads: its text, its score, and its words. */
export interface Line {
  readonly text: string;
  readonly score: number;
  readonly spans: readonly Span[];
}

/**
 * A crop's line from its steps: each step's class kept when it is no blank and no repeat of the
 * step before; the score the mean probability of the characters kept; each word's edges from the
 * steps of its first and last character, half a step out on the left and a step and a half on the
 * right, over `used`, the width the crop takes in a batch `width` wide.
 */
export function decode({ best, probability }: Steps, chars: readonly string[], width: number, used: number): Line {
  const read: { readonly char: string; readonly step: number }[] = [];
  let scores = 0;
  let previous = BLANK;
  for (const [step, c] of best.entries()) {
    if (c !== BLANK && c !== previous) {
      read.push({ char: chars[c] ?? "", step });
      scores += probability[step] ?? 0;
    }
    previous = c;
  }
  const step = width / best.length;
  const spans: Span[] = [];
  let word: { text: string; first: number; last: number } | undefined;
  for (const { char, step: at } of [...read, { char: " ", step: 0 }]) {
    if (char !== " ") {
      word = word === undefined ? { text: char, first: at, last: at } : { text: word.text + char, first: word.first, last: at };
      continue;
    }
    if (word !== undefined) spans.push([word.text, Math.max(0, ((word.first - 0.5) * step) / used), Math.min(1, ((word.last + 1.5) * step) / used)]);
    word = undefined;
  }
  return { text: read.map(({ char }) => char).join("").trim(), score: read.length === 0 ? 0 : scores / read.length, spans };
}

/** Each crop's line, in the crops' order. */
export async function recognize(model: Model, crops: readonly Raster[], chars: readonly string[]): Promise<Line[]> {
  const lines: Line[] = [];
  for (const batch of batches(crops)) {
    const steps = stepMaxima(await model(recognizerTensor(batch)), chars.length);
    for (const [item, crop] of batch.crops.entries()) {
      const at = steps[item];
      const image = batch.resized[item];
      if (at === undefined || image === undefined) throw new Error("The text recognizer answered fewer crops than it was given");
      lines[crop] = decode(at, chars, batch.width, image.width);
    }
  }
  return lines;
}
