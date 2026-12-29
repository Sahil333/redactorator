// The fifth layer of D20 in docs/designs/pseudonyms-and-restore.md: the app's own check of a
// pseudonymised page (rule 4), as docs/designs/ocr-and-images.md, T35, left it. A stand-in that does
// not show or read back is left as written; a letter left in its box or on its line still refuses.
// Each page is built in memory and written by the real writer.
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Edit, OcrRange } from "../../model/document";
import { isPageIndex, pointBox, type PagePoint, type Quad } from "../../model/geometry";
import { rangeText } from "../../model/pageText";
import { isStandIn } from "../../model/standIns";
import { glyphsOf, overlap } from "../glyphs";
import { READING_OPTIONS } from "../readingOptions";
import { readText, withPage, withPdfPage } from "../text";
import { ownLinesShow } from "../visible";
import { checkCodes, checkRules } from "../../model/check";
import { writeAndCheck, WriteRefused } from "./index";

type Rules = Parameters<typeof writeAndCheck>[6];
type Written = ReturnType<typeof writeAndCheck>;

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
  // The shading as a pattern, for a stroke or an image mask painted with it.
  const shaded = document.addObject({ Type: "Pattern", PatternType: 2, Shading: shading });
  // A soft mask that lets everything through, and an image mask of one pixel, for clips that are not paths.
  const mask = document.addStream("1 g 0 0 612 792 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792], Group: { S: "Transparency", CS: "DeviceGray" } });
  const masked = document.addObject({ Type: "ExtGState", SMask: { Type: "Mask", S: "Luminosity", G: mask } });
  const stencil = document.addStream("\0", { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ImageMask: true, BitsPerComponent: 1 });
  // The value's first letter again, inside a pattern, for a letter of the value the deletion leaves.
  const left = patternLetter(document, font, "B", [72 + widthOf("Received from "), 700]);
  // An "x" just past the end of "Copy to Rosamund Okafor" on a line turned 5 degrees from (72, 600).
  const [cos, sin] = [Math.cos((5 * Math.PI) / 180), Math.sin((5 * Math.PI) / 180)];
  const past = widthOf("Copy to Rosamund Okafor") + 0.5;
  const leaning = patternLetter(document, font, "x", [72 + past * cos, 600 + past * sin], `${cos} ${sin} ${-sin} ${cos}`);
  document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font }, Shading: { Sh0: shading }, Pattern: { P0: pattern, P1: left.pattern, P2: leaning.pattern, P3: shaded }, ExtGState: { GS0: masked }, XObject: { Im0: stencil } }), content.replace("LEFT", left.paint).replace("LEANING_X", leaning.paint.replace("/P1", "/P2"))));
  // A new document's catalog holds an Info of MuPDF's own, which no cleaned file may keep.
  document.getTrailer().get("Root").delete("Info");
  return document.saveToBuffer("").asUint8Array().slice();
}

/** Writes `content` with `value` marked as one stretch whose stand-in is PERSON_1, and checks it. */
function pseudonymise(content: string, value = "Benedict Ashcombe") {
  const bytes = build(content);
  const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
  const [page, standIn] = [0, "PERSON_1"];
  if (original === null || !isPageIndex(page) || !isStandIn(standIn)) throw new Error("Not a PDF");
  const { text } = withPage(original, page, readText);
  const start = text.chars.map(({ c }) => c).join("").indexOf(value);
  const end = start + value.length;
  const edit: Edit = { kind: "standIn", standIn, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
  return (rules: Rules) => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map(), false, rules);
}

/** The refusal `write` throws under `rules`. */
function thrown(write: (rules: Rules) => Written, rules: Rules): WriteRefused {
  try {
    write(rules).output.destroy();
  } catch (error) {
    if (error instanceof WriteRefused) return error;
    throw error;
  }
  throw new Error("The file was not refused");
}

/**
 * A file `write` makes that fails a rule of the check, both ways (docs/designs/warn-never-refuse.md):
 * under the rules as they are, it is given out with a finding of that code and place; with that
 * rule's switch set to "refuse", it is refused as before, which is returned. A write that makes no
 * file at all is refused under any rules.
 */
