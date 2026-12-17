// The messages between the engine core and the OCR worker (docs/designs/ocr-and-images.md,
// "Shapes decided here"). The worker holds one open document; each request carries a number its
// answer carries back, and the core drops an answer whose request it no longer waits for (T16).
import type { Brand } from "../model/brand";
import type { PageText, Picture } from "../model/document";
import type { OcrEngineErrorCode, OcrPageErrorCode } from "../model/errors";
import type { PageIndex, Quad } from "../model/geometry";
import type { DocumentId } from "../model/project";

/** Numbers each request the core sends the OCR worker, starting at 1. */
export type OcrRequestNumber = Brand<number, "OcrRequestNumber">;

export const isOcrRequestNumber = (value: unknown): value is OcrRequestNumber => typeof value === "number" && Number.isInteger(value) && value > 0;

/** What read a page: the engine's name, the SHA-256 of each of its two models, and the longest side it reads a picture at. */
export interface OcrStamp {
  readonly engine: string;
  readonly detector: string;
  readonly recognizer: string;
  readonly maxSide: number;
}

/**
 * A word OCR read on a page: its text, its box in page points, the number of its line on the page,
 * the engine's score, 0 to 1, and the edges between its letters, each a fraction of its length from
 * its start (docs/designs/ocr-and-images.md, T47).
 */
export interface PageWord {
  readonly text: string;
  readonly quad: Quad;
  readonly line: number;
  readonly score: number;
  readonly edges?: readonly number[];
}

/** How OCR ended on a page: it read it, or gave it no words, and why. */
export type ReadOutcome = "read" | { readonly failed: OcrPageErrorCode };

/** A word the layer step left out of the layer, by its page and its place in that page's words. */
export interface Unplaced {
  readonly page: PageIndex;
  readonly word: number;
}

export type OcrRequest =
  /** Opens a working copy and its pictures, in place of the document open before; loads no engine. */
  | { readonly type: "open"; readonly request: OcrRequestNumber; readonly document: DocumentId; readonly bytes: ArrayBuffer; readonly pictures: readonly (readonly Picture[])[] }
  /** Loads the engine, which runs its self-test. */
  | { readonly type: "engine"; readonly request: OcrRequestNumber }
  | { readonly type: "page"; readonly request: OcrRequestNumber; readonly document: DocumentId; readonly page: PageIndex }
  /** Writes our layer into the open document from each page's stored words (T21 to T24). Needs no engine. */
  | { readonly type: "layer"; readonly request: OcrRequestNumber; readonly document: DocumentId; readonly pages: readonly (readonly PageWord[])[] }
  | { readonly type: "close"; readonly document: DocumentId };

export type OcrReply =
  /** The worker listens: it says so once MuPDF has loaded, and a request sent before then would be lost. */
  | { readonly type: "ready" }
  | { readonly type: "opened"; readonly request: OcrRequestNumber }
  | { readonly type: "engineReady"; readonly request: OcrRequestNumber; readonly stamp: OcrStamp }
  | { readonly type: "engineFailed"; readonly request: OcrRequestNumber; readonly code: OcrEngineErrorCode }
  | { readonly type: "words"; readonly request: OcrRequestNumber; readonly words: readonly PageWord[]; readonly outcome: ReadOutcome }
  /** The working copy with our layer, every page's text, and the words left out of the layer. */
  | { readonly type: "layered"; readonly request: OcrRequestNumber; readonly bytes: ArrayBuffer; readonly texts: readonly PageText[]; readonly unplaced: readonly Unplaced[] }
  | { readonly type: "layerFailed"; readonly request: OcrRequestNumber };
