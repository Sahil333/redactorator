// Another program's text layer over a picture, found and deleted while a file is prepared, whether
// OCR is on or off (docs/designs/ocr-and-images.md, T30 and T31): the app reads the picture itself.
import * as mupdf from "mupdf";
import type { RemovalKind } from "../../model/document";
import type { Box, PageIndex } from "../../model/geometry";
import { around, transform, type Point } from "../geometry";
import { glyphsOf, overlap, SAME_PLACE, sameBaseline, samePlace, type PageGlyph } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { pagesOf, withPdfPage } from "../text";
import { ownLinesShow, visibleLetters } from "../visible";
import { picturesOn, samePictures } from "./pictures";
import { PageFailed } from "./refusal";

// MuPDF's text removal that takes only text not drawn: render mode 3, or filled with no opacity
// (mupdfFacts.test.ts, section 8). MuPDF.js names no constant for it.
const REDACT_TEXT_REMOVE_INVISIBLE = 2;

/** What T30 and T31 did to one page, for the last check (`check.ts`) to judge. */
export interface ForeignPage {
  /** The letters T30 found: not visible, over a picture. Every one must be gone. */
  readonly found: readonly PageGlyph[];
  /** The other letters an area of the second pass touched, which may be gone with the layer. */
  readonly touched: readonly PageGlyph[];
  /** Where each picture the page drew before the passes is drawn, in order: its matrix and size. */
  readonly places: readonly string[];
}

/** The pages where a foreign layer was found, by index. */
export type ForeignLayers = ReadonlyMap<PageIndex, ForeignPage>;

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
    fillText: starts(found.painted),
    strokeText: (text, _stroke, ctm) => starts(found.painted)(text, ctm),
    clipText: starts(found.clipping),
    clipStrokeText: (text, _stroke, ctm) => starts(found.clipping)(text, ctm),
    ignoreText: starts(found.hidden),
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
 * text is judged by four drawings of the area its letters cover (`visible.ts`), and a letter whose
 * box a letter on another line overlaps by its own line's ink, which the area's drawings can't tell
 * from the other line's.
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
  const crossed = crossedOf(judged, glyphs);
  const byLine = ownLinesShow(page, crossed, glyphs);
  if (byLine === undefined) throw new Error("The page could not be drawn");
  const lineVerdicts = new Map(crossed.map((glyph, index) => [glyph, byLine[index]]));
  const rest = judged.filter((glyph) => lineVerdicts.get(glyph) === undefined);
  const areaVerdicts = new Map(rest.length === 0 ? [] : areaShows(page, rest).map((shown, index) => [rest[index], shown]));
  return [...found, ...judged.filter((glyph) => (lineVerdicts.get(glyph) ?? areaVerdicts.get(glyph)) === false)];
}

/** The letters of `judged` whose box overlaps the box of a letter of `glyphs` on another line. */
function crossedOf(judged: readonly PageGlyph[], glyphs: readonly PageGlyph[]): PageGlyph[] {
  const byTop = glyphs.filter((glyph) => glyph.c.trim() !== "").toSorted((a, b) => a.box.y0 - b.box.y0);
  // A loop, not a spread: a page can hold more letters than a call takes arguments.
  let tallest = 0;
  for (const { box } of byTop) tallest = Math.max(tallest, box.y1 - box.y0);
  return judged.filter((glyph) => {
    // Only a letter whose top lies above this one's bottom, and less than the tallest letter above its top, can overlap it.
    let low = 0;
    let high = byTop.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((byTop[middle]?.box.y0 ?? Infinity) < glyph.box.y0 - tallest) low = middle + 1;
      else high = middle;
    }
    for (let at = low; at < byTop.length; at++) {
      const other = byTop[at];
      if (other === undefined || other.box.y0 >= glyph.box.y1) break;
      if (!sameBaseline(other, glyph) && overlap(other.box, glyph.box)) return true;
    }
    return false;
  });
}

/** T30's area test of `letters`: four drawings of the area they reach, on the page at most. */
function areaShows(page: mupdf.Page, letters: readonly PageGlyph[]): boolean[] {
  const [x0, y0, x1, y1] = page.getBounds();
  const reach = around(letters.flatMap(({ box }): Point[] => [[box.x0, box.y0], [box.x1, box.y1]]));
  // Only what the page shows is drawn: a whole page at most.
  const area = around([
    [Math.max(reach.x0, x0), Math.max(reach.y0, y0)],
    [Math.min(reach.x1, x1), Math.min(reach.y1, y1)],
  ]);
  const shown = visibleLetters(page, area, letters.map(({ box }) => box));
  if (shown === undefined) throw new Error("The page could not be drawn");
  return shown;
}

