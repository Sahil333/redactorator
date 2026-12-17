// A picture's words (docs/designs/ocr-and-images.md, section 13, "Shapes decided here"): the
// detector's boxes, each cut out and read by the recognizer, and each word of a line placed along
// its box, as P3's `EngineWord`. The two models are handed in, so the steps run with recorded
// outputs as well as on ONNX Runtime.
import type { EnginePixels, EngineWord } from "../ocrEngine";
import { boxes } from "./boxes";
import { crop, project, rasterOf, type Corners, type Crop, type Point } from "./crops";
import { detect, type Model } from "./detector";
import { recognize, type Line } from "./recognizer";

/** The two models and the recognizer's classes, blank first and space last. */
export interface Paddle {
  readonly detector: Model;
  readonly recognizer: Model;
  readonly chars: readonly string[];
}

/** The recognizer's classes from its dictionary, one character a line, as PaddleOCR's CTC decoder makes them: CTC's blank first, a space last. */
export const charsOf = (dictionary: string): readonly string[] => ["<blank>", ...dictionary.split("\n").slice(0, -1), " "];

/**
 * A word's corners in its line's straightened box, `width` by `height`, from the word's start,
 * clockwise, its edges `from` and `to` fractions of the line's length. The spike's worker measured
 * along the box's top edge and drew every word upright; in a turned crop the line runs down the
 * box, its letters' tops to the right.
 */
function wordCorners(from: number, to: number, [width, height]: Crop["box"], turned: boolean): Corners {
  if (turned) {
    return [
      [width, from * height],
      [width, to * height],
      [0, to * height],
      [0, from * height],
    ];
  }
  return [
    [from * width, 0],
    [to * width, 0],
    [to * width, height],
    [from * width, height],
  ];
}

/** The lines' words in the picture's pixels; a line's number is its place among the lines that read some text. */
export function wordsOf(crops: readonly Crop[], lines: readonly Line[]): EngineWord[] {
  const words: EngineWord[] = [];
  let line = 0;
  for (const [index, read] of lines.entries()) {
    const cropped = crops[index];
    if (read.text === "" || cropped === undefined) continue;
    for (const [text, from, to, edges] of read.spans) {
      const [a, b, c, d] = wordCorners(from, to, cropped.box, cropped.turned).map((point): Point => project(cropped.back, point));
      if (a !== undefined && b !== undefined && c !== undefined && d !== undefined) words.push({ text, quad: [a, b, c, d], line, score: read.score, ...(edges && { edges }) });
    }
    line++;
  }
  return words;
}

/** The words PaddleOCR reads in `pixels`. */
export async function readPicture({ detector, recognizer, chars }: Paddle, pixels: EnginePixels): Promise<EngineWord[]> {
  const picture = rasterOf(pixels);
  const found = boxes(await detect(detector, picture), picture.width, picture.height);
  const crops = found.map((corners) => crop(picture, corners));
  return wordsOf(crops, await recognize(recognizer, crops.map(({ image }) => image), chars));
}
