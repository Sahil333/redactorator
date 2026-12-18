import type * as mupdf from "mupdf";
import type { PageChar, PageText } from "../model/document";
import { isPageIndex, type Box, type PageIndex } from "../model/geometry";
import { bounds, readingOrder } from "../model/pageText";
import type { FileNumber } from "../pdf-protocol/messages";
import { around, bodyOf, quadCorners, type Point } from "./geometry";
import { fail, post } from "./messages";
import { READING_OPTIONS } from "./readingOptions";
import { current } from "./state";

/**
 * Where a character is drawn: its baseline's start, its font size along its line without the
 * text's horizontal scaling (the size a text written there with no scaling takes), and the unit
 * vector its line runs along, all in page space.
 */
export interface CharPlace {
  readonly origin: Point;
  readonly size: number;
  readonly direction: Point;
}

/**
 * MuPDF gives a character's size as the square root of its text matrix's area, so horizontal
 * scaling shrinks it. Its box is its advance at the scaled width; with a uniform text matrix, the
 * size along the line without scaling is then size² × advance / box width.
 */
function unscaledSize(c: string, font: mupdf.Font, size: number, quad: mupdf.Quad): number {
  try {
    const advance = font.advanceGlyph(font.encodeCharacter(c));
    const width = Math.hypot(quad[6] - quad[4], quad[7] - quad[5]);
    const unscaled = (size * size * advance) / width;
    return advance > 0 && width > 0 && Number.isFinite(unscaled) ? unscaled : size;
  } catch {
    return size;
  }
}

/** A letter in reading order: its box, its ink band (see `PageGlyph.body`), and where it is drawn. */
interface Letter {
  readonly c: string;
  readonly box: Box;
  readonly body: Box;
  readonly place: CharPlace;
}

interface Run<T> {
  readonly box: Box;
  readonly items: readonly T[];
}

const run = <T extends { readonly box: Box }>([first, ...rest]: readonly [T, ...T[]]): Run<T> => ({
  box: bounds([first.box, ...rest.map((item) => item.box)]),
  items: [first, ...rest],
});

const LINE_END_CHAR: Extract<PageChar, { box: undefined }> = { c: "\n", box: undefined };
const LINE_END = { ...LINE_END_CHAR, body: undefined, place: undefined } as const;

/**
 * The page's characters, blocks and lines in reading order (see `PageChar` for the offset
 * rule); the same characters with each letter's ink band as its box; and where each is drawn, at
 * the same offsets, undefined at a line or block end.
 */
export function readText(page: mupdf.Page): { readonly text: PageText; readonly ink: PageText; readonly places: readonly (CharPlace | undefined)[] } {
  const text = page.toStructuredText(READING_OPTIONS);
  const blocks: Run<Run<Letter>>[] = [];
  let lines: Run<Letter>[] = [];
  let glyphs: Letter[] = [];
  let direction: Point = [1, 0];
  try {
    text.walk({
      beginTextBlock() {
        lines = [];
      },
      beginLine(_bbox, _wmode, along) {
        glyphs = [];
        direction = [along[0], along[1]];
      },
      onChar(c, origin, font, size, quad) {
        // A PDF can draw a line break as a glyph. "\n" marks where a line ends, so the glyph
        // reads as a space; it keeps its box, so a mark over it still removes it.
        const place = { origin: [origin[0], origin[1]] as const, size: unscaledSize(c, font, size, quad), direction };
        glyphs.push({ c: c === "\n" ? " " : c, box: around(quadCorners(quad)), body: bodyOf(origin, size, quad), place });
      },
      endLine() {
        const [first, ...rest] = glyphs;
        if (first) lines.push(run([first, ...rest]));
      },
      endTextBlock() {
        const [first, ...rest] = lines;
        if (first) blocks.push(run([first, ...rest]));
      },
    });
  } finally {
    text.destroy();
  }
  const ordered = readingOrder(blocks).flatMap((block) => [
    ...readingOrder(block.items).flatMap((line) => [...line.items, LINE_END]),
    LINE_END,
  ]);
  return {
    text: { chars: ordered.map((char): PageChar => (char.box === undefined ? LINE_END_CHAR : { c: char.c, box: char.box })) },
    ink: { chars: ordered.map((char): PageChar => (char.box === undefined ? LINE_END_CHAR : { c: char.c, box: char.body })) },
    places: ordered.map((char) => char.place),
  };
}

export const pageText = (page: mupdf.Page): PageText => readText(page).text;

function using<P extends mupdf.Page, T>(page: P, use: (page: P) => T): T {
  try {
    return use(page);
  } finally {
    page.destroy();
  }
}

/** The document's page indexes, in order. */
export const pagesOf = (document: mupdf.Document): PageIndex[] => Array.from({ length: document.countPages() }, (_, index) => index).filter(isPageIndex);

export const withPage = <T>(document: mupdf.Document, index: number, use: (page: mupdf.Page) => T): T => using(document.loadPage(index), use);

export const withPdfPage = <T>(document: mupdf.PDFDocument, index: number, use: (page: mupdf.PDFPage) => T): T => using(document.loadPage(index), use);

export function text(file: FileNumber, index: PageIndex): void {
  const opened = current(file);
  const document = opened?.working;
  try {
    if (document === undefined || index >= document.countPages()) throw new Error("No such page");
    const text = withPage(document, index, pageText);
    // Our layer's words, as the stored page text has them (T23).
    const ocrWords = opened?.ocr.get(index);
    if (ocrWords?.some(({ end }) => end > text.chars.length)) throw new Error("The stored words do not fit the page's text");
    post({ type: "text", file, page: index, text: ocrWords === undefined ? text : { ...text, ocrWords } });
  } catch {
    fail(file, "text-failed", `The text on page ${index + 1} could not be read. Open the PDF again.`);
  }
}