/** Applies one Redact annotation, an area a quad point, that takes text only, by `method`. */
function takeText(page: mupdf.PDFPage, areas: readonly Box[], method: number): void {
  page.createAnnotation("Redact").setQuadPoints(areas.map(({ x0, y0, x1, y1 }): mupdf.Quad => [x0, y0, x1, y0, x0, y1, x1, y1]));
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, method);
}

/**
 * What MuPDF's text removal judges of a letter: its box made smaller by a tenth on each side. An
 * area that meets it, if only at an edge, takes the letter (mupdfFacts.test.ts, section 4).
 */
function judgedBox({ x0, y0, x1, y1 }: Box): Box {
  const [across, down] = [(x1 - x0) / 10, (y1 - y0) / 10];
  return around([
    [x0 + across, y0 + down],
    [x1 - across, y1 - down],
  ]);
}

const meets = (a: Box, b: Box) => Math.min(a.x1, b.x1) >= Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) >= Math.max(a.y0, b.y0);

// How far, in points, an area that takes a found letter stops short of a letter that stays, and
// reaches at least into the found letter's own judged box: MuPDF judges a box from the font's
// height and the advance, which can differ a little from the box the page's text reads.
const CLEAR = 0.05;

/**
 * The area that takes one found letter: its box, cut above and below clear of each letter that
 * stays, as long as it still reaches `CLEAR` into the found letter's own judged box. A line set close above or
 * below a layer letter reaches into its box; a letter beside it, which no cut clears, goes with it.
 */
function areaFor(found: PageGlyph, staying: readonly PageGlyph[]): Box {
  const own = judgedBox(found.box);
  let area = found.box;
  for (const { box } of staying) {
    const theirs = judgedBox(box);
    if (!meets(area, theirs)) continue;
    const above = theirs.y0 + theirs.y1 < own.y0 + own.y1;
    const [y0, y1] = above ? [Math.max(area.y0, theirs.y1 + CLEAR), area.y1] : [area.y0, Math.min(area.y1, theirs.y0 - CLEAR)];
    if (y0 > own.y1 - CLEAR || y1 < own.y0 + CLEAR) continue;
    area = around([
      [area.x0, y0],
      [area.x1, y1],
    ]);
  }
  return area;
}

/**
 * T31 on one page where T30 found a layer. First, text in render mode 3 or with no opacity goes,
 * over each picture's area. Then every found letter still there goes, one area a letter, cut clear
 * of the letters that stay where it can be, with any other letter the area still meets. Neither
 * pass takes pictures or drawings.
 */
function deleteOn(page: mupdf.PDFPage, pictures: readonly Box[], glyphs: readonly PageGlyph[], found: readonly PageGlyph[]): { readonly touched: PageGlyph[]; readonly lost: boolean } {
  takeText(page, pictures, REDACT_TEXT_REMOVE_INVISIBLE);
  // What is left beyond the letters that stay is found letters the first pass left: a found letter
  // is told from a visible one at its place, the same character, only by count.
  const others = less(glyphs, found);
  const staying = others.filter((glyph) => glyph.c.trim() !== "");
  const areas = less(glyphsOf(page, READING_OPTIONS), others).map((glyph) => areaFor(glyph, staying));
  if (areas.length === 0) return { touched: [], lost: false };
  const touched = staying.filter((glyph) => areas.some((area) => meets(area, judgedBox(glyph.box))));
  takeText(page, areas, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  return { touched, lost: less(touched, glyphsOf(page, READING_OPTIONS)).length > 0 };
}

/**
 * T30 and T31 over the document: on each page that draws a picture, the foreign layer found and
 * deleted. Records `foreign-text-layer`, and `text-over-foreign-layer` when a letter that showed
 * went with it. Throws `PageFailed` when a page cannot be judged, or a picture changed under the
 * passes, so the file is refused.
 */
export function deleteForeignLayers(document: mupdf.PDFDocument, removed: Set<RemovalKind>): ForeignLayers {
  const layers = new Map<PageIndex, ForeignPage>();
  for (const index of pagesOf(document)) {
    try {
      withPdfPage(document, index, (page) => {
        const drawn = drawnOn(page);
        if (drawn.pictures.length === 0) return;
        const glyphs = glyphsOf(page, READING_OPTIONS);
        const found = foundOn(page, glyphs, drawn);
        if (found.length === 0) return;
        const pictures = picturesOn(document, page);
        const { touched, lost } = deleteOn(page, drawn.pictures, glyphs, found);
        if (!samePictures(document, page, pictures)) throw new Error("A picture changed while the layer was deleted");
        removed.add("foreign-text-layer");
        if (lost) removed.add("text-over-foreign-layer");
        layers.set(index, { found, touched, places: pictures.places });
      });
    } catch (cause) {
      throw new PageFailed(index, { cause });
    }
  }
  return layers;
}
