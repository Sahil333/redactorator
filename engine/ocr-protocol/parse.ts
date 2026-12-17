import { ocrEngineErrorCodes, ocrPageErrorCodes } from "../model/errors";
import { isPageIndex, optionalEdges, parseQuad } from "../model/geometry";
import { isName, isOffset, isPositiveNumber, isRecord, isText, parseAll } from "../model/guards";
import { optionalPictures, parsePageText } from "../model/parse";
import { isDocumentId, type DocumentId } from "../model/project";
import { isOcrRequestNumber, type OcrReply, type OcrRequestNumber, type OcrRequest, type OcrStamp, type PageWord, type ReadOutcome, type Unplaced } from "./messages";

const isScore = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

export function parsePageWord(value: unknown): PageWord | undefined {
  if (!isRecord(value) || !isName(value.text) || !isOffset(value.line) || !isScore(value.score)) return undefined;
  const quad = parseQuad(value.quad);
  const edges = optionalEdges(value.edges, [...value.text].length);
  return quad && edges && { text: value.text, quad, line: value.line, score: value.score, ...edges };
}

const parsePageWords = (value: unknown): PageWord[] | undefined => parseAll(value, parsePageWord);

export function parseStamp(value: unknown): OcrStamp | undefined {
  if (!isRecord(value)) return undefined;
  const { engine, detector, recognizer, maxSide } = value;
  return isName(engine) && isText(detector) && isText(recognizer) && isPositiveNumber(maxSide) ? { engine, detector, recognizer, maxSide } : undefined;
}

const parseFailedCode = (value: unknown) => ocrPageErrorCodes.find((code) => code === value);

function parseReadOutcome(value: unknown): ReadOutcome | undefined {
  if (value === "read") return value;
  const failed = isRecord(value) ? parseFailedCode(value.failed) : undefined;
  return failed && { failed };
}

function parseUnplaced(value: unknown): Unplaced | undefined {
  return isRecord(value) && isPageIndex(value.page) && isOffset(value.word) ? { page: value.page, word: value.word } : undefined;
}

/** A request about one document: `open`, `page` or `layer`. */
function parseDocumentRequest(data: Record<string, unknown>, request: OcrRequestNumber, document: DocumentId): OcrRequest | undefined {
  switch (data.type) {
    case "open": {
      const pictures = Array.isArray(data.pictures) ? optionalPictures(data.pictures, data.pictures.length)?.pictures : undefined;
      return pictures && data.bytes instanceof ArrayBuffer ? { type: "open", request, document, bytes: data.bytes, pictures } : undefined;
    }
    case "page":
      return isPageIndex(data.page) ? { type: "page", request, document, page: data.page } : undefined;
    case "layer": {
      const pages = parseAll(data.pages, parsePageWords);
      return pages && { type: "layer", request, document, pages };
    }
    default:
      return undefined;
  }
}

export function parseOcrRequest(data: unknown): OcrRequest | undefined {
  if (!isRecord(data)) return undefined;
  if (data.type === "close") return isDocumentId(data.document) ? { type: "close", document: data.document } : undefined;
  const { request, document } = data;
  if (!isOcrRequestNumber(request)) return undefined;
  if (data.type === "engine") return { type: "engine", request };
  return isDocumentId(document) ? parseDocumentRequest(data, request, document) : undefined;
}

export function parseOcrReply(data: unknown): OcrReply | undefined {
  if (isRecord(data) && data.type === "ready") return { type: "ready" };
  if (!isRecord(data) || !isOcrRequestNumber(data.request)) return undefined;
  const { request } = data;
  switch (data.type) {
    case "opened":
      return { type: "opened", request };
    case "engineReady": {
      const stamp = parseStamp(data.stamp);
      return stamp && { type: "engineReady", request, stamp };
    }
    case "engineFailed": {
      const code = ocrEngineErrorCodes.find((known) => known === data.code);
      return code && { type: "engineFailed", request, code };
    }
    case "words": {
      const words = parsePageWords(data.words);
      const outcome = parseReadOutcome(data.outcome);
      return words && outcome && { type: "words", request, words, outcome };
    }
    case "layered": {
      const texts = parseAll(data.texts, parsePageText);
      const unplaced = parseAll(data.unplaced, parseUnplaced);
      return texts && unplaced && data.bytes instanceof ArrayBuffer ? { type: "layered", request, bytes: data.bytes, texts, unplaced } : undefined;
    }
    case "layerFailed":
      return { type: "layerFailed", request };
    default:
      return undefined;
  }
}
