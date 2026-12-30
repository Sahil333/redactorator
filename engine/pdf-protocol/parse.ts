import { parseCheckReport, parsePlace } from "../model/check";
import { imageFormats, isReaderTag, type Pixels, type Source } from "../model/document";
import { isPageIndex, parseBox } from "../model/geometry";
import { isOffset, isPositiveNumber, isRecord, isText, parseAll } from "../model/guards";
import type { RestoreRecord } from "../model/restore";
import { isStandIn } from "../model/standIns";
import { optionalOcrWords, parseAppearance, parseDocumentModel, parseEdit, parsePageText, parseReading, parseRemovalKind, parseWrittenStandIn } from "../model/parse";
import {
  engineErrorCodes,
  isAttemptNumber,
  isFileNumber,
  isMatchNumber,
  isPreparationNumber,
  triedAnswers,
  type DocumentFound,
  type FileNumber,
  type PdfError,
  type PdfReply,
  type PdfRequest,
} from "./messages";

const isSource = (value: unknown): value is Source => value === "original" || value === "output";

function parsePrepareRequest({ preparation, bytes }: Record<string, unknown>): PdfRequest | undefined {
  return isPreparationNumber(preparation) && bytes instanceof ArrayBuffer ? { type: "prepare", preparation, bytes } : undefined;
}

function parseWrapRequest({ preparation, image }: Record<string, unknown>): PdfRequest | undefined {
  const pixels = parsePixels(image);
  return isPreparationNumber(preparation) && pixels ? { type: "wrap", preparation, image: pixels } : undefined;
}

function parseMatchRequest({ match, keys, documents }: Record<string, unknown>): PdfRequest | undefined {
  const parsedKeys = parseAll(keys, (key) => (isText(key) ? key : undefined));
  const parsedDocuments = parseAll(documents, (pages) => parseAll(pages, (chars) => parseAll(chars, (c) => (isText(c) ? c : undefined))));
  return isMatchNumber(match) && parsedKeys && parsedDocuments
    ? { type: "match", match, keys: parsedKeys, documents: parsedDocuments }
    : undefined;
}

function parseTryRequest({ attempt, bytes, password }: Record<string, unknown>): PdfRequest | undefined {
  if (!isAttemptNumber(attempt) || !(bytes instanceof ArrayBuffer)) return undefined;
  if (password === undefined) return { type: "tryPassword", attempt, bytes };
  return isText(password) ? { type: "tryPassword", attempt, bytes, password } : undefined;
}

function parseUnlockRequest({ attempt, bytes, password }: Record<string, unknown>): PdfRequest | undefined {
  return isAttemptNumber(attempt) && bytes instanceof ArrayBuffer && isText(password) ? { type: "unlock", attempt, bytes, password } : undefined;
}

/** A request that names no file: a preparation, a wrap, one about a password or a match. */
const fileless: ReadonlyMap<unknown, (data: Record<string, unknown>) => PdfRequest | undefined> = new Map([
  ["prepare", parsePrepareRequest],
  ["wrap", parseWrapRequest],
  ["tryPassword", parseTryRequest],
  ["unlock", parseUnlockRequest],
  ["match", parseMatchRequest],
]);

export function parsePdfRequest(data: unknown): PdfRequest | undefined {
  if (!isRecord(data)) return undefined;
  const parse = fileless.get(data.type);
  if (parse !== undefined) return parse(data);
  if (!isFileNumber(data.file)) return undefined;
  const { file } = data;
  switch (data.type) {
    case "open": {
      // A page's ranges are checked against its text where they are used, so here only for their shape.
      const ocr = parseAll(data.ocr, (page) => optionalOcrWords(page, Number.MAX_SAFE_INTEGER)?.ocrWords);
      return data.bytes instanceof ArrayBuffer && ocr ? { type: "open", file, bytes: data.bytes, ocr } : undefined;
    }
    case "render":
      return isSource(data.source) && isPageIndex(data.page) && isPositiveNumber(data.scale)
        ? { type: "render", file, source: data.source, page: data.page, scale: data.scale }
        : undefined;
    case "text":
      return isPageIndex(data.page) ? { type: "text", file, page: data.page } : undefined;
    default:
      return parseOutputRequest(data, file);
  }
}

