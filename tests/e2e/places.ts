// What a PDF's first page holds, read in the test with MuPDF: its text, and where a word is, as the
// outside checker's regions. Restore's tests use it to say where a stand-in was.
import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import type { PointBox } from "./app";
import type { Region } from "./oracle";

/** The text of the first page of the PDF at `file`, as MuPDF reads it. */
export function pageText(file: string): string {
  const text = new mupdf.PDFDocument(readFileSync(file)).loadPage(0).toStructuredText("preserve-whitespace");
  const read = text.asText();
  text.destroy();
  return read;
}

/**
 * Where each place of `standIn` on the input's first page is, and where its value may be written:
 * from its first letter up to the next letter on its line, or the page's edge, at its full height.
 * In PDF user space, as the outside checker reads it.
 */
export function placesOf(input: string, standIn: string): Region[] {
  const document = new mupdf.PDFDocument(readFileSync(input));
  const page = document.loadPage(0);
  const [, , width, height] = page.getBounds();
  const chars: { c: string; quad: mupdf.Quad }[] = [];
  const text = page.toStructuredText("preserve-whitespace");
  text.walk({ onChar: (c, _origin, _font, _size, quad) => chars.push({ c, quad }) });
  text.destroy();
  const all = chars.map(({ c }) => c).join("");
  // A digit or underscore that touches the place on its line, or a letter before it, makes it part of
  // something longer; a letter after it is the rest of a word whose start was marked.
  const touches = (index: number, from: number, side: "before" | "after") => {
    const char = chars[index];
    const place = chars[from];
    if (char === undefined || place === undefined || !(side === "before" ? /[\p{L}\p{N}_]/u : /[\p{N}_]/u).test(char.c)) return false;
    // A quad's left edge is at its index 0 and its right edge at 2.
    return Math.abs(side === "before" ? char.quad[2] - place.quad[0] : char.quad[0] - place.quad[2]) < 1;
  };
  const regions: Region[] = [];
  for (let at = all.indexOf(standIn); at !== -1; at = all.indexOf(standIn, at + 1)) {
    // Only the stand-in itself: not PERSON_1 inside PERSON_10 or MY_PERSON_1.
    if (touches(at - 1, at, "before") || touches(at + standIn.length, at + standIn.length - 1, "after")) continue;
    const own = chars.slice(at, at + standIn.length);
    const [first] = own;
    if (first === undefined) continue;
    const [top, bottom] = [Math.min(...own.map(({ quad }) => quad[1])), Math.max(...own.map(({ quad }) => quad[5]))];
    const next = chars.slice(at + standIn.length).find(({ c, quad }) => c.trim() !== "" && Math.abs(quad[5] - first.quad[5]) < 1);
    regions.push({ page: 1, box: [first.quad[0], height - bottom, next?.quad[0] ?? width, height - top] });
  }
  return regions;
}

/** Every place of the whole word or words `text`, or with `inWords` of its letters inside words too, written so, in the PDF at `file`: its 1-based page and its box in the app's convention. */
export function wordPlaces(file: string, text: string, inWords = false): { readonly page: number; readonly box: PointBox }[] {
  const document = new mupdf.PDFDocument(readFileSync(file));
  return Array.from({ length: document.countPages() }, (_, index) => index).flatMap((index) => {
    const chars: { c: string; quad: mupdf.Quad }[] = [];
    const read = document.loadPage(index).toStructuredText("preserve-whitespace");
    read.walk({ onChar: (c, _origin, _font, _size, quad) => chars.push({ c, quad }), endLine: () => chars.push({ c: "\n", quad: [0, 0, 0, 0, 0, 0, 0, 0] }) });
    read.destroy();
    const isWord = (at: number) => /[\p{L}\p{N}]/u.test(chars[at]?.c ?? "");
    const all = chars.map(({ c }) => c).join("");
    return [...all.matchAll(new RegExp(text, "g"))].flatMap(({ index: at }) => {
      const quads = chars.slice(at, at + text.length).map(({ quad }) => quad);
      const box: PointBox = [Math.min(...quads.map((quad) => quad[0])), Math.min(...quads.map((quad) => quad[1])), Math.max(...quads.map((quad) => quad[2])), Math.max(...quads.map((quad) => quad[5]))];
      return !inWords && (isWord(at - 1) || isWord(at + text.length)) ? [] : [{ page: index + 1, box }];
    });
  });
}
