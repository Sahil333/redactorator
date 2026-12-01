// Approach B of the spike: each stand-in is written by MuPDF's own redaction, inside the content
// stream, at the point where its value's first character was. The trial patch
// (patch/0006-…) reads four keys off a Redact annotation: /ReplaceText, /ReplaceFont,
// /ReplaceAt and /ReplaceWidth. This file is the writer's side: it finds each value's parts with
// the engine's own page text (one ink band per line, as the design's step 5 deletes), puts the
// keys on the annotation of the widest part, and applies the redactions once, for text only.
import * as mupdf from "mupdf";
import type { Box } from "../../../engine/model/geometry";
import { charAt, rangeBoxes, rangeText } from "../../../engine/model/pageText";
import { readText } from "../../../engine/pdf/text";
import { READING_OPTIONS } from "../../../engine/pdf/readingOptions";

export type Point = [number, number];

/** A character as MuPDF reads it, with what the writer needs from it. */
export interface Char {
  readonly c: string;
  readonly origin: Point;
  readonly size: number;
  readonly quad: mupdf.Quad;
  readonly box: Box;
  readonly line: number;
  readonly dir: Point;
  /** The size across the baseline: MuPDF's `size` also holds the horizontal scaling. */
  readonly height: number;
}

/** One value to replace: its range in the engine's page text, and its stand-in. */
export interface Value {
  readonly standIn: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** What the writer asked for, so the checks can judge what it got. */
export interface Placed {
  readonly standIn: string;
  readonly text: string;
  /** Each part's deleted area (ink band) and its line box, in page space. */
  readonly areas: Box[];
  readonly lineBoxes: Box[];
  /** The stand-in's start (page space), size and room along its baseline. */
  readonly at: Point;
  readonly size: number;
  readonly height: number;
  readonly room: number;
  readonly dir: Point;
}

// One word space, as a share of the font size (design, section 6, step 4).
const WORD_SPACE = 0.278;
// A letter's body, from the baseline up, as a share of its size (engine/pdf/geometry.ts).
const BODY = 0.7;

const boxOf = (quad: mupdf.Quad): Box => {
  const xs = [quad[0], quad[2], quad[4], quad[6]];
  const ys = [quad[1], quad[3], quad[5], quad[7]];
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } as Box;
};
const key = (box: Box) => [box.x0, box.y0, box.x1, box.y1].map((n) => n.toFixed(3)).join(",");
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const overlaps = (a: Box, b: Box) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);

export function charsOf(page: mupdf.Page): Char[] {
  const chars: Char[] = [];
  const text = page.toStructuredText(READING_OPTIONS);
  let line = -1;
  let dir: Point = [1, 0];
  try {
    text.walk({
      beginLine(_bbox, _wmode, direction) {
        line++;
        dir = [direction[0], direction[1]];
      },
      onChar(c, origin, font, size, quad) {
        // The advance along the baseline, over the font's own advance, is the size along it.
        const em = font.advanceGlyph(font.encodeCharacter(c));
        const along = Math.hypot(quad[2] - quad[0], quad[3] - quad[1]);
        const height = em > 0 && along > 0 ? (size * size) / (along / em) : size;
        chars.push({ c, origin: [origin[0], origin[1]], size, quad, box: boxOf(quad), line, dir, height });
      },
    });
  } finally {
    text.destroy();
  }
  return chars;
}

