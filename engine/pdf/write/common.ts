import * as mupdf from "mupdf";
import type { OcrRange, PageText } from "../../model/document";
import type { CheckPlace } from "../../model/check";
import type { WriterErrorCode } from "../../model/errors";
import { letterShare, type Box, type PageIndex, type Quad } from "../../model/geometry";
import type { StandIn } from "../../model/standIns";
import { around, type Point } from "../geometry";

/** Thrown inside apply when no file was written, or a rule of the check refuses the one written; the app says why from its code. */
export class WriteRefused extends Error {
  constructor(
    readonly code: WriterErrorCode,
    readonly data?: CheckPlace,
  ) {
    super(code);
  }
}

export interface Redaction {
  /** The box drawn, and the area whose images and drawings are removed. */
  readonly box: Box;
  /**
   * The area text is removed from. For marked text it is the letters' ink, not their whole
   * height: MuPDF removes any letter whose font box an area overlaps, and the font boxes of
   * closely set lines overlap, so the whole height would remove letters from the next line.
   */
  readonly textArea: Box;
  /** What the box prints when labels are on, like `[PERSON]`; empty where another box lies over the place it would print it. */
  readonly printed: string;
}

/** Where a stretch's stand-in is written: on the page of its widest run only. */
export interface StandInPlace {
  /** The origin of the run's first character, in page space: the patch writes the stand-in there. */
  readonly at: Point;
  /** Which of the stretch's lines on the page the run is on: the ink band whose annotation carries the patch's keys. */
  readonly line: number;
  /** The width the stand-in may take, in points (D5). */
  readonly room: number;
  /** The box it is drawn in: from the run's start, as wide as it is written, as tall as the run's line box; on our OCR layer, around `quad`. */
  readonly box: Box;
  /**
   * On our OCR layer, the box the check reads the stand-in in, which leans with its line and is as
   * high as its letters (docs/designs/ocr-and-images.md, T36).
   */
  readonly quad?: Quad;
}

/** One stretch on one page (docs/designs/pseudonyms-and-restore.md, D19). */
export interface StretchLines {
  readonly standIn: StandIn;
  /**
   * One box per line the stretch covers on the page, trimmed as a text mark's box is; one a letter
   * where its letters are our OCR layer's or on a turned line (T26, T28).
   */
  readonly lineBoxes: readonly Box[];
  /** The ink band of each of `lineBoxes`: the area its text is deleted from. */
  readonly inkBands: readonly Box[];
  readonly place?: StandInPlace;
  /** The padded regions of the words of our OCR layer it covers, cut into slices, each blanked as a pixel-only region (T26, T29). */
  readonly slices?: readonly Box[];
}

/**
 * A text edit's letters on one word of our OCR layer (docs/designs/ocr-and-images.md, T26), or on a
 * line of typed text turned off a quarter turn (T28). Their text goes one area a letter, so a leaning
 * word takes no neighbour's letter; the word's padded region is blanked in upright slices along its
 * line, with no text removed there; and a filled box that leans with the line is drawn over the
 * padded region. On a typed line the region is the letters' own box, with no padding.
 */
export interface OcrRemoval {
  /** One area a marked letter, as high as its ink on its line. */
  readonly letters: readonly Box[];
  /** The padded region cut into slices, each blanked as a pixel-only region (T29). */
  readonly slices: readonly Box[];
  /** The word's own box, as OCR gave it; on part of a word, that part of it (T26). */
  readonly word: Quad;
  /** The padded region: the box drawn over it. */
  readonly quad: Quad;
  /** What the box prints when labels are on; empty for none. */
  readonly printed: string;
}

/**
 * What a page's edits remove and write. A page is listed when it has a removal, a part of a
 * `standIn` edit, or characters of our OCR layer.
 */
export interface PageEdits {
  readonly redactions: readonly Redaction[];
  readonly stretches: readonly StretchLines[];
  readonly ocr: readonly OcrRemoval[];
  /**
   * The page's characters of our layer, by offset in its text: each word's letters and the space
   * the layer writes after it (T23). Each is taken out, one area a character, once the edits are
   * written (T34; Q10, way 3). Empty when the original had another program's layer: ours then
   * stays, without the marked words (T33).
   */
  readonly layer: readonly Box[];
}

// The padded region (T26): a word's box grown by this share of its height at each end along its
// line, and by this share on each side across it; cut into slices no longer than this share. A
// mark on part of a word grows an end inside the word by PAD_INNER (Appendix D).
const PAD_ALONG = 0.25;
const PAD_ACROSS = 0.1;
const SLICE = 0.5;
const PAD_INNER = 0.04;

/** `a` less `b`. */
export const sub = ([ax, ay]: Point, [bx, by]: Point): Point => [ax - bx, ay - by];
/** The point `s` along `a` and `t` along `c` from `from`. */
export const at = ([x, y]: Point, [ax, ay]: Point, s: number, [cx, cy]: Point, t: number): Point => [x + ax * s + cx * t, y + ay * s + cy * t];

/**
 * A word's padded region and its slices (T26), from its quad, or the part of it from `from` to `to`,
 * fractions of its length: from its upper start, along its upper edge and down its start, grown by
 * a quarter of its height at each of the word's own ends, PAD_INNER at an end inside the word, and
 * a tenth on each side, and cut into the fewest slices of equal length no longer than half its
 * height. Undefined for a quad with no length or height.
 */
