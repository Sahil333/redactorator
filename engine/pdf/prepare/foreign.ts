// Another program's text layer over a picture, found and deleted while a file is prepared, whether
// OCR is on or off (docs/designs/ocr-and-images.md, T30 and T31): the app reads the picture itself.
import * as mupdf from "mupdf";
import type { RemovalKind } from "../../model/document";
import type { Box } from "../../model/geometry";
import { around, transform, type Point } from "../geometry";
import { centre, glyphsOf, inside, overlap, type PageGlyph } from "../glyphs";
import { eachDrawnImage } from "../images";
import { READING_OPTIONS } from "../readingOptions";
import { withPdfPage } from "../text";
import { visibleLetters } from "../visible";

// MuPDF's text removal that takes only text not drawn: render mode 3, or filled with no opacity
// (mupdfFacts.test.ts, section 8). MuPDF.js names no constant for it.
const REDACT_TEXT_REMOVE_INVISIBLE = 2;
// How far, in points, a letter may be from another and still be at its place.
const SAME_PLACE = 0.05;

/** What T30 and T31 did to one page, for the last check (`check.ts`) to judge. */
export interface ForeignPage {
  /** The letters T30 found: not visible, over a picture. Every one must be gone. */
  readonly found: readonly PageGlyph[];
  /** The other letters an area of the second pass touched, which may be gone with the layer. */
  readonly touched: readonly PageGlyph[];
  /** Each picture the page drew before the passes, in order: where, and its pixels' digest. */
  readonly pictures: readonly string[];
}

/** The pages where a foreign layer was found, by index. */
export type ForeignLayers = ReadonlyMap<number, ForeignPage>;

/** Where a glyph a device was given starts on the page, and its character. */
interface Start {
  readonly c: string;
  readonly at: Point;
}

/** What a page draws, as T30 sorts its text: pictures, and where each kind of text starts. */
interface Drawn {
  readonly pictures: Box[];
  /** Text in render mode 3, which MuPDF passes to `ignoreText` and draws no other way. */
  readonly hidden: Start[];
  readonly painted: Start[];
  readonly clipping: Start[];
}

const samePlace = (a: Box, b: Box) => [a.x0 - b.x0, a.y0 - b.y0, a.x1 - b.x1, a.y1 - b.y1].every((d) => Math.abs(d) <= SAME_PLACE);
const startsAt = (glyph: PageGlyph) => (start: Start) =>
  start.c === glyph.c && Math.abs(start.at[0] - glyph.origin[0]) <= SAME_PLACE && Math.abs(start.at[1] - glyph.origin[1]) <= SAME_PLACE;

/** `letters` less one letter for each of `taken` at its place, as a letter drawn twice in one place is two. */
export function less(letters: readonly PageGlyph[], taken: readonly PageGlyph[]): PageGlyph[] {
  const left = [...letters];
  for (const glyph of taken) {
    const at = left.findIndex((each) => each.c === glyph.c && samePlace(each.box, glyph.box));
    if (at !== -1) left.splice(at, 1);
  }
  return left;
}

