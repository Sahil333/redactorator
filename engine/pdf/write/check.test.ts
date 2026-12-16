// The fifth layer of D20 in docs/designs/pseudonyms-and-restore.md: the app's own check of a
// pseudonymised page (rule 4), as docs/designs/ocr-and-images.md, T35, left it. A stand-in that does
// not show or read back is left as written; a letter left in its box or on its line still refuses.
// Each page is built in memory and written by the real writer.
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Edit, OcrRange } from "../../model/document";
import { isPageIndex, type PagePoint, type Quad } from "../../model/geometry";
import { rangeText } from "../../model/pageText";
import { isStandIn } from "../../model/standIns";
import { glyphsOf } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { readText, withPage, withPdfPage } from "../text";
import { writeAndCheck, WriteRefused } from "./index";

const LINE = "BT /F1 12 Tf 72 700 Td (Received from Benedict Ashcombe today.) Tj ET";
const helvetica = new mupdf.Font("Helvetica");
/** The width of `text` in Helvetica at 12 points. */
const widthOf = (text: string) => [...text].reduce((sum, c) => sum + helvetica.advanceGlyph(helvetica.encodeCharacter(c.codePointAt(0) ?? 0)), 0) * 12;

/**
 * A tiling pattern of one cell the page's size that draws `letter` in Helvetica at 12 points with
 * its baseline starting at (x, y), and the content that paints it through a small square there.
 * MuPDF's redaction does not reach text inside a pattern, so the letter stays where it was.
 */
function patternLetter(document: mupdf.PDFDocument, font: mupdf.PDFObject, letter: string, [x, y]: readonly [number, number], matrix = "1 0 0 1") {
  const pattern = document.addStream(`BT /F1 12 Tf 0 g ${matrix} ${x} ${y} Tm (${letter}) Tj ET`, {
    Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 612, 792], XStep: 612, YStep: 792, Resources: { Font: { F1: font } },
  });
  return { pattern, paint: `q /Pattern cs /P1 scn ${x - 2} ${y - 4} 14 16 re f Q` };
}

/** A one-page PDF in Helvetica drawing `content`. */
function build(content: string): Uint8Array {
  const document = new mupdf.PDFDocument();
  const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
  // An axial shading from grey to white across the value, for a name painted as one.
  const shading = document.addObject({ ShadingType: 2, ColorSpace: "DeviceGray", Coords: [150, 0, 260, 0], Function: document.addObject({ FunctionType: 2, Domain: [0, 1], C0: [0.5], C1: [1], N: 1 }) });
  // A tiling pattern whose cell is a small square, for a name painted as one.
  const pattern = document.addStream("0 0 4 4 re f", { Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 8, 8], XStep: 8, YStep: 8, Resources: {} });
  // The value's first letter again, inside a pattern, for a letter of the value the deletion leaves.
  const left = patternLetter(document, font, "B", [72 + widthOf("Received from "), 700]);
  // An "x" just past the end of "Copy to Rosamund Okafor" on a line turned 5 degrees from (72, 600).
  const [cos, sin] = [Math.cos((5 * Math.PI) / 180), Math.sin((5 * Math.PI) / 180)];
  const past = widthOf("Copy to Rosamund Okafor") + 0.5;
  const leaning = patternLetter(document, font, "x", [72 + past * cos, 600 + past * sin], `${cos} ${sin} ${-sin} ${cos}`);
  document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font }, Shading: { Sh0: shading }, Pattern: { P0: pattern, P1: left.pattern, P2: leaning.pattern } }), content.replace("LEFT", left.paint).replace("LEANING_X", leaning.paint.replace("/P1", "/P2"))));
  // A new document's catalog holds an Info of MuPDF's own, which no cleaned file may keep.
  document.getTrailer().get("Root").delete("Info");
  return document.saveToBuffer("").asUint8Array().slice();
}