/** A request for the open document's output: one written and checked now, or one kept from before. */
function parseOutputRequest(data: Record<string, unknown>, file: FileNumber): PdfRequest | undefined {
  switch (data.type) {
    case "apply": {
      const edits = parseAll(data.edits, parseEdit);
      const appearance = parseAppearance(data.appearance);
      const { hadLayer } = data;
      return edits && appearance && typeof hadLayer === "boolean" ? { type: "apply", file, edits, appearance, hadLayer } : undefined;
    }
    case "show":
      return data.bytes instanceof ArrayBuffer ? { type: "show", file, bytes: data.bytes } : undefined;
    case "encode": {
      const format = imageFormats.find((each) => each === data.format);
      return format && { type: "encode", file, format };
    }
    case "cutProfile":
      return data.bytes instanceof ArrayBuffer ? { type: "cutProfile", file, bytes: data.bytes } : undefined;
    default:
      return parseRestoreRequest(data, file);
  }
}

const parseRecord = (value: unknown): RestoreRecord | undefined =>
  isRecord(value) && isStandIn(value.standIn) && isText(value.text) ? { standIn: value.standIn, text: value.text } : undefined;

/** A request of restore into a PDF, which only the restore worker is sent. */
function parseRestoreRequest(data: Record<string, unknown>, file: FileNumber): PdfRequest | undefined {
  switch (data.type) {
    case "restore": {
      const records = parseAll(data.records, parseRecord);
      return records && data.bytes instanceof ArrayBuffer ? { type: "restore", file, bytes: data.bytes, records } : undefined;
    }
    case "restorePage":
      return isPageIndex(data.page) && isPositiveNumber(data.scale) ? { type: "restorePage", file, page: data.page, scale: data.scale } : undefined;
    case "restoreClose":
      return { type: "restoreClose", file };
    default:
      return undefined;
  }
}

function parseFound(value: unknown): DocumentFound | undefined {
  if (!isRecord(value)) return undefined;
  const { document, key, page, start, end } = value;
  return isOffset(document) && isOffset(key) && isPageIndex(page) && isOffset(start) && isOffset(end) && start < end
    ? { document, key, page, start, end }
    : undefined;
}

function parseEngineError(value: unknown): PdfError | undefined {
  if (!isRecord(value) || (value.message !== undefined && typeof value.message !== "string")) return undefined;
  const code = engineErrorCodes.find((known) => known === value.code);
  const data = value.data === undefined ? undefined : parsePlace(value.data);
  const { hadVersions } = value;
  if (code === undefined || (value.data !== undefined && data === undefined) || (hadVersions !== undefined && typeof hadVersions !== "boolean")) return undefined;
  return { code, ...(value.message === undefined ? {} : { message: value.message }), ...(data === undefined ? {} : { data }), ...(hadVersions === undefined ? {} : { hadVersions }) };
}

const isPixelCount = (value: unknown): value is number => isPositiveNumber(value) && Number.isInteger(value);

const isRgba = (value: unknown): value is Uint8ClampedArray<ArrayBuffer> =>
  value instanceof Uint8ClampedArray && value.buffer instanceof ArrayBuffer;

function parsePixels(value: unknown): Pixels | undefined {
  if (!isRecord(value)) return undefined;
  const { width, height, rgba } = value;
  return isPixelCount(width) && isPixelCount(height) && isRgba(rgba) && rgba.length === width * height * 4
    ? { width, height, rgba }
    : undefined;
}

/** A reply about one open file: everything but `ready` and `error`. */
function parseFileMessage(data: Record<string, unknown>, file: FileNumber): PdfReply | undefined {
  switch (data.type) {
    case "opened": {
      const document = parseDocumentModel(data.document);
      return document && { type: "opened", file, document };
    }
    case "rendered": {
      const image = parsePixels(data.image);
      return image && isSource(data.source) && isPageIndex(data.page)
        ? { type: "rendered", file, source: data.source, page: data.page, image }
        : undefined;
    }
    case "text": {
      const text = parsePageText(data.text);
      return text && isPageIndex(data.page) ? { type: "text", file, page: data.page, text } : undefined;
    }
    case "applied": {
      const output = parseDocumentModel(data.output);
      const written = parseAll(data.written, parseWrittenStandIn);
      const warnings = parseCheckReport(data.warnings);
      return output && written && warnings && data.bytes instanceof ArrayBuffer
        ? { type: "applied", file, bytes: data.bytes, output, written, warnings }
        : undefined;
    }
    case "shown":
      return { type: "shown", file };
    default:
      return parseImageMessage(data, file);
  }
}

