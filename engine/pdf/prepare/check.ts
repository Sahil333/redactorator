// Preparation step 9: the working copy checked against the user's file with MuPDF alone.
import type * as mupdf from "mupdf";
import { glyphsOf, missingGlyphs, movedGlyphs, type PageGlyph } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { checkStructure } from "../structure";
import { pagesOf, withPage } from "../text";
import { less, type ForeignLayers, type ForeignPage } from "./foreign";
import { placesOf } from "./pictures";
import type { PrepareRefusal } from "./refusal";

/** The page's letters that show inside its visible area, which preparation must keep where they are. */
function shownGlyphs(page: mupdf.Page): PageGlyph[] {
  const [x0, y0, x1, y1] = page.getBounds();
  return glyphsOf(page, READING_OPTIONS).filter(({ box }) => box.x1 > x0 && box.x0 < x1 && box.y1 > y0 && box.y0 < y1);
}

/**
 * T31's last check on a page where a foreign layer was deleted: every letter T30 found is gone, no
 * other letter is gone but those an area touched, and every picture is drawn where it was. That
 * no picture's pixels changed is judged at the passes (`pictures.ts`), where only text is deleted.
 */
function layerGone(before: readonly PageGlyph[], after: readonly PageGlyph[], { found, touched, places }: ForeignPage, working: mupdf.Page): boolean {
  const kept = less(less(before, found), touched);
  if (missingGlyphs(kept, after, []).length > 0 || movedGlyphs(kept, after, []).length > 0) return false;
  // What the working copy has beyond the letters kept, as flattening adds letters, holds none T30 found.
  const added = less(after, kept);
  if (less(found, added).length < found.length) return false;
  const now = placesOf(working);
  return now.length === places.length && now.every((place, index) => place === places[index]);
}

/**
 * Where the working copy fails the check, or undefined when it keeps every letter the original
 * draws on its visible pages at the same place and passes the structural check. Letters flattening
 * added are not compared. On a page in `foreign`, the letters of the foreign layer are gone instead,
 * and its pictures where they were.
 */
export function checkPrepared(original: mupdf.PDFDocument, working: mupdf.PDFDocument, foreign: ForeignLayers): PrepareRefusal | undefined {
  if (working.countPages() !== original.countPages()) return { step: "check" };
  for (const index of pagesOf(original)) {
    const before = withPage(original, index, shownGlyphs);
    const layer = foreign.get(index);
    const well = withPage(working, index, (page) => {
      const after = shownGlyphs(page);
      if (layer !== undefined) return layerGone(before, after, layer, page);
      return missingGlyphs(before, after, []).length === 0 && movedGlyphs(before, after, []).length === 0;
    });
    if (!well) return { step: "check", page: index };
  }
  return checkStructure(working) === undefined ? undefined : { step: "structure" };
}