function refusal(write: (rules: Rules) => Written): WriteRefused {
  let given: Written;
  try {
    given = write(checkRules);
  } catch (error) {
    if (!(error instanceof WriteRefused)) throw error;
    expect(checkCodes, "a rule of the check refused under rules that only warn").not.toContain(error.code);
    return error;
  }
  given.output.destroy();
  const [first] = given.warnings.findings;
  if (first === undefined) throw new Error("The file was given out, and the check found nothing");
  const refused = thrown(write, { ...checkRules, [first.code]: "refuse" });
  expect(given.warnings.findings).toContainEqual({ code: refused.code, ...refused.data });
  return refused;
}

/** The text of the written page, white space aside. */
const readOut = (output: mupdf.PDFDocument) => withPage(output, 0, (page) => readText(page).text.chars.map(({ c }) => c).join("").replace(/\s/g, ""));

describe("the check's rule 4", () => {
  test("passes a stand-in that is written and shows, with no finding, and reports where it is drawn", () => {
    const { written, output, warnings } = pseudonymise(LINE)(checkRules);
    output.destroy();
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
    expect(warnings).toEqual({ findings: [], more: 0 });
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
    const { written, output, warnings } = pseudonymise(content)(checkRules);
    expect(warnings.findings).toEqual([]);
    expect(readOut(output)).toBe("ReceivedfromPERSON_1today.");
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
    output.destroy();
  });

  test("deletes a value in text the patch writes no stand-in for, a stencil, and writes nothing in its place", () => {
    const { written, output } = pseudonymise("BT /F1 12 Tf 7 Tr 72 700 Td (Received from Benedict Ashcombe today.) Tj ET")(checkRules);
    expect(readOut(output)).toBe("Receivedfromtoday.");
    expect(written).toEqual([]);
    output.destroy();
  });

  test("refuses a letter of the value left inside the stand-in's box, on a typed page, with the page and the value's line box", () => {
    // Only "no letter left" sees it: "stray letter" leaves out a letter centred in a stand-in's box.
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

  // The shading states no bounds of its own, so only the clipping paths it is painted through hold it.
  const OVER = "q 150 688 110 24 re W n /Sh0 sh Q";
  const CLEAR = "q 150 600 110 24 re W n";
  test.each([
    ["through a clipping path clear of the value", `${CLEAR} /Sh0 sh Q 0 g ${LINE}`],
    ["through a clipping path that reaches the value, inside one clear of it", `q 150 600 110 24 re W n q 150 590 110 130 re W n /Sh0 sh Q Q 0 g ${LINE}`],
    // Each of these clips ends inside the clipping path, which must still hold the shading painted after it.
    ["inside a clipping path clear of the value, after a stroke painted with one there", `${CLEAR} /Pattern CS /P3 SCN 4 w 150 612 m 260 612 l S /Sh0 sh Q 0 g ${LINE}`],
    ["inside a clipping path clear of the value, after text painted with one there", `${CLEAR} BT /Pattern cs /P3 scn /F1 12 Tf 150 605 Td (Hi) Tj ET /Sh0 sh Q 0 g ${LINE}`],
    ["inside a clipping path clear of the value, after text stroked with one there", `${CLEAR} BT /Pattern CS /P3 SCN 1 Tr /F1 12 Tf 150 605 Td (Hi) Tj ET /Sh0 sh Q 0 g ${LINE}`],
    ["inside a clipping path clear of the value, after an image mask painted with one there", `${CLEAR} q /Pattern cs /P3 scn 110 0 0 24 150 600 cm /Im0 Do Q /Sh0 sh Q 0 g ${LINE}`],
    ["inside a clipping path clear of the value, after one under a soft mask there", `${CLEAR} q /GS0 gs /Sh0 sh Q /Sh0 sh Q 0 g ${LINE}`],
  ])("rule 7 passes a value on a page that paints a shading %s", (_, content) => {
    const { output, warnings } = pseudonymise(content)(checkRules);
    output.destroy();
    expect(warnings.findings).toEqual([]);
  });

  test.each([
    ["with no clipping path", `/Sh0 sh 0 g ${LINE}`],
    ["through a clipping path over the value, after one clear of it has ended", `q 150 600 110 24 re W n /Sh0 sh Q ${OVER} 0 g ${LINE}`],
    ["through a clipping path of two parts, one of them over the value", `q 150 600 110 24 re 150 688 110 24 re W n /Sh0 sh Q 0 g ${LINE}`],
    ["through text clear of the value, whose reach is not known", `q BT 7 Tr /F1 12 Tf 72 600 Td (Heading) Tj ET /Sh0 sh Q 0 g ${LINE}`],
    ["as the colour of a stroke clear of the value, whose reach is not known", `/Pattern CS /P3 SCN 4 w 150 600 m 260 600 l S 0 g ${LINE}`],
    ["through a clipping path over the value, after one clear of it under a soft mask has ended", `q /GS0 gs 150 600 110 24 re W n /Sh0 sh Q ${OVER} 0 g ${LINE}`],
    ["through a clipping path over the value, after an image mask painted with one has ended", `q /Pattern cs /P3 scn 110 0 0 24 150 600 cm /Im0 Do Q ${OVER} 0 g ${LINE}`],
  ])("rule 7 refuses a value on a page that paints a shading %s", (_, content) => {
    expect(refusal(pseudonymise(content)).code).toBe("drawing-under-value");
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
    const { output } = writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false, checkRules);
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
    const { output, written } = writeAndCheck(original, bytes, edits, { colour: "#000000", label: false }, ocr, false, checkRules);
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
    const refused = refusal((rules) => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false, rules));
    expect(refused.code).toBe("extra-text-removed");
  });

  test("ranges that do not fit the page's text stop the write: the layer could not be found", () => {
    const bytes = scan(`${PICTURE} ${layer(3)}`);
    const { original, page, text } = opened(bytes);
    const past = text.chars.length + 5;
    const ranges: OcrRange[] = [{ start: past - 3, end: past, quad: [[72, 180], [100, 180], [100, 192], [72, 192]] }];
    expect(refusal((rules) => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, new Map([[page, ranges]]), false, rules)).code).toBe("apply-failed");
  });

  test("a letter of the layer left in the file refuses it", () => {
    // Drawn text where the ranges say our layer is: the layer's removal keeps it, as it shows.
    const bytes = scan(`${PICTURE} ${layer(0)}`);
    const { original, ocr } = opened(bytes);
    expect(refusal((rules) => writeAndCheck(original, bytes, [], { colour: "#000000", label: false }, ocr, false, rules)).code).toBe("check-failed");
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
    return (rules: Rules) => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map([[page, ranges]]), false, rules);
  }

  /** The turn, in degrees, from the first to the last letter left on the written page. */
  const turnOf = (output: mupdf.PDFDocument) => {
    const glyphs = withPage(output, 0, (page) => glyphsOf(page, READING_OPTIONS)).filter(({ c }) => c.trim() !== "");
    const [first, last] = [glyphs[0], glyphs.at(-1)];
    if (first === undefined || last === undefined) throw new Error("No letters");
    return (Math.atan2(first.origin[1] - last.origin[1], last.origin[0] - first.origin[0]) * 180) / Math.PI;
  };

  test("prints a box's type along the line, and the check reads it back there", () => {
    const { output } = written("")(checkRules);
    const read = withPage(output, 0, (page) => readText(page).text.chars.map(({ c }) => c).join("").replace(/\s/g, ""));
    expect(read).toBe("[PERSON]");
    // The type's letters run along the line: its last letter lower on the page than its first, by the turn.
    expect(turnOf(output)).toBeCloseTo(DEGREES, 0);
    output.destroy();
  });

  test("writes a stand-in along the line in Pseudonymise, at the word's place, and the rest of the layer goes (T27, T36)", () => {
    const { output, written: standIns } = written("", "Pseudonymise")(checkRules);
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
    return (rules: Rules) => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true }, new Map(), false, rules);
  }

  test("at 5 degrees, Redact deletes the name under a box that leans with the line, its type along it, and keeps the words beside it, also from a mark that starts at the space before it", () => {
    for (const space of [false, true]) {
      const { output } = turned(5, "Redact", { space })(checkRules);
      expect(readOut(output)).toBe("Copytoandthebank.[PERSON]");
      const type = withPage(output, 0, (page) => glyphsOf(page, READING_OPTIONS)).filter(({ c }) => "[PERSON]".includes(c));
      const [first, last] = [type[0], type.at(-1)];
      if (first === undefined || last === undefined) throw new Error("No type");
      expect((Math.atan2(first.origin[1] - last.origin[1], last.origin[0] - first.origin[0]) * 180) / Math.PI).toBeCloseTo(5, 0);
      output.destroy();
    }
  });

  test("at 5 degrees, Pseudonymise deletes the name and keeps the words beside it, with nothing in its place", () => {
    const { output, written } = turned(5, "Pseudonymise")(checkRules);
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

// Rule 4 without "other ink" (docs/designs/ocr-and-images.md, T35, as the author narrowed it on 16
// December 2026): another letter's ink reaching a stand-in's box no longer refuses the file. A letter
// of the value left behind still does, wherever it lies, on a typed page and on a scan.
describe("rule 4 without other ink", () => {
  /** A line of words in Helvetica at 12 points, its baseline starting at `at` in PDF user space. */
  type Line = { readonly words: readonly string[]; readonly at: readonly [number, number] };
  /** A letter drawn again inside a pattern, which the deletion does not reach. */
  type Left = { readonly c: string; readonly at: readonly [number, number] };
  type Kind = "typed" | "scan";

  /** Where the `letter`th letter of `word` on `line` starts. */
  function letterAt({ words, at: [x, y] }: Line, word: string, letter = 0): [number, number] {
    const before = words.slice(0, words.indexOf(word)).map((each) => `${each} `).join("");
    return [x + widthOf(before + word.slice(0, letter)), y];
  }

  /**
   * One page of `lines`: drawn, or as our OCR layer over a striped picture, one text object a word
   * in render mode 3, a space after each word but the last of its line. `left` is drawn on a typed
   * page at the letter's very place; on a scan half a point along it, so that it is no letter of
   * our layer by the stored ranges.
   */
  function page(kind: Kind, lines: readonly Line[], left?: Left): Uint8Array {
    const document = new mupdf.PDFDocument();
    const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    const stripes = Uint8Array.from({ length: 64 * 64 }, (_, at) => (at % 2 === 0 ? 120 : 220));
    const picture = document.addRawStream(stripes, { Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceGray", BitsPerComponent: 8 });
    const pattern = left === undefined ? undefined : patternLetter(document, font, left.c, [left.at[0] + (kind === "scan" ? 0.5 : 0), left.at[1]]);
    const text =
      kind === "typed"
        ? lines.map(({ words, at: [x, y] }) => `BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${words.join(" ")}) Tj ET`)
        : lines.flatMap((line) =>
            line.words.map((word, at) => {
              const [x, y] = letterAt(line, word);
              return `BT /F1 12 Tf 3 Tr 1 0 0 1 ${x} ${y} Tm ${at < line.words.length - 1 ? `[(${word}) ( ) 0] TJ` : `(${word}) Tj`} ET`;
            }),
          );
    const picturePaint = kind === "scan" ? "q 612 0 0 792 0 0 cm /Im Do Q" : "";
    const resources = { Font: { F1: font }, XObject: { Im: picture }, ...(pattern === undefined ? {} : { Pattern: { P1: pattern.pattern } }) };
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject(resources), `${picturePaint} ${pattern?.paint ?? ""} ${text.join("\n")}`));
    document.getTrailer().get("Root").delete("Info");
    return document.saveToBuffer("").asUint8Array().slice();
  }

  /**
   * Writes `lines` in Pseudonymise with each of `values`, a run of words from its first to its last,
   * marked as a stretch of its own whose stand-in is PERSON_1, PERSON_2 and on; on a scan, every word
   * is a word of our layer, its quad its letters' box.
   */
  function pseudonymised(kind: Kind, lines: readonly Line[], values: readonly (readonly [string, string])[], left?: Left) {
    const bytes = page(kind, lines, left);
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const at = 0;
    if (original === null || !isPageIndex(at)) throw new Error("Not a PDF");
    const { text } = withPage(original, at, readText);
    const read = text.chars.map(({ c }) => c).join("");
    const startOf = (word: string) => {
      const found = read.indexOf(word);
      if (found === -1) throw new Error(`No word ${word}`);
      return found;
    };
    const ranges: OcrRange[] = lines.flatMap(({ words }) =>
      words.map((word) => {
        const start = startOf(word);
        const boxes = text.chars.slice(start, start + word.length).flatMap(({ box }) => (box === undefined ? [] : [box]));
        const [x0, y0, x1, y1] = [Math.min(...boxes.map((b) => b.x0)), Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.x1)), Math.max(...boxes.map((b) => b.y1))];
        return { start, end: start + word.length, quad: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] };
      }),
    );
    const edits = values.map(([first, last], unit): Edit => {
      const [start, end] = [startOf(first), startOf(last) + last.length];
      const standIn = `PERSON_${unit + 1}`;
      if (!isStandIn(standIn)) throw new Error("Not a stand-in");
      return { kind: "standIn", standIn, parts: [{ page: at, start, end, text: rangeText(text, start, end) }] };
    });
    return (rules: Rules) => writeAndCheck(original, bytes, edits, { colour: "#000000", label: true }, kind === "scan" ? new Map([[at, ranges]]) : new Map(), false, rules);
  }

  // "Benedict Ashcombe" is longer than PERSON_1, so its last letters lie past the stand-in's end.
  const ONE_LINE: readonly Line[] = [{ words: ["Paid", "to", "Benedict", "Ashcombe"], at: [72, 600] }];
  const TWO_LINES: readonly Line[] = [
    { words: ["Paid", "to", "Benedict", "Ashcombe"], at: [72, 600] },
    { words: ["Hollingsworth", "today."], at: [72, 586] },
  ];
  const [first, second] = [ONE_LINE[0], TWO_LINES[1]];
  if (first === undefined || second === undefined) throw new Error("No line");
  const NAME = ["Benedict", "Ashcombe"] as const;
  const LONG_NAME = ["Benedict", "Hollingsworth"] as const;

  const positions = [
    ["centred in the stand-in's box", ONE_LINE, NAME, { c: "B", at: letterAt(first, "Benedict") }, true],
    ["past the stand-in's end, in the value's removal areas", ONE_LINE, NAME, { c: "c", at: letterAt(first, "Ashcombe", 3) }, false],
    ["at the end of a value longer than its stand-in", ONE_LINE, NAME, { c: "e", at: letterAt(first, "Ashcombe", 7) }, false],
    ["on the second line of a value that runs over two lines", TWO_LINES, LONG_NAME, { c: "H", at: letterAt(second, "Hollingsworth") }, false],
  ] as const;

  test.each(positions.flatMap(([where, lines, value, left, inBox]) => (["typed", "scan"] as const).map((kind) => [where, kind, lines, value, left, inBox] as const)))(
    "a letter of the value left %s, on a %s page, refuses the file",
    (_, kind, lines, value, left, inBox) => {
      // Written without it, the same marks make a file: the refusal is the letter's. The letter's
      // centre, about a quarter of its size above its baseline, is where the case says.
      const { output, written } = pseudonymised(kind, lines, [value])(checkRules);
      output.destroy();
      const box = written[0]?.box;
      const [x, y] = [left.at[0] + (kind === "scan" ? 0.5 : 0) + widthOf(left.c) / 2, 792 - left.at[1] - 3];
      expect(box !== undefined && x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1).toBe(inBox);
      expect(refusal(pseudonymised(kind, lines, [value], left))).toMatchObject({ code: "stand-in-missing", data: { page: 0 } });
    },
  );

  /** The letters of each stand-in written on the page, by stand-in. */
  function standInLetters(output: mupdf.PDFDocument, standIns: readonly string[]) {
    const glyphs = withPage(output, 0, (each) => glyphsOf(each, READING_OPTIONS)).filter(({ c }) => c.trim() !== "");
    return standIns.map((standIn) => {
      const start = glyphs.findIndex((_, at) => [...standIn].every((c, offset) => glyphs[at + offset]?.c === c));
      return glyphs.slice(start, start + standIn.length);
    });
  }

  // Two values on neighbouring lines of a scan, each its own stand-in, written at the word box's
  // height (T36): the measurement of 16 December 2026 found every refusal of a Pseudonymise on the
  // probes' scans to be such a pair, refused by "other ink" alone.
  test.each([
    ["whose boxes overlap, their letters clear of each other", 11, false],
    ["whose letters truly touch", 8, true],
  ] as const)("two stand-ins on neighbouring lines of a scan %s are both written", (_, pitch, touch) => {
    const lines: Line[] = [
      { words: ["Copy", "to", "Rosamund", "Okafor"], at: [72, 600] },
      { words: ["Desmond", "Achterberg", "signed"], at: [72, 600 - pitch] },
    ];
    const { output, written } = pseudonymised("scan", lines, [["Rosamund", "Okafor"], ["Desmond", "Achterberg"]])(checkRules);
    expect(written).toMatchObject([{ standIn: "PERSON_1" }, { standIn: "PERSON_2" }]);
    expect(readOut(output)).toBe("PERSON_1PERSON_2");
    const [upper, lower] = standInLetters(output, ["PERSON_1", "PERSON_2"]);
    // A letter's body runs from its baseline to cap height: Helvetica's capitals fill it.
    const touching = (upper ?? []).some((a) => (lower ?? []).some((b) => overlap(a.body, b.body)));
    expect(touching).toBe(touch);
    output.destroy();
  });

  test("a box drawn over the end of a value prints its type over the value's removal areas, and the file is written", () => {
    // The type is judged under its box, by the rule on text under a box, not as a letter left.
    const bytes = build(LINE);
    const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
    const [page, standIn] = [0, "PERSON_1"];
    if (original === null || !isPageIndex(page) || !isStandIn(standIn)) throw new Error("Not a PDF");
    const { text } = withPage(original, page, readText);
    const start = text.chars.map(({ c }) => c).join("").indexOf("Benedict Ashcombe");
    const ashcombe = 72 + widthOf("Received from Benedict ");
    const box = pointBox(ashcombe, 78, ashcombe + widthOf("Ashcombe"), 96);
    if (box === undefined) throw new Error("Not a box");
    const edits: Edit[] = [
      { kind: "standIn", standIn, parts: [{ page, start, end: start + 17, text: rangeText(text, start, start + 17) }] },
      { kind: "box", page, box, label: "Person" },
    ];
    const { output, written } = writeAndCheck(original, bytes, edits, { colour: "#000000", label: true }, new Map(), false, checkRules);
    expect(readOut(output)).toContain("[PERSON]");
    expect(written).toMatchObject([{ standIn: "PERSON_1" }]);
    output.destroy();
  });

  test("a kept word on the line below, whose ink a stand-in longer than its value reaches, is written and kept", () => {
    // What the author gave up on 16 December 2026: a stand-in written touching, or over, a kept
    // neighbour is no longer refused. Here PERSON_1 runs on past "Ann", over the start of the line
    // below, set 10 points lower, whose letters reach up into the stand-in's box.
    const lines: Line[] = [
      { words: ["Paid", "to", "Ann"], at: [72, 700] },
      { words: ["Kept", "words"], at: [140, 690] },
    ];
    const { output, written } = pseudonymised("typed", lines, [["Ann", "Ann"]])(checkRules);
    expect(written).toMatchObject([{ standIn: "PERSON_1" }]);
    expect(readOut(output)).toBe("PaidtoPERSON_1Keptwords");
    // The kept line's letters, on its baseline, 102 points down the page: the stand-in's box reaches them.
    const kept = withPage(output, 0, (each) => glyphsOf(each, READING_OPTIONS)).filter(({ c, origin }) => c.trim() !== "" && Math.abs(origin[1] - 102) < 0.5);
    expect(kept.map(({ c }) => c).join("")).toBe("Keptwords");
    const box = written[0]?.box;
    expect(box !== undefined && kept.some(({ body }) => overlap(box, body))).toBe(true);
    output.destroy();
  });
});

