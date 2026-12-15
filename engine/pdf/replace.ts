// Writing a new text where MuPDF's redaction removes a character, through patch 0006
// (vendor/mupdf/README.md): the room the text may take, the four keys a Redact annotation carries,
// and the test that the text reads back where it was written (docs/designs/pseudonyms-and-restore.md,
// D5 and D7). The writer and restore share it; each brings its own font.
import * as mupdf from "mupdf";
import type { Box } from "../model/geometry";
import { transform, type Point } from "./geometry";
import { centre, inside, SAME_PLACE, type PageGlyph } from "./glyphs";

/** A font a new text is written in: its PDF font dictionary, and each character's advance in thousandths of an em. */
export interface ReplacementFont {
  readonly object: mupdf.PDFObject;
  readonly advance: (c: string) => number;
}

// The width of a space in Helvetica, as a share of the font size: the gap kept before what follows a new text.
const WORD_SPACE = 0.278;

/** The width `text` takes in `font` at `size` points, unsqueezed. */
export const naturalWidth = (advance: ReplacementFont["advance"], text: string, size: number): number =>
  ([...text].reduce((sum, c) => sum + advance(c), 0) / 1000) * size;

/**
 * The room for a new text along its line, from where its run starts (D5): up to one word space
 * before `next`, the first thing ahead of it on its line, or with nothing ahead, up to one font size
 * before `edge`, the page's edge. All are distances along the line from the run's start. The room
 * is never narrower than the run.
 */
export function room(run: number, next: number | undefined, edge: number, size: number): number {
  return Math.max(run, next === undefined ? edge - size : next - WORD_SPACE * size);
}

/**
 * Puts patch 0006's keys on a Redact annotation, before it is applied: write `text` in `font`, at
 * the character whose origin is `at` (page space), squeezed into `width` points if it is wider.
 */
export function putReplacement(
  document: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  annotation: mupdf.PDFAnnotation,
  replacement: { readonly text: string; readonly font: ReplacementFont; readonly at: Point; readonly width: number },
): void {
  // The patch reads /ReplaceAt in the page's unrotated user space.
  const [x, y] = transform(mupdf.Matrix.invert(page.getTransform()), replacement.at);
  const keys = annotation.getObject();
  keys.put("ReplaceText", document.newString(replacement.text));
  keys.put("ReplaceFont", replacement.font.object);
  keys.put("ReplaceAt", [x, y]);
  keys.put("ReplaceWidth", replacement.width);
}

/** Whether the letters centred in `box`, white space aside, spell `text`: a new text reads back where it was written. */
export function readsBack(glyphs: readonly PageGlyph[], box: Box, text: string): boolean {
  const visible = (letters: string) => letters.replace(/\s/g, "");
  return visible(glyphs.filter((glyph) => inside(box, centre(glyph.box))).map((glyph) => glyph.c).join("")) === visible(text);
}

/**
 * The letters a new text was written as: the run of `glyphs`, in the order they are read, whose
 * first starts at `at`, the origin it was written at, and that spells `text`, white space aside.
 * Undefined when no such run is there.
 */
export function writtenLetters(glyphs: readonly PageGlyph[], at: Point, text: string): PageGlyph[] | undefined {
  const letters = glyphs.filter((glyph) => glyph.c.trim() !== "");
  const wanted = [...text.replace(/\s/g, "")];
  const first = letters.findIndex(
    (glyph, index) =>
      Math.abs(glyph.origin[0] - at[0]) <= SAME_PLACE &&
      Math.abs(glyph.origin[1] - at[1]) <= SAME_PLACE &&
      wanted.every((c, offset) => letters[index + offset]?.c === c),
  );
  return first === -1 ? undefined : letters.slice(first, first + wanted.length);
}
