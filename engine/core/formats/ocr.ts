// The stored words (docs/designs/ocr-and-images.md, T18 and "Shapes decided here"): what OCR read
// on one page of a document, a file a page, and the mark that an engine is being loaded. They are
// data of record: nothing but a reading makes them, so each is checked whole when it is read.
import { ocrPageErrorCodes, type OcrPageErrorCode } from "../../model/errors";
import { isRecord, parseAll } from "../../model/guards";
import { parsePageWord, parseStamp } from "../../ocr-protocol/parse";
import type { OcrStamp, PageWord } from "../../ocr-protocol/messages";
import { oneOf, versioned } from "./project";

const PAGE_FORMAT = "redactorator-ocr-page";
const PAGE_VERSION = 1;
const LOADING_FORMAT = "redactorator-ocr-loading";
const LOADING_VERSION = 1;

/** Which try at a page, or at loading the engine, is under way; a third is never made (T15). */
export type Attempt = 1 | 2;

/**
 * What became of a page: `none`, not read, with no notice, as when OCR was turned off first; under
 * way on its first or second try; read; or given no words, and why. All but `progress` are final.
 */
export type PageOutcome = "none" | { readonly progress: Attempt } | "read" | { readonly failed: OcrPageErrorCode };

/** A word as stored: as OCR read it, and whether the layer step left it out of the layer (T24). */
export type StoredWord = PageWord & { readonly unplaced?: true };

/** One page's file: the engine that answered for it, once one has, its outcome and its words. */
export interface OcrPage {
  readonly stamp?: OcrStamp;
  readonly outcome: PageOutcome;
  readonly words: readonly StoredWord[];
}

export const isFinal = (outcome: PageOutcome): boolean => typeof outcome === "string" || "failed" in outcome;

const isAttempt = (value: unknown): value is Attempt => value === 1 || value === 2;

function parseOutcome(value: unknown): PageOutcome | undefined {
  if (value === "none" || value === "read") return value;
  if (!isRecord(value)) return undefined;
  if (isAttempt(value.progress)) return { progress: value.progress };
  const failed = oneOf(ocrPageErrorCodes, value.failed);
  return failed && { failed };
}

function parseStoredWord(value: unknown): StoredWord | undefined {
  const word = parsePageWord(value);
  if (word === undefined || !isRecord(value) || (value.unplaced !== undefined && value.unplaced !== true)) return undefined;
  return value.unplaced === true ? { ...word, unplaced: true } : word;
}

/** A page's file, or undefined when it is damaged or from a newer build: such a page counts as one with no file. */
export function parseOcrPage(text: string): OcrPage | undefined {
  const stored = versioned(text, PAGE_FORMAT, PAGE_VERSION);
  if (typeof stored === "string") return undefined;
  const { data } = stored;
  const outcome = parseOutcome(data.outcome);
  const words = parseAll(data.words, parseStoredWord);
  const stamp = data.stamp === undefined ? undefined : parseStamp(data.stamp);
  if (outcome === undefined || words === undefined || (data.stamp !== undefined && stamp === undefined)) return undefined;
  return { ...(stamp && { stamp }), outcome, words };
}

export const ocrPageJson = (page: OcrPage): string => JSON.stringify({ format: PAGE_FORMAT, version: PAGE_VERSION, ...page });

/** The attempt the loading mark records, or undefined when the file is damaged or from a newer build. */
export function parseLoading(text: string): Attempt | undefined {
  const stored = versioned(text, LOADING_FORMAT, LOADING_VERSION);
  return typeof stored === "string" || !isAttempt(stored.data.attempt) ? undefined : stored.data.attempt;
}

export const loadingJson = (attempt: Attempt): string => JSON.stringify({ format: LOADING_FORMAT, version: LOADING_VERSION, attempt });

/** `page` with exactly the words at `unplaced` marked as left out of the layer; the same object when none changes. */
export function withUnplaced(page: OcrPage, unplaced: ReadonlySet<number>): OcrPage {
  const changed = page.words.some((word, at) => (word.unplaced === true) !== unplaced.has(at));
  if (!changed) return page;
  const words = page.words.map(({ unplaced: _was, ...word }, at): StoredWord => (unplaced.has(at) ? { ...word, unplaced: true } : word));
  return { ...page, words };
}
