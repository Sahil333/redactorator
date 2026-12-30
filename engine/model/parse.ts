import {
  removalKinds,
  type Appearance,
  type DocumentModel,
  type Edit,
  type EntryLook,
  type OcrRange,
  type PageChar,
  type PageModel,
  type PageText,
  type Picture,
  type PlacedImage,
  type QuoteMarks,
  type Reading,
  type RemovalKind,
  type SheetSize,
  type StretchPart,
  type WrittenStandIn,
} from "./document";
import { isMatrix, isPageIndex, isPoints, optionalEdges, parseBox, parseQuad } from "./geometry";
import { isName, isOffset, isPositiveNumber, isRecord, parseAll } from "./guards";
import { isStandIn } from "./standIns";

const isColour = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

function parseStretchPart(value: unknown): StretchPart | undefined {
  if (!isRecord(value) || !isPageIndex(value.page)) return undefined;
  const { page, start, end, text } = value;
  return isOffset(start) && isOffset(end) && start < end && isName(text) ? { page, start, end, text } : undefined;
}

/** A `standIn` edit: a stand-in in its form and at least one part, each a range with text, one for each page. */
function parseStandInEdit(value: Record<string, unknown>): Edit | undefined {
  const parts = parseAll(value.parts, parseStretchPart) ?? [];
  const [first, ...rest] = parts;
  return isStandIn(value.standIn) && first !== undefined && new Set(parts.map((part) => part.page)).size === parts.length ? { kind: "standIn", standIn: value.standIn, parts: [first, ...rest] } : undefined;
}

export function parseEdit(value: unknown): Edit | undefined {
  if (isRecord(value) && value.kind === "standIn") return parseStandInEdit(value);
  if (!isRecord(value) || !isPageIndex(value.page) || typeof value.label !== "string") return undefined;
  const { page, label } = value;
  if (value.kind === "text" && isOffset(value.start) && isOffset(value.end) && value.start < value.end && typeof value.text === "string") {
    return { kind: "text", page, start: value.start, end: value.end, text: value.text, label };
  }
  const box = value.kind === "box" ? parseBox(value.box) : undefined;
  return box && { kind: "box", page, box, label };
}

export function parseWrittenStandIn(value: unknown): WrittenStandIn | undefined {
  if (!isRecord(value) || !isPageIndex(value.page) || !isStandIn(value.standIn)) return undefined;
  const box = parseBox(value.box);
  return box && { page: value.page, box, standIn: value.standIn };
}

export function parseAppearance(value: unknown): Appearance | undefined {
  if (!isRecord(value) || !isColour(value.colour) || typeof value.label !== "boolean") return undefined;
  return { colour: value.colour, label: value.label };
}

function parsePageModel(value: unknown): PageModel | undefined {
  if (!isRecord(value)) return undefined;
  const { index, width, height } = value;
  if (!isPageIndex(index) || !isPoints(width) || !isPoints(height) || width <= 0 || height <= 0) return undefined;
  return { index, width, height };
}

export function parseDocumentModel(value: unknown): DocumentModel | undefined {
  const pages = isRecord(value) ? parseAll(value.pages, parsePageModel) : undefined;
  const [first, ...rest] = pages ?? [];
  return first && { pages: [first, ...rest] };
}

function parsePageChar(value: unknown): PageChar | undefined {
  if (!isRecord(value) || typeof value.c !== "string") return undefined;
  if (value.c === "\n") return value.box === undefined ? { c: "\n", box: undefined } : undefined;
  const box = parseBox(value.box);
  return box && { c: value.c, box };
}

/** A word's range in a page's text of `length` characters, and its quad. */
function parseOcrRange(value: unknown, length: number): OcrRange | undefined {
  if (!isRecord(value) || !isOffset(value.start) || !isOffset(value.end)) return undefined;
  const { start, end } = value;
  const quad = parseQuad(value.quad);
  const edges = optionalEdges(value.edges, end - start);
  return quad && edges && start < end && end <= length ? { start, end, quad, ...edges } : undefined;
}

