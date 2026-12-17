import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { PageText } from "../model/document";
import type { PagePoint, Quad } from "../model/geometry";
import type { PageWord } from "../ocr-protocol/messages";
import { layerStep } from "./layer";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url)));
// A level scan of three pages, a picture drawn over each whole page, and no text.
const scan = fixture("ocr-scan.pdf");

/** A word `width` long and `height` high whose lower start is `at`, its line turned `degrees` clockwise on the page. */
function wordAt(text: string, at: PagePoint, width: number, height: number, degrees: number, line: number): PageWord {
  const angle = (degrees * Math.PI) / 180;
  const along: PagePoint = [Math.cos(angle), Math.sin(angle)];
  const up: PagePoint = [Math.sin(angle), -Math.cos(angle)];
  const move = ([x, y]: PagePoint, [dx, dy]: PagePoint, by: number): PagePoint => [x + dx * by, y + dy * by];
  const lowerStart = at;
  const lowerEnd = move(at, along, width);
  const quad: Quad = [move(lowerStart, up, height), move(lowerEnd, up, height), lowerEnd, lowerStart];
  return { text, quad, line, score: 0.9 };
}

/** Words of one line from `start`, each `gap` after the one before, each 12 pt high and as wide as its share of the widths. */
function line(texts: readonly string[], start: PagePoint, degrees: number, gap: number, lineNumber: number): PageWord[] {
  const angle = (degrees * Math.PI) / 180;
  let along = 0;
  return texts.map((text, at) => {
    const width = 9 * text.length + at;
    const word = wordAt(text, [start[0] + along * Math.cos(angle), start[1] + along * Math.sin(angle)], width, 12, degrees, lineNumber);
    along += width + gap;
    return word;
  });
}

/** The letters of a range of a page's text. */
const lettersOf = (text: PageText, start: number, end: number) =>
  text.chars
    .slice(start, end)
    .map(({ c }) => c)
    .join("");

/** The box of letter `at` of `count` in a quad: from `from` to `to` along its line, by default its equal part. */
function letterBox([upperStart, upperEnd, lowerEnd, lowerStart]: Quad, at: number, count: number, from = at / count, to = (at + 1) / count) {
  const lerp = ([ax, ay]: PagePoint, [bx, by]: PagePoint, t: number): PagePoint => [ax + (bx - ax) * t, ay + (by - ay) * t];
  const corners = [lerp(upperStart, upperEnd, from), lerp(upperStart, upperEnd, to), lerp(lowerStart, lowerEnd, from), lerp(lowerStart, lowerEnd, to)];
  return {
    x0: Math.min(...corners.map(([x]) => x)),
    y0: Math.min(...corners.map(([, y]) => y)),
    x1: Math.max(...corners.map(([x]) => x)),
    y1: Math.max(...corners.map(([, y]) => y)),
  };
}

/** How far apart two boxes are at their farthest side, or infinitely far when the first is missing. */
const apart = (read: PageText["chars"][number]["box"], expected: ReturnType<typeof letterBox>) =>
  read === undefined ? Infinity : Math.max(Math.abs(read.x0 - expected.x0), Math.abs(read.y0 - expected.y0), Math.abs(read.x1 - expected.x1), Math.abs(read.y1 - expected.y1));

function layered(pages: readonly (readonly PageWord[])[], bytes = scan) {
  const result = layerStep(bytes, pages);
  if (result === undefined) throw new Error("The layer step failed");
  return result;
}

