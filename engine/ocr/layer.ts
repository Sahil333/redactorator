// The layer step (docs/designs/ocr-and-images.md, T21 to T24): each stored word is written into the
// working copy as invisible text, at its own box, and read back. It is a content stream of its own,
// added after the page's others. The writer takes it out at export by its render mode, 3, as text
// not drawn (T34, Q10), so it stays in that mode.
import * as mupdf from "mupdf";
import type { OcrRange, PageText } from "../model/document";
import { isPageIndex, letterShare, pointBox, type Box, type PagePoint } from "../model/geometry";
import type { PageWord, Unplaced } from "../ocr-protocol/messages";
import { objectDigest } from "../pdf/digest";
import { glyphsOf, missingGlyphs } from "../pdf/glyphs";
import { drawnPictures } from "../pdf/images";
import { READING_OPTIONS } from "../pdf/readingOptions";
import { naturalWidth } from "../pdf/replace";
import { readText } from "../pdf/text";
import { ADVANCE, addLayerFont, hexCodes, layerCodes, SPACE_CODE, type LayerCodes } from "./font";

/** How far a letter may read back from its place, in points (T24). */
const TOLERANCE = 0.5;
/** How far up its box a letter's baseline sits: the font's descent, as a share of the box's height. */
const DESCENT_SHARE = 0.2;
/** The name the layer's font takes in a page's resources, with a number added if the page uses it. */
const FONT_KEY = "OCR";

/** What the layer step gives: the working copy with our layer, every page's text, and the words it left out. */
export interface Layered {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly texts: readonly PageText[];
  readonly unplaced: readonly Unplaced[];
}

type Vector = readonly [number, number];

const minus = ([ax, ay]: PagePoint, [bx, by]: PagePoint): Vector => [ax - bx, ay - by];
const plus = ([ax, ay]: PagePoint, [bx, by]: Vector, times = 1): PagePoint => [ax + bx * times, ay + by * times];
const lerp = (a: PagePoint, b: PagePoint, t: number): PagePoint => plus(a, minus(b, a), t);
const apply = ([a, b, c, d, e, f]: mupdf.Matrix, [x, y]: PagePoint): PagePoint => [a * x + c * y + e, b * x + d * y + f];

function around(points: readonly PagePoint[]): Box | undefined {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return pointBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
}

/** The box each letter of a word should read back at: its share of the word's quad along its line, at its place (T47) or its equal part. */
function letterBoxes({ quad: [upperStart, upperEnd, lowerEnd, lowerStart], edges }: PageWord, letters: number): (Box | undefined)[] {
  return Array.from({ length: letters }, (_, at) => {
    const [from, to] = letterShare(edges, letters, at);
    return around([lerp(upperStart, upperEnd, from), lerp(upperStart, upperEnd, to), lerp(lowerStart, lowerEnd, to), lerp(lowerStart, lowerEnd, from)]);
  });
}

const near = (a: Box, b: Box) =>
  Math.abs(a.x0 - b.x0) <= TOLERANCE && Math.abs(a.y0 - b.y0) <= TOLERANCE && Math.abs(a.x1 - b.x1) <= TOLERANCE && Math.abs(a.y1 - b.y1) <= TOLERANCE;

const fixed = (n: number) => Number(n.toFixed(4));

/**
 * One word as one text object in render mode 3 (T21): along the quad's lower edge, at the quad's
 * height, its length fitted with horizontal scaling. A word with edges (T47) sets the scaling
 * before each letter, so each letter's advance runs from its edge to the next. A word followed by
 * another on its line ends with a space of no width, inside its own text object, so a space is read
 * between the two whatever their gap (M0, section 3.1).
 */