/** A page text's OCR ranges, absent or each within its characters; undefined when one is not. */
export function optionalOcrWords(value: unknown, length: number): { readonly ocrWords?: readonly OcrRange[] } | undefined {
  if (value === undefined) return {};
  const ocrWords = parseAll(value, (range) => parseOcrRange(range, length));
  return ocrWords && { ocrWords };
}

function parseQuoteMarks(value: unknown, length: number): QuoteMarks | undefined {
  if (!isRecord(value) || !isOffset(value.start) || value.start > length || !isName(value.text)) return undefined;
  const box = parseBox(value.box);
  return box && { start: value.start, text: value.text, box };
}

function parseSheetSize(value: unknown): SheetSize | undefined {
  if (!isRecord(value)) return undefined;
  const { width, height } = value;
  return isPoints(width) && isPoints(height) && width > 0 && height > 0 ? { width, height } : undefined;
}

/** How a text document's sheet of `length` entries is laid out, all of it absent on a PDF's page; undefined when a part is not what it should be. */
export function optionalSheet({ wraps, quotes, gaps, looks, size }: Record<string, unknown>, length: number): Pick<PageText, "wraps" | "quotes" | "gaps" | "looks" | "size"> | undefined {
  if (size === undefined) return wraps === undefined && quotes === undefined && gaps === undefined && looks === undefined ? {} : undefined;
  const parseEntry = (at: unknown) => (isOffset(at) && at < length ? at : undefined);
  const parseLook = (look: unknown): EntryLook | undefined => (isRecord(look) && isOffset(look.at) && look.at < length && isName(look.text) ? { at: look.at, text: look.text } : undefined);
  const sheet = {
    wraps: parseAll(wraps, parseEntry),
    quotes: parseAll(quotes, (marks) => parseQuoteMarks(marks, length)),
    gaps: parseAll(gaps, parseEntry),
    looks: parseAll(looks, parseLook),
    size: parseSheetSize(size),
  };
  return sheet.wraps && sheet.quotes && sheet.gaps && sheet.looks && sheet.size && { wraps: sheet.wraps, quotes: sheet.quotes, gaps: sheet.gaps, looks: sheet.looks, size: sheet.size };
}

export function parsePageText(value: unknown): PageText | undefined {
  if (!isRecord(value)) return undefined;
  const chars = parseAll(value.chars, parsePageChar);
  const words = chars && optionalOcrWords(value.ocrWords, chars.length);
  return chars && words && { chars, ...words };
}

export const isFingerprint = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{16}$/.test(value);

export function parsePlacedImage(value: unknown): PlacedImage | undefined {
  if (!isRecord(value)) return undefined;
  const { page, matrix, aspect, fingerprint } = value;
  return isPageIndex(page) && isMatrix(matrix) && isPositiveNumber(aspect) && isFingerprint(fingerprint)
    ? { page, matrix, aspect, fingerprint }
    : undefined;
}

const isPixelSide = (value: unknown): value is number => isPositiveNumber(value) && Number.isInteger(value);

function parsePicture(value: unknown): Picture | undefined {
  if (!isRecord(value)) return undefined;
  const { key, place, width, height } = value;
  return isName(key) && isMatrix(place) && isPixelSide(width) && isPixelSide(height) ? { key, place, width, height } : undefined;
}

/** Each page's pictures, absent or one list for each of `pages` pages; undefined when it is neither. */
export function optionalPictures(value: unknown, pages: number): { readonly pictures?: readonly (readonly Picture[])[] } | undefined {
  if (value === undefined) return {};
  const pictures = parseAll(value, (page) => parseAll(page, parsePicture));
  return pictures?.length === pages ? { pictures } : undefined;
}

export function parseReading(value: unknown): Reading | undefined {
  if (!isRecord(value)) return undefined;
  const texts = parseAll(value.texts, parsePageText) ?? [];
  const [first, ...rest] = texts;
  const images = parseAll(value.images, parsePlacedImage);
  const pictures = optionalPictures(value.pictures, texts.length);
  return first && images && pictures && { texts: [first, ...rest], images, ...pictures };
}

export const parseRemovalKind = (value: unknown): RemovalKind | undefined => removalKinds.find((kind) => kind === value);