describe("layerStep", () => {
  test.each([0, 2, 5])("reads each letter back with its character, and within half a point its box, on a line at %i degrees", (degrees) => {
    const words = line(["Zażółć", "Ștefan", "€1.250,00", "Łódź"], [100, 200], degrees, 4, 0);
    const { texts, unplaced } = layered([words]);
    expect(unplaced).toEqual([]);
    const [page] = texts;
    const ranges = page?.ocrWords ?? [];
    expect(ranges).toHaveLength(words.length);
    for (const [at, word] of words.entries()) {
      const range = ranges[at];
      if (page === undefined || range === undefined) throw new Error("No range");
      expect(lettersOf(page, range.start, range.end)).toBe(word.text);
      expect(range.quad).toEqual(word.quad);
      const count = [...word.text].length;
      for (let letter = 0; letter < count; letter++) {
        const read = page.chars[range.start + letter]?.box;
        const expected = letterBox(word.quad, letter, count);
        expect(read && Math.max(Math.abs(read.x0 - expected.x0), Math.abs(read.y0 - expected.y0), Math.abs(read.x1 - expected.x1), Math.abs(read.y1 - expected.y1))).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test.each([0, 2, 5])("reads each letter of a word with edges back at its own place, on a line at %i degrees (T47)", (degrees) => {
    // Letters of uneven widths, the narrow "i" and "l" among wide ones, and a word of one letter with no edges.
    const [wide, narrow, one] = line(["MUTHU/SBIN", "illicit", "&"], [100, 200], degrees, 4, 0);
    if (wide === undefined || narrow === undefined || one === undefined) throw new Error("No words");
    const words = [
      { ...wide, edges: [0.12, 0.25, 0.36, 0.49, 0.55, 0.66, 0.77, 0.83, 0.9] },
      { ...narrow, edges: [0.08, 0.16, 0.24, 0.44, 0.52, 0.8] },
      one,
    ];
    const { texts, unplaced } = layered([words]);
    expect(unplaced).toEqual([]);
    const [page] = texts;
    if (page === undefined) throw new Error("No page");
    for (const [at, word] of words.entries()) {
      const range = page.ocrWords?.[at];
      if (range === undefined) throw new Error("No range");
      expect(lettersOf(page, range.start, range.end)).toBe(word.text);
      expect(range.edges).toEqual(word.edges);
      const shares = [0, ...(word.edges ?? []), 1];
      const count = shares.length - 1;
      const offBy = Array.from({ length: count }, (_, letter) => apart(page.chars[range.start + letter]?.box, letterBox(word.quad, letter, count, shares[letter], shares[letter + 1])));
      expect(Math.max(...offBy)).toBeLessThanOrEqual(0.5);
    }
    // One space between the words, as without edges.
    const [first, second] = page.ocrWords ?? [];
    if (first === undefined || second === undefined) throw new Error("No range");
    expect(lettersOf(page, first.end, second.start)).toBe(" ");
  });

  test("reads one space between neighbouring words of a line, those whose boxes touch included, and none after its last word", () => {
    // Gaps of none at all, a little, and the words' height (M0, section 3.1).
    const words = [...line(["Touching", "boxes"], [100, 200], 0, 0, 0), ...line(["Narrow", "gap"], [100, 300], 2, 1, 1), ...line(["Wide", "gap"], [100, 400], 5, 12, 2)];
    const { texts } = layered([words]);
    const [page] = texts;
    const ranges = page?.ocrWords ?? [];
    for (const [first, second] of [
      [0, 1],
      [2, 3],
      [4, 5],
    ] as const) {
      const [a, b] = [ranges[first], ranges[second]];
      if (page === undefined || a === undefined || b === undefined) throw new Error("No range");
      expect(lettersOf(page, a.end, b.start)).toBe(" ");
    }
    const last = ranges[1];
    if (page === undefined || last === undefined) throw new Error("No range");
    expect(page.chars[last.end]?.c).toBe("\n");
  });

  test("leaves out of the layer a word that does not read back, records it, and keeps the rest", () => {
    // MuPDF.js reads a letter beyond the Basic Multilingual Plane back cut short (M0, section 3.2).
    const words = line(["Total", "𝑢nit", "due"], [100, 200], 0, 4, 0);
    const { texts, unplaced } = layered([[], words]);
    expect(unplaced).toEqual([{ page: 1, word: 1 }]);
    const page = texts[1];
    const ranges = page?.ocrWords ?? [];
    if (page === undefined) throw new Error("No page");
    expect(ranges.map(({ start, end }) => lettersOf(page, start, end))).toEqual(["Total", "due"]);
    expect(page.chars.some(({ c }) => c === "n")).toBe(false);
  });

  test("writes nothing a drawing of the page shows, and keeps every page's other text and pictures", () => {
    const words = line(["Claim", "number"], [100, 200], 2, 4, 0);
    const { bytes, texts } = layered([words, [], []]);
    const draw = (data: Uint8Array) => {
      const document = new mupdf.PDFDocument(data);
      try {
        return document.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB).getPixels().slice();
      } finally {
        document.destroy();
      }
    };
    expect(draw(bytes)).toEqual(draw(scan));
    expect(texts).toHaveLength(3);
    expect(texts[1]).toEqual({ chars: [] });
  });

  test("fails when writing the layer would change how a picture or the page's own content is stored", () => {
    // A working copy whose content stream is stored uncompressed, which the layer's save compresses.
    const typed = new mupdf.PDFDocument();
    const font = typed.addSimpleFont(new mupdf.Font("Helvetica"));
    const resources = typed.newDictionary();
    resources.put("Font", typed.newDictionary());
    resources.get("Font").put("F", font);
    typed.insertPage(-1, typed.addPage([0, 0, 612, 792], 0, resources, "BT /F 12 Tf 100 580 Td (Hello) Tj ET"));
    const bytes = typed.saveToBuffer("").asUint8Array().slice();
    typed.destroy();
    expect(layerStep(bytes, [line(["Claim"], [100, 300], 0, 4, 0)])).toBeUndefined();
  });
});