/** Writes `content` with "Benedict Ashcombe" marked as one stretch whose stand-in is PERSON_1, and checks it. */
function pseudonymise(content: string) {
  const bytes = build(content);
  const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
  const [page, standIn] = [0, "PERSON_1"];
  if (original === null || !isPageIndex(page) || !isStandIn(standIn)) throw new Error("Not a PDF");
  const { text } = withPage(original, page, readText);
  const start = text.chars.map(({ c }) => c).join("").indexOf("Benedict Ashcombe");
  const end = start + "Benedict Ashcombe".length;
  const edit: Edit = { kind: "standIn", standIn, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
  return () => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map(), false);
}

/** The refusal `write` throws. */
function refusal(write: () => unknown): WriteRefused {
  try {
    write();
  } catch (error) {
    if (error instanceof WriteRefused) return error;
    throw error;
  }
  throw new Error("The file was not refused");
}

/** The text of the written page, white space aside. */
const readOut = (output: mupdf.PDFDocument) => withPage(output, 0, (page) => readText(page).text.chars.map(({ c }) => c).join("").replace(/\s/g, ""));

describe("the check's rule 4", () => {
  test("passes a stand-in that is written and shows, and reports where it is drawn", () => {
    const { written, output } = pseudonymise(LINE)();
    output.destroy();
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
  });

  // T35: "shows" and "reads back" no longer refuse a file.
  test.each([
    ["under a filled shape drawn after it", `${LINE} 0.5 g 150 690 120 25 re f`],
    ["hidden by a shape over it, an underline running through its box", `${LINE} 0 g 72 698 m 400 698 l S 1 g 150 690 120 25 re f`],
    ["drawn in the colour of what is behind it", `1 g ${LINE}`],
    ["drawn almost in the colour behind it", `0.97 g ${LINE}`],
    ["whose last letters a shape drawn after it covers", `${LINE} 1 g 190 690 20 20 re f`],
    ["most of whose height a shape drawn after it covers", `${LINE} 1 g 140 698 140 9 re f`],
  ])("leaves as written a stand-in %s, with no value left", (_, content) => {
    const { written, output } = pseudonymise(content)();
    expect(readOut(output)).toBe("ReceivedfromPERSON_1today.");
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
    output.destroy();
  });

  test("deletes a value in text the patch writes no stand-in for, a stencil, and writes nothing in its place", () => {
    const { written, output } = pseudonymise("BT /F1 12 Tf 7 Tr 72 700 Td (Received from Benedict Ashcombe today.) Tj ET")();
    expect(readOut(output)).toBe("Receivedfromtoday.");
    expect(written).toEqual([]);
    output.destroy();
  });

  test("refuses a letter of the value left inside the stand-in's box, on a typed page, with the page and the value's line box", () => {
    // Without the rule, the pattern under the value would refuse the file by rule 7 instead.
    const refused = refusal(pseudonymise(`${LINE} LEFT`));
    expect(refused.code).toBe("stand-in-missing");
    expect(refused.data).toMatchObject({ page: 0, boxes: [{ y0: expect.any(Number) }] });
  });

  test("rule 7 refuses a value on a shape painted through a clipping path, as a name filled with a gradient is", () => {
    const refused = refusal(pseudonymise(`q 150 688 m 260 688 l 205 712 l h W n 0.8 g 0 0 612 792 re f Q 0 g ${LINE}`));
    expect(refused.code).toBe("drawing-under-value");
  });

  test("rule 7 refuses a value on a shading painted under it", () => {
    expect(refusal(pseudonymise(`q 150 688 110 24 re W n /Sh0 sh Q 0 g ${LINE}`)).code).toBe("drawing-under-value");
  });

  test("rule 7 refuses a value on an area filled with a tiling pattern", () => {
    expect(refusal(pseudonymise(`q /Pattern cs /P0 scn 150 688 110 24 re f Q 0 g ${LINE}`)).code).toBe("drawing-under-value");
  });
});