function wordObject(word: PageWord, codes: readonly number[], spaced: boolean, toUser: mupdf.Matrix, font: string): string | undefined {
  const [upperStart, , lowerEnd, lowerStart] = word.quad.map((point) => apply(toUser, point));
  if (upperStart === undefined || lowerEnd === undefined || lowerStart === undefined) return undefined;
  const along = minus(lowerEnd, lowerStart);
  const width = Math.hypot(...along);
  const height = Math.hypot(...minus(upperStart, lowerStart));
  if (!(width > 0 && height > 0) || codes.length === 0) return undefined;
  const [cos, sin] = [along[0] / width, along[1] / width];
  const [x, y] = plus(lowerStart, [-sin, cos], DESCENT_SHARE * height);
  const matrix = [cos, sin, -sin, cos, x, y].map(fixed).join(" ");
  const space = ` ${hexCodes([SPACE_CODE])} ${ADVANCE}`;
  if (word.edges === undefined) {
    const scaling = (100 * width) / naturalWidth(() => ADVANCE, " ".repeat(codes.length), height);
    const shown = spaced ? `[${hexCodes(codes)}${space}] TJ` : `${hexCodes(codes)} Tj`;
    return `BT /${font} ${fixed(height)} Tf 3 Tr ${fixed(scaling)} Tz ${matrix} Tm ${shown} ET`;
  }
  const { edges } = word;
  const letters = codes.map((code, at) => {
    const [from, to] = letterShare(edges, codes.length, at);
    const scaling = (100 * (to - from) * width) / naturalWidth(() => ADVANCE, " ", height);
    return `${fixed(scaling)} Tz [${hexCodes([code])}${spaced && at === codes.length - 1 ? space : ""}] TJ`;
  });
  return `BT /${font} ${fixed(height)} Tf 3 Tr ${matrix} Tm ${letters.join(" ")} ET`;
}

/** The word's start, along its line: words of a line are written in this order. */
const startAlong = (word: PageWord, [cos, sin]: Vector) => word.quad[3][0] * cos + word.quad[3][1] * sin;

/** The unit vector along a word's lower edge, in page space. */
function direction(word: PageWord): Vector {
  const along = minus(word.quad[2], word.quad[3]);
  const length = Math.hypot(...along);
  return length > 0 ? [along[0] / length, along[1] / length] : [1, 0];
}

/** A page's words to write, by line, each line in reading order: along the line from its first word's start. */
function byLine(words: readonly PageWord[], kept: ReadonlySet<number>): PageWord[][] {
  const lines = Map.groupBy(
    [...kept].flatMap((at) => words[at] ?? []),
    (word) => word.line,
  );
  return [...lines.keys()].toSorted((a, b) => a - b).map((line) => {
    const members = lines.get(line) ?? [];
    const along = members[0] === undefined ? ([1, 0] as const) : direction(members[0]);
    return members.toSorted((a, b) => startAlong(a, along) - startAlong(b, along));
  });
}

/** A name for the layer's font that the page's own fonts do not use. */
function fontKey(fonts: mupdf.PDFObject): string {
  let key = FONT_KEY;
  for (let n = 1; !fonts.get(key).isNull(); n++) key = `${FONT_KEY}${n}`;
  return key;
}

/** Writes one page's words, those `kept`, into a content stream of its own after the page's others. */
function writePage(document: mupdf.PDFDocument, index: number, words: readonly PageWord[], kept: ReadonlySet<number>, codes: LayerCodes, font: mupdf.PDFObject): void {
  const page = document.loadPage(index);
  try {
    const object = page.getObject();
    const resources = object.getInheritable("Resources");
    const own = resources.isDictionary() ? resources : document.newDictionary();
    if (!resources.isDictionary()) object.put("Resources", own);
    if (!own.get("Font").isDictionary()) own.put("Font", document.newDictionary());
    const fonts = own.get("Font");
    const key = fontKey(fonts);
    fonts.put(key, font);
    const toUser = mupdf.Matrix.invert(page.getTransform());
    const objects: string[] = [];
    for (const line of byLine(words, kept)) {
      line.forEach((word, place) => {
        const written = wordObject(word, codes.of(word.text), place < line.length - 1, toUser, key);
        if (written !== undefined) objects.push(written);
      });
    }
    // The page's own content is kept whole between q and Q, so whatever state it leaves does not move the layer.
    const before = document.addStream("q\n", {});
    const layer = document.addStream(`Q\n${objects.join("\n")}\n`, {});
    const contents = object.get("Contents");
    const streams = document.newArray();
    streams.push(before);
    if (contents.isArray()) contents.forEach((stream) => streams.push(stream));
    else if (!contents.isNull()) streams.push(contents);
    streams.push(layer);
    object.put("Contents", streams);
  } finally {
    page.destroy();
  }
}