/** Each value of `values` on the page: its range in the engine's page text, found by its text. */
export function findValues(page: mupdf.Page, values: readonly { value: string; standIn: string; nth?: number }[]): Value[] {
  const { text } = readText(page);
  const flat = text.chars.map(({ c }) => c).join("");
  return values.map(({ value, standIn, nth }) => {
    const starts = [...flat.matchAll(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].map(({ index }) => index);
    const start = starts[nth ?? 0];
    if (start === undefined || (nth === undefined && starts.length !== 1)) throw new Error(`${JSON.stringify(value)} is not on the page as asked; the page reads: ${JSON.stringify(flat)}`);
    return { standIn, start, end: start + value.length, text: rangeText(text, start, start + value.length) };
  });
}

/** The page's text, as the engine reads it, with "\n" at each line's end. */
export const flatText = (page: mupdf.Page) => readText(page).text.chars.map(({ c }) => c).join("");

/** A leak entry's mark: the characters from the one under a drag's start to the one under its end. */
export function valueIn(page: mupdf.Page, select: Box, standIn: string): Value {
  const { text } = readText(page);
  const from = charAt(text, select.x0, select.y0);
  const to = charAt(text, select.x1, select.y1);
  if (from === undefined || to === undefined) throw new Error("the page has no text");
  const [start, last] = [Math.min(from, to), Math.max(from, to)];
  return { standIn, start, end: last + 1, text: rangeText(text, start, last + 1) };
}

/** A Helvetica font dictionary with its widths, as box labels use, for /ReplaceFont. */
export function helvetica(document: mupdf.PDFDocument): mupdf.PDFObject {
  const metrics = new mupdf.Font("Helvetica");
  const widths = document.newArray();
  for (let code = 32; code <= 126; code++) widths.push(document.newInteger(Math.round(metrics.advanceGlyph(metrics.encodeCharacter(code)) * 1000)));
  const font = document.newDictionary();
  font.put("Type", document.newName("Font"));
  font.put("Subtype", document.newName("Type1"));
  font.put("BaseFont", document.newName("Helvetica"));
  font.put("Encoding", document.newName("WinAnsiEncoding"));
  font.put("FirstChar", document.newInteger(32));
  font.put("LastChar", document.newInteger(126));
  font.put("Widths", widths);
  return document.addObject(font);
}

/**
 * Where each value's stand-in goes: the start of its widest part, and the room up to one word
 * space before the next character level with it (or one font size before the page's edge).
 */
function placeOf(page: mupdf.Page, chars: readonly Char[], value: Value): Placed {
  const { text, ink } = readText(page);
  if (rangeText(text, value.start, value.end) !== value.text) throw new Error(`the page's text at ${value.standIn}'s range is not its value (mark-lost)`);
  const byBox = new Map(chars.map((char) => [key(char.box), char]));
  const own = new Set<Char>();
  for (let at = value.start; at < value.end; at++) {
    const box = text.chars[at]?.box;
    const char = box && byBox.get(key(box));
    if (char) own.add(char);
  }
  const lineBoxes = rangeBoxes(text, value.start, value.end);
  const areas = rangeBoxes(ink, value.start, value.end);
  // Each part's characters, in the order their line runs.
  const parts = lineBoxes.map((lineBox) => [...own].filter((char) => char.c.trim() !== "" && overlaps(char.box, lineBox)));
  const runs = parts
    .filter((part) => part.length > 0)
    .map((part) => {
      const dir = part[0]!.dir;
      const sorted = part.toSorted((a, b) => dot(a.origin, dir) - dot(b.origin, dir));
      const first = sorted[0]!;
      const last = sorted.at(-1)!;
      const width = dot(minus(last.origin, first.origin), dir) + dot(minus([last.quad[2], last.quad[3]], [last.quad[0], last.quad[1]]), dir);
      return { first, last, width, dir };
    });
  const widest = runs.toSorted((a, b) => b.width - a.width)[0];
  if (widest === undefined) throw new Error(`${value.standIn} has no run`);
  const { first, width, dir } = widest;
  // Level with the run: the two overlap across the baseline (on its normal).
  const normal: Point = [-dir[1], dir[0]];
  // Each character's ink band across the baseline: from the baseline up to cap height (BODY).
  const across = (char: Char) => {
    const base = dot(char.origin, normal);
    return [base - BODY * char.height, base] as const;
  };
  const [low, high] = across(first);
  const ahead = chars
    .filter((char) => !own.has(char) && char.c.trim() !== "")
    .filter((char) => {
      const [a, b] = across(char);
      return Math.min(b, high) - Math.max(a, low) > 0.01;
    })
    .map((char) => dot(minus([char.quad[0], char.quad[1]], first.origin), dir))
    .filter((distance) => distance > width - 0.01)
    .toSorted((a, b) => a - b)[0];
  const bounds = page.getBounds();
  const edge = Math.max(...[[bounds[0], bounds[1]], [bounds[2], bounds[3]], [bounds[0], bounds[3]], [bounds[2], bounds[1]]].map((corner) => dot(minus(corner as Point, first.origin), dir)));
  const room = Math.max(width, ahead === undefined ? edge - first.size : ahead - WORD_SPACE * first.size);
  return { standIn: value.standIn, text: value.text, areas, lineBoxes, at: first.origin, size: first.size, height: first.height, room, dir };
}

/**
 * The page with each value's characters deleted and its stand-in written in their place, inside
 * the content stream. Nothing else is drawn. With `replace: false` it only deletes.
 */
export function writeStandIns(document: mupdf.PDFDocument, index: number, values: readonly Value[], options: { replace?: boolean } = {}): Placed[] {
  const page = document.loadPage(index);
  try {
    const chars = charsOf(page);
    const placed = values.map((value) => placeOf(page, chars, value));
    const font = helvetica(document);
    const toPdf = mupdf.Matrix.invert(page.getTransform());
    for (const place of placed) {
      let written = false;
      for (const area of place.areas) {
        const annotation = page.createAnnotation("Redact");
        annotation.setRect([area.x0, area.y0, area.x1, area.y1]);
        const holdsStart = !written && place.at[0] >= area.x0 - 0.5 && place.at[0] <= area.x1 + 0.5 && place.at[1] >= area.y0 - 0.5 && place.at[1] <= area.y1 + 0.5;
        if (!holdsStart || options.replace === false) continue;
        written = true;
        const [a, b, c, d, e, f] = toPdf;
        const [x, y] = [a * place.at[0] + c * place.at[1] + e, b * place.at[0] + d * place.at[1] + f];
        const object = annotation.getObject();
        object.put("ReplaceText", document.newString(place.standIn));
        object.put("ReplaceFont", font);
        object.put("ReplaceAt", arrayOf(document, [x, y]));
        object.put("ReplaceWidth", document.newReal(place.room));
      }
    }
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    const annotations = page.getObject().get("Annots");
    if (annotations.isArray() && annotations.length === 0) page.getObject().delete("Annots");
    return placed;
  } finally {
    page.destroy();
  }
}

function arrayOf(document: mupdf.PDFDocument, numbers: readonly number[]): mupdf.PDFObject {
  const array = document.newArray();
  for (const n of numbers) array.push(document.newReal(n));
  return array;
}

/** Design step 7: blank image pixels under each line box of a value. No drawing is touched. */
export function blankImagesUnder(document: mupdf.PDFDocument, index: number, boxes: readonly Box[]) {
  const page = document.loadPage(index);
  try {
    for (const box of boxes) page.createAnnotation("Redact").setRect([box.x0, box.y0, box.x1, box.y1]);
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_NONE);
    const annotations = page.getObject().get("Annots");
    if (annotations.isArray() && annotations.length === 0) page.getObject().delete("Annots");
  } finally {
    page.destroy();
  }
}

/** The design's white patch over each box, at the end of the page's content (step 8). */
export function patchAtEnd(document: mupdf.PDFDocument, index: number, boxes: readonly Box[]) {
  const page = document.loadPage(index);
  try {
    const inverse = mupdf.Matrix.invert(page.getTransform()).map((n) => n.toFixed(6)).join(" ");
    const content = `q ${inverse} cm 1 g\n${boxes.map((b) => `${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0} re f\n`).join("")}Q\n`;
    const contents = document.newArray();
    contents.push(document.addStream("q\n", {}));
    const existing = page.getObject().get("Contents");
    if (existing.isArray()) for (let i = 0; i < existing.length; i++) contents.push(existing.get(i));
    else contents.push(existing);
    contents.push(document.addStream(`Q\n${content}`, {}));
    page.getObject().put("Contents", contents);
  } finally {
    page.destroy();
  }
}

export const SAVE = "garbage=4,compress,encrypt=none";
export const save = (document: mupdf.PDFDocument) => document.saveToBuffer(SAVE).asUint8Array().slice();
