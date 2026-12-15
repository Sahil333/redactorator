// The OCR engine (docs/designs/ocr-and-images.md, T45, "Shapes decided here"): the one seam browser
// tests replace. It is built as a file of its own, which the OCR worker imports only when the
// engine is first needed, so a test can serve a fake in its place as the browser asks for it. No
// other file imports it but by type, or the build would put it inside the worker's own file.
// Until slice S5 brings PaddleOCR, there is no engine: loading it fails with `engine-missing`.
import type { OcrEngineErrorCode } from "../model/errors";
import type { PageIndex } from "../model/geometry";
import type { OcrStamp } from "../ocr-protocol/messages";

/** A picture as the engine reads it: after T10's turn and T42's scaling, `width` by `height` pixels, four bytes each (red, green, blue, alpha). */
export interface EnginePixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** A point in an `EnginePixels`, origin top-left. */
type PixelPoint = readonly [number, number];

/** A word the engine read: its text, its four corners in the pixels it read, from the word's start, clockwise, the number of its line in the picture, and its score, 0 to 1. */
export interface EngineWord {
  readonly text: string;
  readonly quad: readonly [PixelPoint, PixelPoint, PixelPoint, PixelPoint];
  readonly line: number;
  readonly score: number;
}

export interface OcrEngine {
  readonly stamp: OcrStamp;
  /** The words in `pixels`. `picture` names the picture by its page and its place in that page's pictures (`Reading.pictures`); the fake finds its words by it. */
  read(pixels: EnginePixels, picture: { readonly page: PageIndex; readonly index: number }): Promise<EngineWord[]>;
}

/** Loads the engine and runs its self-test; rejects with an engine code. */
export function load(): Promise<OcrEngine> {
  const missing: OcrEngineErrorCode = "engine-missing";
  return Promise.reject(missing);
}