function drawnOn(page: mupdf.Page): Drawn {
  const found: Drawn = { pictures: [], hidden: [], painted: [], clipping: [] };
  // A throw inside MuPDF's callback could leave it half run, so failures are only noted there.
  let failed = false;
  const starts = (into: Start[]) => (text: mupdf.Text, ctm: mupdf.Matrix) => {
    try {
      text.walk({
        showGlyph(_font, trm, _glyph, unicode) {
          into.push({ c: String.fromCharCode(unicode), at: transform(ctm, [trm[4], trm[5]]) });
        },
      });
    } catch {
      failed = true;
    }
  };
  const picture = (_image: mupdf.Image, ctm: mupdf.Matrix) => {
    try {
      found.pictures.push(around([transform(ctm, [0, 0]), transform(ctm, [1, 0]), transform(ctm, [0, 1]), transform(ctm, [1, 1])]));
    } catch {
      failed = true;
    }
  };
  const device = new mupdf.Device({
    fillText: (text, ctm) => starts(found.painted)(text, ctm),
    strokeText: (text, _stroke, ctm) => starts(found.painted)(text, ctm),
    clipText: (text, ctm) => starts(found.clipping)(text, ctm),
    clipStrokeText: (text, _stroke, ctm) => starts(found.clipping)(text, ctm),
    ignoreText: (text, ctm) => starts(found.hidden)(text, ctm),
    fillImage: picture,
    fillImageMask: picture,
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  if (failed) throw new Error("The page's text could not be sorted");
  return found;
}

/**
 * T30 on one page: the letters, white space left out, whose boxes overlap a picture and that do not
 * show. Text in render mode 3 is such by definition; text used only as a clip is left out; other
 * text is judged by four drawings of the area its letters cover (`visible.ts`).
 */
function foundOn(page: mupdf.Page, glyphs: readonly PageGlyph[], { pictures, hidden, painted, clipping }: Drawn): PageGlyph[] {
  const over = glyphs.filter((glyph) => glyph.c.trim() !== "" && pictures.some((picture) => overlap(picture, glyph.box)));
  const left = [...hidden];
  const found: PageGlyph[] = [];
  const judged: PageGlyph[] = [];
  for (const glyph of over) {
    const at = left.findIndex(startsAt(glyph));
    if (at !== -1) {
      left.splice(at, 1);
      found.push(glyph);
    } else if (painted.some(startsAt(glyph)) || !clipping.some(startsAt(glyph))) {
      judged.push(glyph);
    }
  }
  const [first, ...rest] = judged;
  if (first === undefined) return found;
  const [x0, y0, x1, y1] = page.getBounds();
  const reach = around([first, ...rest].flatMap(({ box }) => [[box.x0, box.y0] as const, [box.x1, box.y1] as const]));
  // Only what the page shows is drawn: a whole page at most.
  const area = around([
    [Math.max(reach.x0, x0), Math.max(reach.y0, y0)],
    [Math.min(reach.x1, x1), Math.min(reach.y1, y1)],
  ]);
  const shown = visibleLetters(page, area, judged.map(({ box }) => box));
  if (shown === undefined) throw new Error("The page could not be drawn");
  return [...found, ...judged.filter((_, index) => shown[index] === false)];
}

/** A 32-bit FNV-1a digest of `bytes`, four at a time. */
function digest(bytes: Uint8Array | Uint8ClampedArray): number {
  let hash = 0x811c9dc5;
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  for (; at + 4 <= bytes.length; at += 4) hash = Math.imul(hash ^ words.getUint32(at, true), 0x01000193) >>> 0;
  for (; at < bytes.length; at++) hash = Math.imul(hash ^ (bytes[at] ?? 0), 0x01000193) >>> 0;
  return hash;
}

/** Each picture the page draws, in order: its matrix, its size, and a digest of its pixels and its mask's. */
export function picturesOf(page: mupdf.Page): string[] {
  const found: string[] = [];
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted there.
  let failed = false;
  const pixels = (image: mupdf.Image) => {
    const pixmap = image.toPixmap();
    try {
      return digest(pixmap.getPixels());
    } finally {
      pixmap.destroy();
    }
  };
  eachDrawnImage(page, (image, ctm) => {
    try {
      const mask = image.getMask();
      try {
        found.push(`${ctm.join(" ")} ${image.getWidth()}x${image.getHeight()} ${pixels(image)} ${mask === null ? "" : pixels(mask)}`);
      } finally {
        mask?.destroy();
      }
    } catch {
      failed = true;
    }
  });
  if (failed) throw new Error("A picture could not be read");
  return found;
}

/** Applies one Redact annotation, an area a quad point, that takes text only, by `method`. */
function takeText(page: mupdf.PDFPage, areas: readonly Box[], method: number): void {
  page.createAnnotation("Redact").setQuadPoints(areas.map(({ x0, y0, x1, y1 }): mupdf.Quad => [x0, y0, x1, y0, x0, y1, x1, y1]));
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, method);
}

/**
 * T31 on one page where T30 found a layer. First, text in render mode 3 or with no opacity goes,
 * over each picture's area. Then every found letter still there goes, one area a letter, with any
 * other letter such an area touches, as MuPDF removes a letter an area reaches into. Neither pass
 * takes pictures or drawings.
 */
function deleteOn(page: mupdf.PDFPage, pictures: readonly Box[], glyphs: readonly PageGlyph[], found: readonly PageGlyph[]): { readonly touched: PageGlyph[]; readonly lost: boolean } {
  takeText(page, pictures, REDACT_TEXT_REMOVE_INVISIBLE);
  // What is left beyond the letters that stay is found letters the first pass left: a found letter
  // is told from a visible one at its place, the same character, only by count.
  const others = less(glyphs, found);
  const areas = less(glyphsOf(page, READING_OPTIONS), others).map(({ box }) => box);
  if (areas.length === 0) return { touched: [], lost: false };
  const touched = others.filter((glyph) => glyph.c.trim() !== "" && areas.some((area) => overlap(area, glyph.body) || inside(area, centre(glyph.box))));
  takeText(page, areas, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  return { touched, lost: less(touched, glyphsOf(page, READING_OPTIONS)).length > 0 };
}

/**
 * T30 and T31 over the document: on each page that draws a picture, the foreign layer found and
 * deleted. Records `foreign-text-layer`, and `text-over-foreign-layer` when a letter that showed
 * went with it. Throws when a page cannot be judged, so the file is refused.
 */
export function deleteForeignLayers(document: mupdf.PDFDocument, removed: Set<RemovalKind>): ForeignLayers {
  const layers = new Map<number, ForeignPage>();
  for (let index = 0; index < document.countPages(); index++) {
    withPdfPage(document, index, (page) => {
      const drawn = drawnOn(page);
      if (drawn.pictures.length === 0) return;
      const glyphs = glyphsOf(page, READING_OPTIONS);
      const found = foundOn(page, glyphs, drawn);
      if (found.length === 0) return;
      const pictures = picturesOf(page);
      const { touched, lost } = deleteOn(page, drawn.pictures, glyphs, found);
      removed.add("foreign-text-layer");
      if (lost) removed.add("text-over-foreign-layer");
      layers.set(index, { found, touched, pictures });
    });
  }
  return layers;
}
