// Preparation step 9: the working copy checked against the user's file with MuPDF alone.
import type * as mupdf from "mupdf";
import { glyphsOf, missingGlyphs, movedGlyphs, type PageGlyph } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { checkStructure } from "../structure";
import { withPage } from "../text";
import { less, picturesOf, type ForeignLayers, type ForeignPage } from "./foreign";

/** The page's letters that show inside its visible area, which preparation must keep where they are. */
function shownGlyphs(page: mupdf.Page): PageGlyph[] {
  const [x0, y0, x1, y1] = page.getBounds();
  return glyphsOf(page, READING_OPTIONS).filter(({ box }) => box.x1 > x0 && box.x0 < x1 && box.y1 > y0 && box.y0 < y1);
}

/**
 * T31's last check on a page where a foreign layer was deleted: every letter T30 found is gone, no
 * other letter is gone but those an area touched, and every picture is drawn with the same pixels.
 */
function layerGone(before: readonly PageGlyph[], after: readonly PageGlyph[], { found, touched, pictures }: ForeignPage, working: mupdf.Page): boolean {
  const kept = less(less(before, found), touched);
  if (missingGlyphs(kept, after, []).length > 0 || movedGlyphs(kept, after, []).length > 0) return false;
  // What the working copy has beyond the letters kept, as flattening adds letters, holds none T30 found.
  const added = less(after, kept);
  if (less(found, added).length < found.length) return false;
  const now = picturesOf(working);
  return now.length === pictures.length && now.every((picture, index) => picture === pictures[index]);
}

/**
 * Whether the working copy keeps every letter the original draws on its visible pages at the
 * same place, and passes the structural check. Letters flattening added are not compared. On a
 * page in `foreign`, the letters of the foreign layer are gone instead, and its pictures unchanged.
 */
export function preparedWell(original: mupdf.PDFDocument, working: mupdf.PDFDocument, foreign: ForeignLayers): boolean {
  const pages = original.countPages();
  if (working.countPages() !== pages) return false;
  for (let index = 0; index < pages; index++) {
    const before = withPage(original, index, shownGlyphs);
    const layer = foreign.get(index);
    const well = withPage(working, index, (page) => {
      const after = shownGlyphs(page);
      if (layer !== undefined) return layerGone(before, after, layer, page);
      return missingGlyphs(before, after, []).length === 0 && movedGlyphs(before, after, []).length === 0;
    });
    if (!well) return false;
  }
  return checkStructure(working) === undefined;
}
