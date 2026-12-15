// The text detector's step (docs/designs/ocr-and-images.md, section 13): the picture resized so
// each side is a multiple of 32 and normalised as PaddleOCR's detector expects, the model run, and
// its map of the probability that each pixel is text.
import { resize, roundHalfEven, type Raster } from "./crops";

/** A tensor of 32-bit floats and its shape. */
export interface Tensor {
  readonly data: Float32Array;
  readonly dims: readonly number[];
}

/** A model: one input tensor in, its first output out. */
export type Model = (input: Tensor) => Promise<Tensor>;

/** PaddleOCR 3's longest side for the detector; T42 keeps pictures under it, so it never scales one down. */
const SIDE_LIMIT = 4000;
const MEAN = [0.485, 0.456, 0.406] as const;
const DEVIATION = [0.229, 0.224, 0.225] as const;

/** The detector's input size for a picture: each side a multiple of 32, at least 32, by Python's rounding, as PaddleOCR's `int(round(...))`. */
export function detectorSize(width: number, height: number): readonly [number, number] {
  const ratio = Math.min(1, SIDE_LIMIT / Math.max(height, width));
  const side = (length: number) => Math.max(32, roundHalfEven((length * ratio) / 32) * 32);
  return [side(width), side(height)];
}

/** The detector's tensor, 1 × 3 × height × width, from the resized picture: each channel over 255, as a 32-bit float, then less its mean, over its deviation. */
export function detectorTensor(resized: Raster): Tensor {
  const { width, height } = resized;
  const plane = width * height;
  const data = new Float32Array(3 * plane);
  for (let channel = 0; channel < 3; channel++) {
    const [mean, deviation] = [MEAN[channel] ?? 0, DEVIATION[channel] ?? 1];
    for (let at = 0; at < plane; at++) data[channel * plane + at] = (Math.fround((resized.data[at * 3 + channel] ?? 0) / 255) - mean) / deviation;
  }
  return { data, dims: [1, 3, height, width] };
}

/** The detector's map for `picture`: for each pixel of the resized picture, rows top to bottom, the probability that it is text. */
export interface TextMap {
  readonly width: number;
  readonly height: number;
  readonly probability: Float32Array;
}

export async function detect(model: Model, picture: Raster): Promise<TextMap> {
  const [width, height] = detectorSize(picture.width, picture.height);
  const output = await model(detectorTensor(resize(picture, width, height)));
  if (output.data.length !== width * height) throw new Error("The text detector answered a map of another size");
  return { width, height, probability: output.data };
}