/** The answers that make an image file's cleaned file: `encoded` and `cut`. */
function parseImageMessage(data: Record<string, unknown>, file: FileNumber): PdfReply | undefined {
  if (data.type === "cut") return data.bytes instanceof ArrayBuffer ? { type: "cut", file, bytes: data.bytes } : undefined;
  if (data.type !== "encoded") return parseRestoredMessage(data, file);
  const image = parsePixels(data.image);
  const before = data.before === undefined ? undefined : parsePixels(data.before);
  const { bytes } = data;
  if (image === undefined || (bytes !== undefined && !(bytes instanceof ArrayBuffer)) || (data.before !== undefined && before === undefined)) return undefined;
  return { type: "encoded", file, image, ...(bytes !== undefined && { bytes }), ...(before !== undefined && { before }) };
}

/** The restore worker's answer to a restore. */
function parseRestoredMessage(data: Record<string, unknown>, file: FileNumber): PdfReply | undefined {
  if (data.type !== "restored") return undefined;
  const pages = parseDocumentModel(data.pages);
  return pages && isOffset(data.count) && data.bytes instanceof ArrayBuffer ? { type: "restored", file, bytes: data.bytes, pages, count: data.count } : undefined;
}

/** An answer to a preparation: `prepared` or `refused`. */
function parsePreparationMessage(data: Record<string, unknown>): PdfReply | undefined {
  const { preparation, preparedBytes } = data;
  if (!isPreparationNumber(preparation)) return undefined;
  if (data.type === "prepared") {
    const reading = parseReading(data.reading);
    const removed = parseAll(data.removed, parseRemovalKind);
    return reading && removed && preparedBytes instanceof ArrayBuffer ? { type: "prepared", preparation, preparedBytes, reading, removed } : undefined;
  }
  const error = parseEngineError(data.error);
  return error && { type: "refused", preparation, error };
}

/** The answer to a request about a file's password: `tried`, `unlocked` or `not-unlocked`. */
function parsePasswordMessage({ type, attempt, answer, bytes, error }: Record<string, unknown>): PdfReply | undefined {
  if (!isAttemptNumber(attempt)) return undefined;
  if (type === "unlocked") return bytes instanceof ArrayBuffer ? { type, attempt, bytes } : undefined;
  if (type === "tried") {
    const known = triedAnswers.find((each) => each === answer);
    return known && { type, attempt, answer: known };
  }
  const why = parseEngineError(error);
  return why && { type: "not-unlocked", attempt, error: why };
}

/** A reply that names no file it is about: `ready`, `matched`, or an `error`, which may name one. */
function parseEngineMessage(data: Record<string, unknown>): PdfReply | undefined {
  const { file } = data;
  switch (data.type) {
    case "ready":
      return isReaderTag(data.readerTag) ? { type: "ready", readerTag: data.readerTag } : undefined;
    case "matched": {
      const found = parseAll(data.found, parseFound);
      return found && isMatchNumber(data.match) ? { type: "matched", match: data.match, found } : undefined;
    }
    default: {
      const error = parseEngineError(data.error);
      return error && (file === undefined || isFileNumber(file)) ? { type: "error", file, error } : undefined;
    }
  }
}

export function parsePdfReply(data: unknown): PdfReply | undefined {
  if (!isRecord(data)) return undefined;
  if (data.type === "ready" || data.type === "matched" || data.type === "error") return parseEngineMessage(data);
  if (data.type === "tried" || data.type === "unlocked" || data.type === "not-unlocked") return parsePasswordMessage(data);
  if (data.type === "prepared" || data.type === "refused") return parsePreparationMessage(data);
  return isFileNumber(data.file) ? parseFileMessage(data, data.file) : undefined;
}
