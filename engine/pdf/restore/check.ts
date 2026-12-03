// Restore's check (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7, "The rest"): each
// value reads back where it was written, and no other character on its page was removed or moved.
import type * as mupdf from "mupdf";
import type { Box, PageIndex } from "../../model/geometry";
import { around, quadCorners } from "../geometry";
import { glyphsOf, missingGlyphs, movedGlyphs, type PageGlyph } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { readsBack } from "../replace";
import { withPage } from "../text";
import { level, type Placed } from "./place";

/**
 * The areas of the Redact annotations the AI's file already held on a page, which a redaction
 * carries out too (decision 43): each quad's box, or the rectangle of one with no quads.
 */
export function ownRedactions(document: mupdf.PDFDocument, index: PageIndex): Box[] {
  const page = document.loadPage(index);
  try {
    return page.getAnnotations().flatMap((annotation) => {
      if (annotation.getType() !== "Redact") return [];
      const quads = annotation.hasQuadPoints() ? annotation.getQuadPoints() : [];
      if (quads.length > 0) return quads.map((quad) => around(quadCorners(quad)));
      const [x0, y0, x1, y1] = annotation.getRect();
      return [around([[x0, y0], [x1, y1]])];
    });
  } finally {
    page.destroy();
  }
}

/**
 * The stand-ins on one page of `restored` that fail the check, against the same page of `original`.
 * A value that does not read back where it was drawn fails. A character of the original that no
 * removed area or redaction of the file's own touches, and that is gone or moved, fails every
 * stand-in whose ink is level with it, or every stand-in of the page when none is.
 */
function pageFailures(original: readonly PageGlyph[], restored: readonly PageGlyph[], placed: readonly Placed[], own: readonly Box[]): Placed[] {
  const failed = new Set(placed.filter(({ drawn, value }) => !readsBack(restored, drawn, value)));
  const exempt = [...placed.map(({ area }) => area), ...own];
  for (const glyph of [...missingGlyphs(original, restored, exempt), ...movedGlyphs(original, restored, exempt)]) {
    const blamed = placed.filter(({ area, direction }) => level(area, glyph.body, direction));
    for (const each of blamed.length > 0 ? blamed : placed) failed.add(each);
  }
  return [...failed];
}

/** The stand-ins of `placed` that fail the check in `restored`, with `own` the areas of the original's own Redact annotations by page. */
export function failures(original: mupdf.Document, restored: mupdf.Document, placed: readonly Placed[], own: ReadonlyMap<PageIndex, readonly Box[]>): Set<Placed> {
  const failed = new Set<Placed>();
  for (const [page, onPage] of Map.groupBy(placed, ({ page }) => page)) {
    const before = withPage(original, page, (each) => glyphsOf(each, READING_OPTIONS));
    const after = withPage(restored, page, (each) => glyphsOf(each, READING_OPTIONS));
    for (const each of pageFailures(before, after, onPage, own.get(page) ?? [])) failed.add(each);
  }
  return failed;
}