// Phase 7, slice S2: a scan with our OCR layer over it (docs/designs/ocr-and-images.md, T26, T27,
// T34). The layer is written as the layer step writes it: one text object a word, render mode 3, a
// space after each word but the last of its line. Which letters are the layer's comes from the
// ranges given, as the stored page text gives them, never from the font.
describe("a page with our OCR layer", () => {
  const WORDS = ["Claim", "Desmond", "Achterberg"];
  // A picture over the whole page, striped, so a region left unblanked is not one colour.
  const PICTURE = "q 612 0 0 792 0 0 cm /Im Do Q";
  const layer = (render: number) =>
    WORDS.map((word, at) => `BT /F1 12 Tf ${render} Tr 1 0 0 1 ${72 + 70 * at} 600 Tm ${at < WORDS.length - 1 ? `[(${word}) ( ) 0] TJ` : `(${word}) Tj`} ET`).join("\n");
  // A typed stamp inside the box of "Claim", drawn.
  const STAMP = "BT /F1 5 Tf 0 Tr 0 g 1 0 0 1 75 601 Tm (PAID) Tj ET";

  function scan(content: string): Uint8Array {
    const document = new mupdf.PDFDocument();
    const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    const stripes = Uint8Array.from({ length: 64 * 64 }, (_, at) => (at % 2 === 0 ? 120 : 220));
    const picture = document.addRawStream(stripes, { Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceGray", BitsPerComponent: 8 });
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font }, XObject: { Im: picture } }), content));
    document.getTrailer().get("Root").delete("Info");
    return document.saveToBuffer("").asUint8Array().slice();
  }

  /** The page's text and the ranges of the layer's words in it, each with its box's corners as its quad. */
  function opened(bytes: Uint8Array) {
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const page = 0;
    if (original === null || !isPageIndex(page)) throw new Error("Not a PDF");
    const { text } = withPage(original, page, readText);
    const read = text.chars.map(({ c }) => c).join("");
    const ranges: OcrRange[] = WORDS.map((word) => {
      const start = read.indexOf(word);
      const boxes = text.chars.slice(start, start + word.length).flatMap(({ box }) => (box === undefined ? [] : [box]));
      const [x0, y0, x1, y1] = [Math.min(...boxes.map((b) => b.x0)), Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.x1)), Math.max(...boxes.map((b) => b.y1))];
      return { start, end: start + word.length, quad: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] };
    });
    const range = (word: string) => {
      const found = ranges[WORDS.indexOf(word)];
      if (found === undefined) throw new Error("No word");
      return found;
    };
    return { original, page, text, ocr: new Map([[page, ranges]]), range };
  }

  const readOut = (output: mupdf.PDFDocument) => withPage(output, 0, (page) => readText(page).text.chars.map(({ c }) => c).join("").replace(/\s/g, ""));

  test("a page with no mark leaves with no layer, and keeps its typed text and stamp", () => {
    const bytes = scan(`${PICTURE} ${STAMP} BT /F1 12 Tf 72 300 Td (Typed line) Tj ET ${layer(3)}`);
    const { original, ocr } = opened(bytes);
    const { output } = writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false);
    expect(readOut(output)).toBe("PAIDTypedline");
    output.destroy();
  });

  test("a marked word of the layer goes, the rest of the layer goes, a stand-in on a typed word stays, and the box over the word leans with it", () => {
    const bytes = scan(`${PICTURE} ${STAMP} ${LINE} ${layer(3)}`);
    const { original, page, text, ocr, range } = opened(bytes);
    const desmond = range("Desmond");
    const read = text.chars.map(({ c }) => c).join("");
    const start = read.indexOf("Benedict Ashcombe");
    const [standIn] = ["PERSON_1"];
    if (!isStandIn(standIn)) throw new Error("Not a stand-in");
    const edits: Edit[] = [
      { kind: "text", page, start: desmond.start, end: desmond.end, text: "Desmond", label: "Person" },
      { kind: "standIn", standIn, parts: [{ page, start, end: start + 17, text: rangeText(text, start, start + 17) }] },
    ];
    const { output, written } = writeAndCheck(original, bytes, edits, { colour: "#000000", label: false }, ocr, false);
    expect(readOut(output)).toBe("ReceivedfromPERSON_1today.PAID");
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
    // The box over the word is drawn as a path round its padded region: a quarter of its height
    // further at each end than the word.
    const content = withPdfPage(output, 0, (each) => {
      const contents = each.getObject().get("Contents");
      return Array.from({ length: contents.length }, (_, at) => contents.get(at).readStream().asString()).join("\n");
    });
    const [[x0, y0], , [, y1]] = desmond.quad;
    const height = y1 - y0;
    expect(content).toContain(`${(x0 - 0.25 * height).toFixed(3)} ${(y0 - 0.1 * height).toFixed(3)} m`);
    output.destroy();
  });

  test("a letter that is not the layer's, lying inside a word box, is judged as today: one the layer's removal takes refuses the file", () => {
    // A letter of another invisible text, not ours, inside the box of "Achterberg": taking our
    // layer out also takes it, and no rule lets a letter that is not ours go.
    const bytes = scan(`${PICTURE} BT /F1 5 Tf 3 Tr 1 0 0 1 216 601 Tm (Q) Tj ET ${layer(3)}`);
    const { original, ocr } = opened(bytes);
    const refused = refusal(() => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false));
    expect(refused.code).toBe("extra-text-removed");
  });

  test("ranges that do not fit the page's text stop the write: the layer could not be found", () => {
    const bytes = scan(`${PICTURE} ${layer(3)}`);
    const { original, page, text } = opened(bytes);
    const past = text.chars.length + 5;
    const ranges: OcrRange[] = [{ start: past - 3, end: past, quad: [[72, 180], [100, 180], [100, 192], [72, 192]] }];
    expect(refusal(() => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, new Map([[page, ranges]]), false)).code).toBe("apply-failed");
  });

  test("a letter of the layer left in the file refuses it", () => {
    // Drawn text where the ranges say our layer is: the layer's removal keeps it, as it shows.
    const bytes = scan(`${PICTURE} ${layer(0)}`);
    const { original, ocr } = opened(bytes);
    expect(refusal(() => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false)).code).toBe("check-failed");
  });
});