/** Writes the `kept` words of each page into `document`, with the layer's font. */
function writeLayer(document: mupdf.PDFDocument, pages: readonly (readonly PageWord[])[], kept: readonly ReadonlySet<number>[]): void {
  const codes = layerCodes();
  // Every code first, so the font's map names each character beyond the BMP the layer uses.
  pages.forEach((words, index) => [...(kept[index] ?? [])].forEach((at) => codes.of(words[at]?.text ?? "")));
  const font = addLayerFont(document, codes);
  pages.forEach((words, index) => {
    if ((kept[index]?.size ?? 0) > 0 && index < document.countPages()) writePage(document, index, words, kept[index] ?? new Set(), codes, font);
  });
}

/** `document` saved, copied out of MuPDF's memory. */
function saved(document: mupdf.PDFDocument): Uint8Array<ArrayBuffer> {
  const buffer = document.saveToBuffer("compress");
  try {
    return buffer.asUint8Array().slice();
  } finally {
    buffer.destroy();
  }
}

/**
 * Where a written word reads back in the page's text: the first offset from which its letters
 * follow one another, each with its character and within half a point of its box. Undefined
 * when it does not read back so.
 */
function readBack(text: PageText, word: PageWord, byCell: ReadonlyMap<string, number[]>): OcrRange | undefined {
  const letters = [...word.text];
  const boxes = letterBoxes(word, letters.length);
  const first = boxes[0];
  if (first === undefined) return undefined;
  for (const start of byCell.get(cellOf(first)) ?? []) {
    const fits = letters.every((letter, at) => {
      const char = text.chars[start + at];
      const box = boxes[at];
      return char?.box !== undefined && box !== undefined && char.c === letter && near(char.box, box);
    });
    if (fits) return { start, end: start + letters.length, quad: word.quad, ...(word.edges && { edges: word.edges }) };
  }
  return undefined;
}

// Letters are found by the cell their box's corner falls in, a cell a little larger than the
// tolerance, so a letter that reads back within it is in the cell or the next one.
const CELL = 2;
const cellOf = (box: Box) => `${Math.round(box.x0 / CELL)} ${Math.round(box.y0 / CELL)}`;

/** Each letter's offset in a page's text, by the cells near its box's corner. */
function cells(text: PageText): Map<string, number[]> {
  const found = new Map<string, number[]>();
  text.chars.forEach(({ box }, at) => {
    if (box === undefined) return;
    const [cx, cy] = [Math.round(box.x0 / CELL), Math.round(box.y0 / CELL)];
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        const key = `${cx + dx} ${cy + dy}`;
        found.set(key, [...(found.get(key) ?? []), at]);
      }
    }
  });
  return found;
}

/** Each page's text, its letters, and the places of the pictures it draws, as the layer step compares them. */
interface PageRead {
  readonly text: PageText;
  readonly glyphs: ReturnType<typeof glyphsOf>;
  readonly pictures: string;
}

/** The first `count` pages of `document`, read. */
function readPages(document: mupdf.PDFDocument, count: number): PageRead[] {
  return Array.from({ length: Math.min(count, document.countPages()) }, (_, index) => {
    const page = document.loadPage(index);
    try {
      const pictures = isPageIndex(index) ? JSON.stringify(drawnPictures(page, index)) : "";
      return { text: readText(page).text, glyphs: glyphsOf(page, READING_OPTIONS), pictures };
    } finally {
      page.destroy();
    }
  });
}

/**
 * A digest of every stream `document` holds, by its object number: its dictionary and its bytes
 * as stored. MuPDF.js tells a stream only by its reference, not by the object it resolves to.
 */