function paddedRegion(quad: Quad, from = 0, to = 1): { readonly quad: Quad; readonly slices: Box[] } | undefined {
  const [start, end, , lowerStart] = quad;
  const length = Math.hypot(...sub(end, start));
  const height = Math.hypot(...sub(lowerStart, start));
  if (!(length > 0 && height > 0)) return undefined;
  const [ex, ey] = sub(end, start);
  const [dx, dy] = sub(lowerStart, start);
  const along: Point = [ex / length, ey / length];
  const across: Point = [dx / height, dy / height];
  const [padStart, padEnd] = [from === 0 ? PAD_ALONG : PAD_INNER, to === 1 ? PAD_ALONG : PAD_INNER];
  // On a whole word, from 0 to 1, these are exactly a quarter of its height out at each end.
  const origin = at(start, along, from * length - padStart * height, across, -PAD_ACROSS * height);
  const long = (to - from) * length + (padStart + padEnd) * height;
  const high = height * (1 + 2 * PAD_ACROSS);
  const count = Math.ceil(long / (SLICE * height));
  const slices = Array.from({ length: count }, (_, index) => {
    const [a, b] = [(long * index) / count, (long * (index + 1)) / count];
    return around([at(origin, along, a, across, 0), at(origin, along, b, across, 0), at(origin, along, a, across, high), at(origin, along, b, across, high)]);
  });
  return { quad: [origin, at(origin, along, long, across, 0), at(origin, along, long, across, high), at(origin, along, 0, across, high)], slices };
}

/**
 * The marked letters, offsets `start` to `end`, of a word of our layer (T26): its padded region,
 * the whole word's when they are all its letters, and the box of the letters themselves, the word's
 * own quad then. Their places are the word's edges (T47), or equal parts when it has none.
 */
export function markedRegion({ start: first, end: last, quad, edges }: OcrRange, start: number, end: number): { readonly quad: Quad; readonly slices: Box[]; readonly own: Quad } {
  const letters = last - first;
  const [from] = letterShare(edges, letters, Math.max(start, first) - first);
  const [, to] = letterShare(edges, letters, Math.min(end, last) - first - 1);
  const region = paddedRegion(quad, from, to);
  if (region === undefined) throw new WriteRefused("apply-failed");
  if (from === 0 && to === 1) return { ...region, own: quad };
  const [upperStart, upperEnd, lowerEnd, lowerStart] = quad;
  const along = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { ...region, own: [along(upperStart, upperEnd, from), along(upperStart, upperEnd, to), along(lowerStart, lowerEnd, to), along(lowerStart, lowerEnd, from)] };
}

/** Whether `point` lies inside the four-cornered `quad`, its corners in order round it. */
export function inQuad(quad: Quad, [x, y]: Point): boolean {
  const sides = quad.map((corner, index) => {
    const next = quad[(index + 1) % 4] ?? corner;
    return (next[0] - corner[0]) * (y - corner[1]) - (next[1] - corner[1]) * (x - corner[0]);
  });
  return sides.every((side) => side > 0) || sides.every((side) => side < 0);
}

/** A box's four corners, in order round it. */
export const boxQuad = (box: Box): Quad => [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];

/** The normals of a four-cornered area's sides. */
const normals = (quad: Quad): Point[] =>
  quad.map((corner, index): Point => {
    const next = quad[(index + 1) % 4] ?? corner;
    return [corner[1] - next[1], next[0] - corner[0]];
  });

/** Whether two convex four-cornered areas overlap by more than an edge: no side of either parts them. */
export function quadsOverlap(a: Quad, b: Quad): boolean {
  return [...normals(a), ...normals(b)].every(([ax, ay]) => {
    const project = (points: Quad) => points.map(([x, y]) => x * ax + y * ay);
    const [p, q] = [project(a), project(b)];
    return Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)) > 0.01 * Math.hypot(ax, ay);
  });
}

/** Whether `box` and the convex `quad` overlap by more than an edge. */
export const quadOverlaps = (quad: Quad, box: Box): boolean => quadsOverlap(quad, boxQuad(box));

export function openPdf(bytes: Uint8Array): mupdf.PDFDocument {
  const document = mupdf.Document.openDocument(bytes.slice(0), "application/pdf");
  if (document instanceof mupdf.PDFDocument) return document;
  document.destroy();
  throw new WriteRefused("apply-failed");
}

/** A key for a letter, by its character and box exactly as this build reads them, so a glyph and a page text's character match. */
const letterKey = (c: string, box: Box) => `${c} ${box.x0} ${box.y0} ${box.x1} ${box.y1}`;

/** Whether a letter of the page read now is one of our layer's, by the stored ranges (T23). */
export function layerLetters(text: PageText, ranges: readonly OcrRange[]): (glyph: { readonly c: string; readonly box: Box }) => boolean {
  const keys = new Set(ranges.flatMap(({ start, end }) => text.chars.slice(start, end).flatMap((char) => (char.box === undefined ? [] : [letterKey(char.c, char.box)]))));
  return (glyph) => keys.has(letterKey(glyph.c, glyph.box));
}