// The type of a box over a word of our layer leans with its line, centred in the box (author,
// 15 December 2026); the check reads it back there, and judges every other letter under the box
// as it judges one under an upright box.
describe("a leaning line of our OCR layer", () => {
  const DEGREES = 5;
  const [cos, sin] = [Math.cos((DEGREES * Math.PI) / 180), Math.sin((DEGREES * Math.PI) / 180)];
  // Each word's baseline start in PDF user space, along one line turned 5 degrees.
  const WORDS = [["Paid", 72], ["to", 104], ["Desmond", 124]] as const;
  const start = (along: number) => [72 + along * cos, 600 + along * sin] as const;
  const layer = WORDS.map(([word, x], at) => {
    const [ux, uy] = start(x - 72);
    const shown = at < WORDS.length - 1 ? `[(${word}) ( ) 0] TJ` : `(${word}) Tj`;
    return `BT /F1 12 Tf 3 Tr ${cos} ${sin} ${-sin} ${cos} ${ux} ${uy} Tm ${shown} ET`;
  }).join("\n");

  /** A word's quad in page space, from its baseline start: from 0.2 of its size below it to 0.8 above. */
  function quadOf(word: string, x: number): Quad {
    const [ux, uy] = start(x - 72);
    const at = (along: number, up: number): PagePoint => [ux + along * cos - up * sin, 792 - (uy + along * sin + up * cos)];
    const width = widthOf(word);
    return [at(0, 9.6), at(width, 9.6), at(width, -2.4), at(0, -2.4)];
  }

  /** "Desmond" marked, boxed with its label in Redact or given PERSON_1 in Pseudonymise. With `left`, its first letter is drawn again, a little to the right, inside a pattern. */
  function written(extra: string, mode: "Redact" | "Pseudonymise" = "Redact", left = false) {
    const document = new mupdf.PDFDocument();
    const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    const stripes = Uint8Array.from({ length: 64 * 64 }, (_, at) => (at % 2 === 0 ? 120 : 220));
    const picture = document.addRawStream(stripes, { Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceGray", BitsPerComponent: 8 });
    // Not at the layer letter's very place, which would make it a letter of the layer by the stored ranges.
    const leftLetter = patternLetter(document, font, "D", start(124 - 72 + 0.5), `${cos} ${sin} ${-sin} ${cos}`);
    const paint = left ? leftLetter.paint : "";
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font }, XObject: { Im: picture }, Pattern: { P1: leftLetter.pattern } }), `q 612 0 0 792 0 0 cm /Im Do Q ${extra} ${paint} ${layer}`));
    document.getTrailer().get("Root").delete("Info");
    const bytes = document.saveToBuffer("").asUint8Array().slice();
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const page = 0;
    if (original === null || !isPageIndex(page)) throw new Error("Not a PDF");
    const { text } = withPage(original, page, readText);
    const read = text.chars.map(({ c }) => c).join("");
    const ranges: OcrRange[] = WORDS.map(([word, x]) => ({ start: read.indexOf(word), end: read.indexOf(word) + word.length, quad: quadOf(word, x) }));
    const desmond = ranges[2];
    if (desmond === undefined) throw new Error("No word");
    const [standIn] = ["PERSON_1"];
    if (!isStandIn(standIn)) throw new Error("Not a stand-in");
    const edit: Edit =
      mode === "Redact"
        ? { kind: "text", page, start: desmond.start, end: desmond.end, text: "Desmond", label: "Person" }
        : { kind: "standIn", standIn, parts: [{ page, start: desmond.start, end: desmond.end, text: "Desmond" }] };
    return () => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map([[page, ranges]]), false);
  }

  /** The turn, in degrees, from the first to the last letter left on the written page. */
  const turnOf = (output: mupdf.PDFDocument) => {
    const glyphs = withPage(output, 0, (page) => glyphsOf(page, READING_OPTIONS)).filter(({ c }) => c.trim() !== "");
    const [first, last] = [glyphs[0], glyphs.at(-1)];
    if (first === undefined || last === undefined) throw new Error("No letters");
    return (Math.atan2(first.origin[1] - last.origin[1], last.origin[0] - first.origin[0]) * 180) / Math.PI;
  };

  test("prints a box's type along the line, and the check reads it back there", () => {
    const { output } = written("")();
    const read = withPage(output, 0, (page) => readText(page).text.chars.map(({ c }) => c).join("").replace(/\s/g, ""));
    expect(read).toBe("[PERSON]");
    // The type's letters run along the line: its last letter lower on the page than its first, by the turn.
    expect(turnOf(output)).toBeCloseTo(DEGREES, 0);
    output.destroy();
  });

  test("writes a stand-in along the line in Pseudonymise, at the word's place, and the rest of the layer goes (T27, T36)", () => {
    const { output, written: standIns } = written("", "Pseudonymise")();
    expect(readOut(output)).toBe("PERSON_1");
    expect(turnOf(output)).toBeCloseTo(DEGREES, 0);
    expect(standIns).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
    // The box it is drawn in holds the word's start.
    const [ux, uy] = start(124 - 72);
    const box = standIns[0]?.box;
    expect(box !== undefined && box.x0 <= ux && ux <= box.x1 && box.y0 <= 792 - uy && 792 - uy <= box.y1).toBe(true);
    output.destroy();
  });

  test("refuses a letter of the value left inside the stand-in's leaning box, on a scan", () => {
    const refused = refusal(written("", "Pseudonymise", true));
    expect(refused).toMatchObject({ code: "stand-in-missing", data: { page: 0 } });
  });

  test("refuses the file when a typed letter not under the word's letters is left under the leaning box", () => {
    // A small drawn letter just past the word's end, inside its padded region, which no letter area takes.
    const [ux, uy] = start(124 - 72 + widthOf("Desmond") + 1);
    const refused = refusal(written(`BT /F1 3 Tf 0 Tr 0 g ${cos} ${sin} ${-sin} ${cos} ${ux} ${uy + 2} Tm (x) Tj ET`));
    // Refused by the rule on text under a box, which names the page only; a layer letter left names its boxes.
    expect(refused).toMatchObject({ code: "check-failed", data: { page: 0 } });
    expect(refused.data?.boxes).toBeUndefined();
  });
});