// A stand-in wider than its value, at the end of a line inside a clipping path: whatever the clip's
// shape, all of it is written where the clip shows it.
describe("a stand-in's room inside a clipping path", () => {
  const ADA = "BT /F1 12 Tf 72 700 Td (Paid to Ada) Tj ET";
  const start = 72 + widthOf("Paid to ");
  const rectangle = (x0: number, x1: number, y = 690) => `${x0} ${y} ${x1 - x0} 24 re`;
  test.each([
    ["a rectangle", `q ${rectangle(60, start + 40)} W n ${ADA} Q`, 40],
    ["a rectangle inside a wider one", `q ${rectangle(60, 400)} W n q ${rectangle(60, start + 40)} W n ${ADA} Q Q`, 40],
    ["a rectangle that ends inside the value's last letter", `q ${rectangle(60, start + widthOf("Ada") - 2)} W n ${ADA} Q`, widthOf("Ada") - 2],
    ["two rectangles that touch, seen as one", `q ${rectangle(60, start + 10)} ${rectangle(start + 10, start + 50)} W n ${ADA} Q`, 50],
    ["two rectangles a hairline apart, seen as one", `q ${rectangle(60, start + 10)} ${rectangle(start + 10.2, start + 50)} W n ${ADA} Q`, 50],
    // A slant of a quarter puts the capitals' tops, three quarters of 12 points up, 2.25 points further along.
    ["a rectangle, on a line slanted as a made-up italic", `q ${rectangle(60, start + 40)} W n BT /F1 12 Tf 1 0 .25 1 72 700 Tm (Paid to Ada) Tj ET Q`, 37.75],
    ["a rectangle a line, another line's reaching further", `q ${rectangle(60, start + 40)} ${rectangle(60, 400, 660)} W n ${ADA} Q`, 40],
    ["a rectangle with a hole past the value", `q ${rectangle(60, 400)} ${rectangle(start + 45, start + 80)} W* n ${ADA} Q`, 45],
    // The edge crosses the line at the height of the stand-in's capitals, 9 points up, before it crosses the baseline.
    ["an edge that slants back over the line", `q 60 690 m ${start + 59} 690 l ${start + 35} 714 l 60 714 l h W n ${ADA} Q`, 40],
    ["a curve", `q 60 700 m 60 760 ${start + 40} 760 ${start + 40} 700 c ${start + 40} 640 60 640 60 700 c h W n ${ADA} Q`, undefined],
    ["a clip that hides a first copy of the line, then one that shows the second", `q 0 0 50 50 re W n ${ADA} Q q ${rectangle(60, start + 40)} W n ${ADA} Q`, 40],
    ["a clip that has ended before the line", `q ${rectangle(60, start + 40)} W n Q ${ADA}`, widthOf("PERSON_1")],
  ])("ends at %s", (_, content, room) => {
    const { written, output } = pseudonymise(content, "Ada")(checkRules);
    const letters = withPage(output, 0, (page) => glyphsOf(page, READING_OPTIONS)).filter(({ box }) => box.x0 > start - 1);
    const shown = withPage(output, 0, (page) => ownLinesShow(page, letters, letters));
    output.destroy();
    expect(letters.map(({ c }) => c).join("")).toBe("PERSON_1");
    expect(shown).toEqual(letters.map(() => true));
    const width = (written[0]?.box.x1 ?? 0) - start;
    if (room === undefined) expect(width).toBeLessThan(40);
    else expect(width).toBeCloseTo(room, 1);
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
    return (rules: Rules) => writeAndCheck(original, bytes, edits, { colour: "#000000", label: true }, new Map(), false, rules);
  }

  test("a copy of a value's first letter, 0.6 points along it, centred in the value's own stand-in's box, refuses the file", () => {
    // Since slice S7 such a file was written with the copy in it: the copy is not where the page had a letter.
    const content = `BT /F1 12 Tf 72 700 Td (Paid to B) Tj ET PAINT BT /F1 12 Tf ${72 + widthOf("Paid to B")} 700 Td (enedict Ashcombe today.) Tj ET`;
    const { output } = written(page(content), ["Benedict Ashcombe"])(checkRules);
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
    const { output, written: standIns } = written(page(content), values)(checkRules);
    output.destroy();
    expect(standIns).toMatchObject([{ standIn: "PERSON_1" }, { standIn: "PERSON_2" }]);
    expect(refusal(written(page(content, { c: "B", at: [b + dx, 700 + dy] }), values))).toMatchObject({ code: "stand-in-missing", data: { page: 0 } });
  });
});