function streams(document: mupdf.PDFDocument): Map<number, number> {
  const found = new Map<number, number>();
  for (let number = 1; number < document.countObjects(); number++) {
    const reference = document.newIndirect(number);
    try {
      if (reference.isStream()) found.set(number, objectDigest(reference));
    } finally {
      reference.destroy();
    }
  }
  return found;
}

/** Each page's ranges of the words written there, and the words that do not read back, which are no longer kept. */
function placed(texts: readonly PageText[], pages: readonly (readonly PageWord[])[], kept: readonly Set<number>[]): { readonly ranges: OcrRange[][]; readonly dropped: boolean } {
  let dropped = false;
  const ranges = pages.map((words, index) => {
    const text = texts[index];
    if (text === undefined) return [];
    const byCell = cells(text);
    const found: OcrRange[] = [];
    for (const at of kept[index] ?? []) {
      const word = words[at];
      const range = word && readBack(text, word, byCell);
      if (range === undefined) {
        kept[index]?.delete(at);
        dropped = true;
      } else found.push(range);
    }
    return found.toSorted((a, b) => a.start - b.start);
  });
  return { ranges, dropped };
}

/** The text of each page of `document` with words to write. */
function textsOf(document: mupdf.PDFDocument, pages: readonly (readonly PageWord[])[]): PageText[] {
  return pages.map((words, index) => {
    if (words.length === 0 || index >= document.countPages()) return { chars: [] };
    const page = document.loadPage(index);
    try {
      return readText(page).text;
    } finally {
      page.destroy();
    }
  });
}

/**
 * The layer step on a working copy without our layer: writes each page's words, reads them back,
 * and leaves out of the layer each word that does not read back at its place (T24), until every
 * word written reads back; then saves, and reads the saved file whole. Undefined when the layer
 * took a letter the page had, or moved or changed a picture or a page's own content: then the step
 * fails, and the working copy stays as it was. The working copy is open once at a time, a scan's
 * being large.
 */
export function layerStep(bytes: Uint8Array, pages: readonly (readonly PageWord[])[]): Layered | undefined {
  const count = pages.length;
  const kept = pages.map((words) => new Set(words.keys()));
  let before: { readonly pages: PageRead[]; readonly streams: Map<number, number> } | undefined;
  let layered: Uint8Array<ArrayBuffer> | undefined;
  while (layered === undefined) {
    const document = new mupdf.PDFDocument(bytes);
    try {
      before ??= { pages: readPages(document, count), streams: streams(document) };
      writeLayer(document, pages, kept);
      if (!placed(textsOf(document, pages), pages, kept).dropped) layered = saved(document);
    } finally {
      document.destroy();
    }
  }
  const document = new mupdf.PDFDocument(layered);
  try {
    const after = readPages(document, count);
    const { ranges, dropped } = placed(
      after.map(({ text }) => text),
      pages,
      kept,
    );
    if (dropped || before === undefined || !unchanged(before.pages, after) || !sameStreams(before.streams, streams(document))) return undefined;
    return {
      bytes: layered,
      texts: after.map(({ text }, index) => {
        const words = ranges[index] ?? [];
        return words.length === 0 ? text : { ...text, ocrWords: words };
      }),
      unplaced: pages.flatMap((words, page) => (isPageIndex(page) ? [...words.keys()].filter((at) => !kept[page]?.has(at)).map((word) => ({ page, word })) : [])),
    };
  } finally {
    document.destroy();
  }
}

/** Whether every stream there was before is still there, the same; the layer only adds its own. */
const sameStreams = (before: ReadonlyMap<number, number>, after: ReadonlyMap<number, number>): boolean => [...before].every(([number, hash]) => after.get(number) === hash);

/** Whether every letter the working copy had is still there, and every picture is drawn where it was. */
function unchanged(before: readonly PageRead[], after: readonly PageRead[]): boolean {
  return (
    before.length === after.length &&
    before.every((page, index) => {
      const now = after[index];
      return now !== undefined && now.pictures === page.pictures && missingGlyphs(page.glyphs, now.glyphs, []).length === 0;
    })
  );
}