// A value on a line of typed text turned off a quarter turn (docs/designs/ocr-and-images.md, T28;
// author, 15 December 2026): its text is deleted one area a letter in both modes, and in Redact under
// a box that leans with the line, its type along it. A visible letter beside it that is lost, or a
// kept letter whose ink reaches the leaning box, still refuses the file.
describe("a value on a turned line of typed text", () => {
  /** `line` on a line turned `degrees`, with "Rosamund Okafor" marked, from its space before it with `space`. */
  function turned(degrees: number, mode: "Redact" | "Pseudonymise", { space = false, line = "Copy to Rosamund Okafor and the bank.", extra = "" } = {}) {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    const bytes = build(`BT /F1 12 Tf ${cos} ${sin} ${-sin} ${cos} 72 600 Tm (${line}) Tj ET ${extra}`);
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const [page, standIn] = [0, "PERSON_1"];
    if (original === null || !isPageIndex(page) || !isStandIn(standIn)) throw new Error("Not a PDF");
    const { text } = withPage(original, page, readText);
    const start = text.chars.map(({ c }) => c).join("").indexOf("Rosamund Okafor") - (space ? 1 : 0);
    const end = start + "Rosamund Okafor".length + (space ? 1 : 0);
    const edit: Edit =
      mode === "Redact"
        ? { kind: "text", page, start, end, text: rangeText(text, start, end), label: "Person" }
        : { kind: "standIn", standIn, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
    return () => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map(), false);
  }

  test("at 5 degrees, Redact deletes the name under a box that leans with the line, its type along it, and keeps the words beside it, also from a mark that starts at the space before it", () => {
    for (const space of [false, true]) {
      const { output } = turned(5, "Redact", { space })();
      expect(readOut(output)).toBe("Copytoandthebank.[PERSON]");
      const type = withPage(output, 0, (page) => glyphsOf(page, READING_OPTIONS)).filter(({ c }) => "[PERSON]".includes(c));
      const [first, last] = [type[0], type.at(-1)];
      if (first === undefined || last === undefined) throw new Error("No type");
      expect((Math.atan2(first.origin[1] - last.origin[1], last.origin[0] - first.origin[0]) * 180) / Math.PI).toBeCloseTo(5, 0);
      output.destroy();
    }
  });

  test("at 5 degrees, Pseudonymise deletes the name and keeps the words beside it, with nothing in its place", () => {
    const { output, written } = turned(5, "Pseudonymise")();
    expect(readOut(output)).toBe("Copytoandthebank.");
    expect(written).toEqual([]);
    output.destroy();
  });

  test("in Redact, a kept letter whose ink reaches the leaning box refuses the file", () => {
    // An "x" drawn just past the name's end, inside a pattern, which redaction does not reach: its
    // ink, leaning back over its start, reaches the box's end, and its centre lies outside it.
    const refused = refusal(turned(5, "Redact", { line: "Copy to Rosamund Okafor", extra: "LEANING_X" }));
    expect(refused).toMatchObject({ code: "check-failed", data: { page: 0 } });
  });

  test.each(["Redact", "Pseudonymise"] as const)("at 30 degrees, %s refuses the file: the letters' areas take the \"o\" of \"to\", which is lost", (mode) => {
    const refused = refusal(turned(30, mode));
    expect(refused.code).toBe("extra-text-removed");
    expect(refused.data?.boxes?.length).toBeGreaterThan(0);
  });
});

