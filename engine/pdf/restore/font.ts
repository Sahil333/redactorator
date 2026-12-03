// The font a restored value is written in (docs/designs/pseudonyms-and-restore.md, D9): one font of
// the MuPDF build for each script, embedded with its map back to Unicode, and the value in that
// font's two-byte codes for patch 0006's /ReplaceCodes (vendor/mupdf/README.md).
import * as mupdf from "mupdf";
import type { ReplacementFont } from "../replace";

/**
 * The scripts restore writes, each in one font of the build: Helvetica for Latin, Greek and
 * Cyrillic, Droid Sans Fallback for Chinese, Japanese and Korean. Han, kana and Hangul count as one
 * script here, as a Japanese or Korean name mixes them.
 */
const SCRIPTS = [
  { letters: /\p{Script=Latin}/u, font: "Helvetica" },
  { letters: /\p{Script=Greek}/u, font: "Helvetica" },
  { letters: /\p{Script=Cyrillic}/u, font: "Helvetica" },
  { letters: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u, font: "zh-Hans" },
] as const;

/** A character of no script of its own, such as a digit, punctuation or a space. */
const COMMON = /^\p{Script=Common}$/u;

const loaded = new Map<string, mupdf.Font>();

/** A font of the build, by the name MuPDF loads it by; each is loaded once. */
function builtIn(name: string): mupdf.Font {
  const font = loaded.get(name) ?? new mupdf.Font(name);
  loaded.set(name, font);
  return font;
}

/**
 * The name of the font `value` is written in: its script's, or Helvetica's for a value of digits
 * and punctuation alone. Undefined, so the value is not restored, when it holds characters of two
 * scripts, of a script no font of the build writes, or one its font lacks.
 */
export function fontNameFor(value: string): string | undefined {
  const scripts = new Set([...value].filter((c) => !COMMON.test(c)).map((c) => SCRIPTS.find(({ letters }) => letters.test(c))));
  const [script, ...others] = scripts;
  if (others.length > 0 || (scripts.size > 0 && script === undefined)) return undefined;
  const name = script?.font ?? "Helvetica";
  return [...value].every((c) => builtIn(name).encodeCharacter(c) !== 0) ? name : undefined;
}

/** Each character's advance in font `name`, in thousandths of an em, as `ReplacementFont` takes it. */
export function advanceIn(name: string): ReplacementFont["advance"] {
  const font = builtIn(name);
  return (c) => font.advanceGlyph(font.encodeCharacter(c)) * 1000;
}

/** `value` in the two-byte codes of font `name` as `addFont` embeds it (Identity-H): its glyph numbers. */
export const codesOf = (name: string, value: string): number[] =>
  [...value].flatMap((c) => {
    const glyph = builtIn(name).encodeCharacter(c);
    return [glyph >> 8, glyph & 0xff];
  });

const hex = (codes: readonly number[]) => codes.map((code) => code.toString(16).padStart(2, "0")).join("");

/**
 * Font `name` embedded in `document` with its map back to Unicode, holding only the glyphs of
 * `values`: it is subset in a scratch document and copied in, so a value in Chinese adds some
 * kilobytes, not the font's megabytes, and nothing of the AI's own fonts is touched.
 */
export function embedded(document: mupdf.PDFDocument, name: string, values: readonly string[]): ReplacementFont {
  const font = builtIn(name);
  const scratch = new mupdf.PDFDocument();
  try {
    const shown = values.map((value) => `<${hex(codesOf(name, value))}> Tj`).join(" ");
    scratch.insertPage(-1, scratch.addPage([0, 0, 100, 100], 0, scratch.addObject({ Font: { F: scratch.addFont(font) } }), `BT /F 10 Tf ${shown} ET`));
    scratch.subsetFonts();
    const object = document.graftObject(scratch.findPage(0).get("Resources").get("Font").get("F"));
    return { object, advance: advanceIn(name) };
  } finally {
    scratch.destroy();
  }
}