// "No letter left" as the author widened it on 16 December 2026 (docs/designs/ocr-and-images.md, T35):
// no letter but the stand-ins' own may stay in a stand-in's box or in the value's removal areas,
// whether or not the page had it there. MuPDF's reader takes a copy of a letter drawn within about a
// point of it, straight after it, for the letter itself; a copy inside a pattern, which the deletion
// does not reach, is then read anew in the written file, a fraction of a point from where the letter
// was, and the narrower rule, which knew only a letter at its very place, let it stay.
describe("a copy of a value's letter that the reader took for the letter itself", () => {
  /** `content` in Helvetica at 12 points, with `copy`'s letter drawn again inside a pattern where `PAINT` stands. */
  function page(content: string, copy?: { readonly c: string; readonly at: readonly [number, number] }) {
    const document = new mupdf.PDFDocument();
    const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    const drawn = copy === undefined ? undefined : patternLetter(document, font, copy.c, copy.at);
    const resources = { Font: { F1: font }, ...(drawn === undefined ? {} : { Pattern: { P1: drawn.pattern } }) };
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject(resources), content.replace("PAINT", drawn?.paint ?? "")));
    document.getTrailer().get("Root").delete("Info");
    return document.saveToBuffer("").asUint8Array().slice();
  }

  /** Writes `bytes` in Pseudonymise with each of `values` a stretch of its own, PERSON_1 and on. */
  function written(bytes: Uint8Array, values: readonly string[]) {
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const at = 0;
    if (original === null || !isPageIndex(at)) throw new Error("Not a PDF");
    const { text } = withPage(original, at, readText);
    const read = text.chars.map(({ c }) => c).join("");
    const edits = values.map((value, unit): Edit => {
      const [start, standIn] = [read.indexOf(value), `PERSON_${unit + 1}`];
      if (start === -1 || !isStandIn(standIn)) throw new Error(`No ${value}`);
      return { kind: "standIn", standIn, parts: [{ page: at, start, end: start + value.length, text: rangeText(text, start, start + value.length) }] };
    });
    return () => writeAndCheck(original, bytes, edits, { colour: "#000000", label: true }, new Map(), false);
  }

  test("a copy of a value's first letter, 0.6 points along it, centred in the value's own stand-in's box, refuses the file", () => {
    // Since slice S7 such a file was written with the copy in it: the copy is not where the page had a letter.
    const content = `BT /F1 12 Tf 72 700 Td (Paid to B) Tj ET PAINT BT /F1 12 Tf ${72 + widthOf("Paid to B")} 700 Td (enedict Ashcombe today.) Tj ET`;
    const { output } = written(page(content), ["Benedict Ashcombe"])();
    output.destroy();
    const copy = { c: "B", at: [72 + widthOf("Paid to ") + 0.6, 700] } as const;
    expect(refusal(written(page(content, copy), ["Benedict Ashcombe"]))).toMatchObject({ code: "stand-in-missing", data: { page: 0 } });
  });

  // Two values: "Al", whose stand-in runs on over the next value's letters on its line, and "Benedict"
  // with the line below, set 11 points lower, whose stand-in is written there. "Other ink" alone
  // refused these before the rule was widened: the copy's ink reached the second stand-in's box.
  test.each([
    [0, -0.6],
    [0.4, -0.8],
    [0, -0.3],
  ])("a copy of the second value's first letter, %s and %s points off it, centred in the first value's stand-in's box, refuses the file", (dx, dy) => {
    const b = 72 + widthOf("Paid to Al ");
    const content = `BT /F1 12 Tf 72 700 Td (Paid to Al B) Tj ET PAINT BT /F1 12 Tf ${b + widthOf("B")} 700 Td (enedict) Tj ET BT /F1 12 Tf 72 689 Td (Hollingsworthington today.) Tj ET`;
    const values = ["Al", "Benedict\nHollingsworthington"];
    const { output, written: standIns } = written(page(content), values)();
    output.destroy();
    expect(standIns).toMatchObject([{ standIn: "PERSON_1" }, { standIn: "PERSON_2" }]);
    expect(refusal(written(page(content, { c: "B", at: [b + dx, 700 + dy] }), values))).toMatchObject({ code: "stand-in-missing", data: { page: 0 } });
  });
});
