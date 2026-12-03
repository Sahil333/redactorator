// Patch 0006 on its own: the first layer of D20 in docs/designs/pseudonyms-and-restore.md. Each case
// builds a page, marks values with Redact annotations that carry the patch's keys, applies the
// redaction for text only with the vendored build, saves, and reads what a reader gets. The cases
// come from the spike's inputs and from the faults its review found
// (docs/designs/pseudonym-inline-spike.md, "The review of the patch").
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";

const PAGE: mupdf.Rect = [0, 0, 612, 300];
const SCALE = 2;
const SAVE = "garbage=4,decompress";
// A marked area stops this far inside its value's glyph boxes, so that MuPDF's deletion, which
// takes a character whose box the area enters by a tenth, does not take a neighbour moved
// closer by kerning.
const AREA_INSET = 0.4;

type Mode = "fill" | "stroke" | "clip" | "ignore";

/** A glyph as a reader that follows the content stream gets it, in page space (y down). */
interface Glyph {
  readonly c: string;
  readonly gid: number;
  readonly font: string;
  readonly mode: Mode;
  /** Glyph space to page space: the origin at (e, f), (a, b) along the baseline, (c, d) up. */
  readonly matrix: mupdf.Matrix;
  /** In ems. */
  readonly advance: number;
}

/** A value to mark. With a stand-in, its first line's annotation carries the patch's keys. */
interface Mark {
  readonly value: string;
  /** Which occurrence in the stream's text, from 0. */
  readonly nth?: number;
  readonly standIn?: string;
  /**
   * Which stand-in font: Courier (0), Courier-Bold (1), a font the patch must refuse, or a
   * composite font (Courier, or Droid Sans Fallback for Chinese) given the stand-in already in its
   * two-byte codes as /ReplaceCodes.
   */
  readonly font?: 0 | 1 | "type0" | "not-a-font" | TwoByteFont;
  /** For a two-byte font: the codes are cut short by their last byte. */
  readonly oddCodes?: boolean;
  /** /ReplaceAt moved off the value's first character by this many points, left out, or not a number. */
  readonly at?: number | "missing" | "not-a-number";
}

interface Case {
  readonly content: string;
  readonly resources?: (document: mupdf.PDFDocument) => Record<string, unknown>;
  readonly marks: readonly Mark[];
  /** The stream's text after, as edits of the text before, in order: each value and what replaces it. */
  readonly reads: readonly (readonly [string, string])[];
  /** An annotation with no keys over each keyed value's first character, created first. */
  readonly coverFirst?: boolean;
  /** The value's text stays in the file on purpose (a copy that is not marked). */
  readonly keptElsewhere?: boolean;
  /** The value's characters are two-byte codes (glyph ids), not single bytes. */
  readonly twoByte?: boolean;
  /** The same page drawn so that a reader gets its text, to place the marks by, when this one draws none. */
  readonly measure?: string;
}

/** A keyed annotation's keys, in page space, to judge the stand-in by. */
interface Keyed {
  readonly at: mupdf.Point;
  readonly width: number;
  readonly font: string;
  readonly first: Glyph;
}

interface Output {
  readonly before: Glyph[];
  /** The glyphs the marks were placed by: `before`, or those of the case's `measure`. */
  readonly measured: Glyph[];
  readonly after: Glyph[];
  readonly marked: mupdf.Rect[];
  readonly keyed: Keyed[];
  readonly file: string;
  readonly content: string;
  readonly pixels: { readonly before: Uint8ClampedArray; readonly after: Uint8ClampedArray; readonly width: number };
}

// --- building pages ---

type TwoByteFont = "codes" | "codes-cjk" | "codes-vertical";
/** The composite stand-in fonts, by what MuPDF names the font it loads; the last is encoded Identity-V, which the patch refuses. */
const TWO_BYTE: Record<TwoByteFont, { readonly font: mupdf.Font; readonly name: string }> = {
  codes: { font: new mupdf.Font("Courier"), name: "NimbusMonoPS-Regular" },
  "codes-cjk": { font: new mupdf.Font("zh-Hans"), name: "Droid Sans Fallback Regular" },
  "codes-vertical": { font: new mupdf.Font("Courier"), name: "NimbusMonoPS-Regular" },
};
const isTwoByte = (choice: Mark["font"]): choice is TwoByteFont => choice === "codes" || choice === "codes-cjk" || choice === "codes-vertical";
/** A text in a composite font's two-byte codes: its glyph ids, as `addFont` encodes it (Identity-H). */
const codesOf = (font: mupdf.Font, text: string) => [...text].flatMap((c) => {
  const gid = font.encodeCharacter(c);
  return [gid >> 8, gid & 0xff];
});

const font = (base: string, extra: Record<string, unknown> = {}) => ({ Type: "Font", Subtype: "Type1", BaseFont: base, Encoding: "WinAnsiEncoding", ...extra });
// Stand-ins are written in Courier, which no case's own text uses, so a stand-in's glyphs are
// told apart from the page's by their font.
const STAND_IN_FONTS = ["Courier", "Courier-Bold"] as const;
const standInFont = (base: string) => font(base, { FirstChar: 32, LastChar: 126, Widths: new Array<number>(95).fill(600) });

function build({ content, resources }: Case): Uint8Array {
  const document = new mupdf.PDFDocument();
  const extra = resources?.(document) ?? {};
  const fonts = { F1: document.addObject(font("Helvetica")), ...(typeof extra.Font === "object" ? extra.Font : {}) };
  document.insertPage(-1, document.addPage(PAGE, 0, document.addObject({ ...extra, Font: fonts }), content));
  return document.saveToBuffer("").asUint8Array().slice();
}

function open(bytes: Uint8Array): mupdf.PDFDocument {
  const document = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
  if (document === null) throw new Error("not a PDF");
  return document;
}

const HELVETICA = new mupdf.Font("Helvetica");
const widthOf = (text: string) => [...text].reduce((sum, c) => sum + HELVETICA.advanceGlyph(HELVETICA.encodeCharacter(c)), 0) * 11;
const WORD_GAP = 3.06;
/** Each word placed on its own, a word space apart, with `place(x)` before it: no space character is drawn. */
const wordByWord = (words: readonly string[], place: (x: number, previous: string) => string) =>
  words.reduce<{ x: number; previous: string; ops: string[] }>(({ x, previous, ops }, word) => ({ x: x + widthOf(word) + WORD_GAP, previous: word, ops: [...ops, `${place(x, previous)} (${word}) Tj`] }), { x: 72, previous: "", ops: [] }).ops.join(" ");

// A light grey "scan" under the whole page, so hidden text over it and a stand-in drawn on it show.
const SCAN = "q 612 0 0 300 0 0 cm /Im0 Do Q ";
const scan = (document: mupdf.PDFDocument) => ({
  XObject: { Im0: document.addStream(new Uint8Array(4).fill(230), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray" }) },
});

/** A form holding one line of text, drawn `uses` times. */
function form(uses: number): Pick<Case, "content" | "resources"> {
  const draws = Array.from({ length: uses }, (_, at) => `q 1 0 0 1 72 ${220 - at * 60} cm /Fm0 Do Q`).join(" ");
  return {
    content: `BT /F1 11 Tf 72 250 Td (A form follows.) Tj ET ${draws}`,
    resources: (document) => ({
      XObject: {
        Fm0: document.addStream("BT /F1 11 Tf 0 0 Td (The tenant Rosalind Achebe signed the lease.) Tj ET", {
          Type: "XObject",
          Subtype: "Form",
          BBox: [0, -5, 400, 15],
          Resources: { Font: { F1: document.addObject(font("Helvetica")) } },
        }),
      },
    }),
  };
}

/** Helvetica as a composite font (Type0, two-byte glyph ids), the text written as hex. */
function twoByte(lines: readonly string[], encoding: "Identity-H" | "Identity-V"): Pick<Case, "content" | "resources" | "twoByte"> {
  const hex = (text: string) => `<${[...text].map((c) => HELVETICA.encodeCharacter(c).toString(16).padStart(4, "0")).join("")}>`;
  const [x, y, step] = encoding === "Identity-H" ? [72, 250, "0 -15"] : [300, 280, "-15 0"];
  return {
    content: `BT /F2 11 Tf ${x} ${y} Td ${lines.map(hex).join(` Tj ${step} Td `)} Tj ET`,
    resources: (document) => {
      const type0 = document.addFont(HELVETICA);
      type0.put("Encoding", document.newName(encoding));
      return { Font: { F2: type0 } };
    },
    twoByte: true,
  };
}

/** A Type3 font whose glyphs A to Z are filled boxes. */
function type3(document: mupdf.PDFDocument): Record<string, unknown> {
  const letters = Array.from({ length: 26 }, (_, at) => String.fromCharCode(65 + at));
  const procs = Object.fromEntries(letters.map((letter) => [letter, document.addStream("600 0 50 0 550 700 d1 50 0 500 700 re f", {})]));
  return {
    Font: {
      T3: document.addObject({
        Type: "Font",
        Subtype: "Type3",
        FontBBox: [0, 0, 600, 700],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        CharProcs: procs,
        Encoding: { Type: "Encoding", Differences: [32, "space", 65, ...letters] },
        FirstChar: 32,
        LastChar: 90,
        Widths: Array.from({ length: 59 }, (_, at) => (at === 0 ? 250 : 600)),
        Resources: {},
      }),
    },
  };
}

// --- reading what a reader gets ---

function glyphsOf(page: mupdf.Page): Glyph[] {
  const glyphs: Glyph[] = [];
  const read = (mode: Mode) => (text: mupdf.Text, ctm: mupdf.Matrix) =>
    text.walk({
      showGlyph(glyphFont, trm, gid, unicode, wmode) {
        glyphs.push({ c: unicode > 0 ? String.fromCodePoint(unicode) : "?", gid, font: glyphFont.getName().replace(/ \(\d+ 0 R\)$/, ""), mode, matrix: mupdf.Matrix.concat(trm, ctm), advance: glyphFont.advanceGlyph(gid, wmode) });
      },
    });
  const device = new mupdf.Device({
    fillText: read("fill"),
    strokeText: (text, _stroke, ctm) => read("stroke")(text, ctm),
    clipText: read("clip"),
    clipStrokeText: (text, _stroke, ctm) => read("clip")(text, ctm),
    ignoreText: read("ignore"),
  });
  page.run(device, mupdf.Matrix.identity);
  device.close();
  return glyphs;
}

const textOf = (glyphs: readonly Glyph[]) => glyphs.map(({ c }) => c).join("");
const origin = ({ matrix }: Glyph): mupdf.Point => [matrix[4], matrix[5]];
const along = ({ matrix: [a, b] }: Glyph): mupdf.Point => [a / Math.hypot(a, b), b / Math.hypot(a, b)];
const dot = (p: mupdf.Point, q: mupdf.Point) => p[0] * q[0] + p[1] * q[1];
const isStandIn = (glyph: Glyph) => [...STAND_IN_FONTS, TWO_BYTE.codes.name, TWO_BYTE["codes-cjk"].name].some((name) => glyph.font === name);

function boxOf({ matrix, advance }: Glyph): mupdf.Rect {
  const corners = [
    [0, -0.2],
    [advance, -0.2],
    [advance, 0.8],
    [0, 0.8],
  ].map(([x = 0, y = 0]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
  const xs = corners.map(([x = 0]) => x);
  const ys = corners.map(([, y = 0]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const union = (boxes: readonly mupdf.Rect[]): mupdf.Rect => [Math.min(...boxes.map((box) => box[0])), Math.min(...boxes.map((box) => box[1])), Math.max(...boxes.map((box) => box[2])), Math.max(...boxes.map((box) => box[3]))];
const grow = ([x0, y0, x1, y1]: mupdf.Rect, by: number): mupdf.Rect => [x0 - by, y0 - by, x1 + by, y1 + by];

/** A value's glyphs, split where a line ends: a glyph off the first's baseline starts a new line. */
function linesOf(glyphs: readonly Glyph[]): Glyph[][] {
  const lines: Glyph[][] = [];
  for (const glyph of glyphs) {
    const line = lines.at(-1);
    const first = line?.[0];
    const normal: mupdf.Point = first === undefined ? [0, 0] : [-along(first)[1], along(first)[0]];
    if (line !== undefined && first !== undefined && Math.abs(dot(origin(glyph), normal) - dot(origin(first), normal)) < 0.5) line.push(glyph);
    else lines.push([glyph]);
  }
  return lines;
}

function valueGlyphs(glyphs: readonly Glyph[], { value, nth = 0 }: Mark): Glyph[] {
  const text = textOf(glyphs);
  let at = -1;
  for (let found = 0; found <= nth; found++) at = text.indexOf(value, at + 1);
  if (at < 0) throw new Error(`${value} is not in the stream's text: ${text}`);
  return glyphs.slice(at, at + value.length);
}

function pixelsOf(page: mupdf.Page) {
  const pixmap = page.toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceRGB, false, true);
  return { width: pixmap.getWidth(), pixels: pixmap.getPixels().slice() };
}

/** The decoded content streams of the page and of every form it draws, in a fixed order. */
function contentOf(document: mupdf.PDFDocument): string {
  const page = document.findPage(0);
  const streams = (contents: mupdf.PDFObject) => (contents.isArray() ? Array.from({ length: contents.length }, (_, at) => contents.get(at)) : [contents]);
  const forms = (resources: mupdf.PDFObject): string[] => {
    const found: string[] = [];
    resources.get("XObject").forEach((xobject, name) => {
      if (xobject.get("Subtype").asName() === "Form") found.push(`${String(name)}: ${xobject.readStream().asString()}`, ...forms(xobject.get("Resources")));
    });
    return found;
  };
  return [...streams(page.get("Contents")).map((stream) => stream.readStream().asString()), ...forms(page.get("Resources"))].join("\n");
}

// --- applying the redaction ---

function replaceFont(document: mupdf.PDFDocument, choice: Mark["font"] = 0): mupdf.PDFObject {
  if (choice === "type0") return document.addFont(new mupdf.Font("Courier"));
  if (isTwoByte(choice)) {
    const composite = document.addFont(TWO_BYTE[choice].font);
    if (choice === "codes-vertical") composite.put("Encoding", document.newName("Identity-V"));
    return composite;
  }
  if (choice === "not-a-font") return document.newInteger(7);
  return document.addObject(standInFont(STAND_IN_FONTS[choice]));
}

function markValue(document: mupdf.PDFDocument, page: mupdf.PDFPage, glyphs: readonly Glyph[], mark: Mark, fonts: Map<Mark["font"], mupdf.PDFObject>): { areas: mupdf.Rect[]; keyed?: Keyed } {
  const lines = linesOf(valueGlyphs(glyphs, mark));
  const areas = lines.map((line) => grow(union(line.map(boxOf)), -AREA_INSET));
  const annotations = areas.map((area) => {
    const annotation = page.createAnnotation("Redact");
    annotation.setRect(area);
    return annotation;
  });
  const [line] = lines;
  const [annotation] = annotations;
  if (mark.standIn === undefined || line === undefined || annotation === undefined) return { areas };
  return { areas, keyed: putKeys(document, page, annotation, line, { ...mark, standIn: mark.standIn }, fonts) };
}

/** The four keys on the annotation over a value's first line, for its first glyph and the line's width. */
function putKeys(document: mupdf.PDFDocument, page: mupdf.PDFPage, annotation: mupdf.PDFAnnotation, line: readonly Glyph[], mark: Mark & { readonly standIn: string }, fonts: Map<Mark["font"], mupdf.PDFObject>): Keyed {
  const [first] = line;
  const last = line.at(-1);
  if (first === undefined || last === undefined) throw new Error("a line with no glyph");
  const direction = along(first);
  const width = dot([origin(last)[0] - origin(first)[0], origin(last)[1] - origin(first)[1]], direction) + last.advance * Math.hypot(last.matrix[0], last.matrix[1]);
  const off = typeof mark.at === "number" ? mark.at : 0;
  const at: mupdf.Point = [origin(first)[0] + direction[0] * off, origin(first)[1] + direction[1] * off];
  const [a, b, c, d, e, f] = mupdf.Matrix.invert(page.getTransform());
  const replaceFontObject = fonts.get(mark.font) ?? replaceFont(document, mark.font);
  fonts.set(mark.font, replaceFontObject);
  const keys = annotation.getObject();
  keys.put("ReplaceText", document.newString(mark.standIn));
  if (isTwoByte(mark.font)) {
    const codes = codesOf(TWO_BYTE[mark.font].font, mark.standIn);
    keys.put("ReplaceCodes", document.newByteString(mark.oddCodes ? codes.slice(0, -1) : codes));
  }
  keys.put("ReplaceFont", replaceFontObject);
  if (mark.at === "not-a-number") keys.put("ReplaceAt", [document.newReal(Number.NaN), document.newReal(Number.NaN)]);
  else if (mark.at !== "missing") keys.put("ReplaceAt", [a * at[0] + c * at[1] + e, b * at[0] + d * at[1] + f]);
  keys.put("ReplaceWidth", width);
  const fontName = isTwoByte(mark.font) ? TWO_BYTE[mark.font].name : typeof mark.font === "number" ? STAND_IN_FONTS[mark.font] : STAND_IN_FONTS[0];
  return { at, width, font: fontName, first };
}

const withoutKeys = ({ value, nth }: Mark): Mark => (nth === undefined ? { value } : { value, nth });

function redact(testCase: Case, withKeys: boolean): Output {
  const bytes = build(testCase);
  const original = open(bytes);
  const before = glyphsOf(original.loadPage(0));
  const measured = testCase.measure === undefined ? before : glyphsOf(open(build({ ...testCase, content: testCase.measure })).loadPage(0));
  const document = open(bytes);
  const page = document.loadPage(0);
  const keyedMarks = testCase.marks.filter((mark) => mark.standIn !== undefined);
  if (testCase.coverFirst) for (const mark of keyedMarks) for (const glyph of valueGlyphs(measured, mark).slice(0, 1)) page.createAnnotation("Redact").setRect(boxOf(glyph));
  const fonts = new Map<Mark["font"], mupdf.PDFObject>();
  const marked = testCase.marks.map((mark) => markValue(document, page, measured, withKeys ? mark : withoutKeys(mark), fonts));
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  const saved = document.saveToBuffer(SAVE).asUint8Array().slice();
  const output = open(saved);
  const [drawnBefore, drawnAfter] = [pixelsOf(original.loadPage(0)), pixelsOf(output.loadPage(0))];
  return {
    before,
    measured,
    after: glyphsOf(output.loadPage(0)),
    marked: marked.flatMap(({ areas }) => areas),
    keyed: marked.flatMap(({ keyed }) => (keyed === undefined ? [] : [keyed])),
    file: Array.from(saved, (byte) => String.fromCharCode(byte)).join(""),
    content: contentOf(output),
    pixels: { before: drawnBefore.pixels, after: drawnAfter.pixels, width: drawnBefore.width },
  };
}

// --- what must hold ---

function expectedText(before: readonly Glyph[], reads: Case["reads"]): string {
  let text = textOf(before);
  let from = 0;
  for (const [value, replacement] of reads) {
    const at = text.indexOf(value, from);
    if (at < 0) throw new Error(`${value} is not in the stream's text after ${from}: ${text}`);
    text = text.slice(0, at) + replacement + text.slice(at + value.length);
    from = at + replacement.length;
  }
  return text;
}

/** Each glyph the page kept is a glyph it had, in the same order, place, font and mode. */
function expectOthersKept(before: readonly Glyph[], after: readonly Glyph[]): void {
  let next = 0;
  for (const glyph of after.filter((each) => !isStandIn(each))) {
    const same = (other: Glyph) => other.c === glyph.c && other.font === glyph.font && other.mode === glyph.mode && Math.hypot(origin(other)[0] - origin(glyph)[0], origin(other)[1] - origin(glyph)[1]) < 0.01;
    const at = before.findIndex((other, index) => index >= next && same(other));
    expect(at, `"${glyph.c}" at ${origin(glyph).join(", ")} in ${glyph.font} (${glyph.mode}) is not where the page had it`).toBeGreaterThanOrEqual(0);
    next = at + 1;
  }
}

const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

/** Every string in a decompressed PDF file, decoded to its bytes. */
function stringsIn(file: string): string[] {
  const literals = [...file.matchAll(/\((?:\\[\s\S]|[^\\()])*\)/g)].map(([literal]) =>
    literal.slice(1, -1).replace(/\\([0-7]{1,3}|[\s\S])/g, (_, escaped: string) => (/^[0-7]/.test(escaped) ? String.fromCharCode(Number.parseInt(escaped, 8)) : (ESCAPES[escaped] ?? escaped))),
  );
  const hex = [...file.matchAll(/<([0-9A-Fa-f\s]*)>/g)].map(([, digits = ""]) => {
    const clean = digits.replace(/\s/g, "");
    return String.fromCharCode(...Array.from({ length: Math.ceil(clean.length / 2) }, (_, at) => Number.parseInt(clean.slice(at * 2, at * 2 + 2).padEnd(2, "0"), 16)));
  });
  return [...literals, ...hex];
}

/**
 * No four characters of a value that the text after does not hold are in any string of the file
 * (unless the case keeps a copy on purpose), nor a font only the values used, nor the keys.
 */
function expectValuesGone(output: Output, testCase: Case, expected: string): void {
  const strings = stringsIn(output.file).join("\u0000");
  for (const mark of testCase.keptElsewhere ? [] : testCase.marks) {
    const glyphs = valueGlyphs(output.measured, mark);
    for (let at = 0; at + 4 <= glyphs.length; at++) {
      const gram = glyphs.slice(at, at + 4);
      if (expected.includes(textOf(gram))) continue;
      const codes = gram.flatMap(({ c, gid }) => (testCase.twoByte ? [gid >> 8, gid & 0xff] : [c.charCodeAt(0)]));
      expect(strings, `"${textOf(gram)}" is still in the file`).not.toContain(String.fromCharCode(...codes));
    }
  }
  // A font only the values used goes with them.
  const kept = new Set(output.measured.filter((glyph) => !testCase.marks.some((mark) => valueGlyphs(output.measured, mark).includes(glyph))).map((glyph) => glyph.font));
  for (const name of new Set(testCase.marks.flatMap((mark) => valueGlyphs(output.measured, mark).map((glyph) => glyph.font)))) if (!kept.has(name)) expect(output.file, `the font ${name}, which only the value used, is still in the file`).not.toContain(`/${name}`);
  expect(output.file).not.toContain("/ReplaceText");
  expect(output.file).not.toContain("/ReplaceCodes");
}

const inside = ([x0, y0, x1, y1]: mupdf.Rect, x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

/** Pixels that differ by more than 8 levels more than 1.5 points away from the values and the stand-ins: a stroked glyph's outline reaches past its box. */
function changedPixels({ pixels: { before, after, width }, marked }: Output, standIns: readonly mupdf.Rect[]): number {
  const exempt = [...marked, ...standIns].map((box) => grow(box, AREA_INSET + 1.5));
  let changed = 0;
  for (let at = 0; at < before.length; at += 3) {
    const [x, y] = [((at / 3) % width) + 0.5, Math.floor(at / 3 / width) + 0.5];
    const differs = [0, 1, 2].some((k) => Math.abs((before[at + k] ?? 0) - (after[at + k] ?? 0)) > 8);
    if (differs && !exempt.some((box) => inside(box, x / SCALE, y / SCALE))) changed++;
  }
  return changed;
}

/** Ink in a box: pixels darker than the light scan. */
function inkIn({ pixels: { after, width } }: Output, [x0, y0, x1, y1]: mupdf.Rect): number {
  let ink = 0;
  for (let y = Math.floor(y0 * SCALE); y < Math.ceil(y1 * SCALE); y++) for (let x = Math.floor(x0 * SCALE); x < Math.ceil(x1 * SCALE); x++) if (Math.min(...[0, 1, 2].map((k) => after[(y * width + x) * 3 + k] ?? 255)) < 160) ink++;
  return ink;
}

/** The stand-ins as read: each unbroken row of glyphs in a stand-in font. */
function standInsOf(after: readonly Glyph[]): Glyph[][] {
  const runs: Glyph[][] = [];
  after.forEach((glyph, index) => {
    if (!isStandIn(glyph)) return;
    const previous = after[index - 1];
    const run = runs.at(-1);
    if (run !== undefined && previous !== undefined && isStandIn(previous)) run.push(glyph);
    else runs.push([glyph]);
  });
  return runs;
}

/** Starts at /ReplaceAt in the value's size and direction, in its own font, within its room, and shows. */
function expectPlaced(output: Output, run: readonly Glyph[]): void {
  const [first] = run;
  const last = run.at(-1);
  if (first === undefined || last === undefined) throw new Error("an empty stand-in");
  const keyed = output.keyed.find(({ at }) => Math.hypot(at[0] - origin(first)[0], at[1] - origin(first)[1]) < 0.05);
  expect(keyed, `${textOf(run)} does not start at any /ReplaceAt`).toBeDefined();
  if (keyed === undefined) return;
  const [, , c, d] = first.matrix;
  const [, , valueC, valueD] = keyed.first.matrix;
  expect([c, d].map((n) => n.toFixed(3))).toEqual([valueC, valueD].map((n) => n.toFixed(3)));
  expect(along(first).map((n) => n.toFixed(3))).toEqual(along(keyed.first).map((n) => n.toFixed(3)));
  expect(run.every((glyph) => glyph.font === keyed.font)).toBe(true);
  const end = dot([origin(last)[0] - keyed.at[0], origin(last)[1] - keyed.at[1]], along(first)) + last.advance * Math.hypot(last.matrix[0], last.matrix[1]);
  expect(end).toBeLessThanOrEqual(keyed.width + 0.05);
  expect(inkIn(output, union(run.map(boxOf))), `${textOf(run)} does not show`).toBeGreaterThan(0);
}

/** The five things D20 asks of every replacement, and where it stands. */
function expectWritten(testCase: Case): void {
  const output = redact(testCase, true);
  const expected = expectedText(output.before, testCase.reads);
  // 1 and 5: in the stream between the text before and after it, and there once.
  expect(textOf(output.after)).toBe(expected);
  const standIns = standInsOf(output.after);
  expect(standIns.map(textOf)).toEqual(testCase.reads.map(([, replacement]) => replacement).filter((replacement) => replacement !== ""));
  // 2: no other character removed or moved.
  expectOthersKept(output.before, output.after);
  // 3: the value's text is nowhere in the file, a font only it used included.
  expectValuesGone(output, testCase, expected);
  // 4: what is drawn after it looks the same.
  expect(changedPixels(output, standIns.map((run) => union(run.map(boxOf))))).toBe(0);
  for (const run of standIns) expectPlaced(output, run);
}

/** Nothing written, nothing else sent: the same content as with no keys, the value still deleted. */
function expectDeclined(testCase: Case): void {
  const output = redact(testCase, true);
  expect(textOf(output.after)).toBe(expectedText(output.before, testCase.reads));
  expect(standInsOf(output.after)).toEqual([]);
  expectOthersKept(output.before, output.after);
  expectValuesGone(output, testCase, textOf(output.after));
  expect(output.content).toBe(redact(testCase, false).content);
}

// --- the cases ---

const HIDDEN_LINE = "BT 3 Tr /F1 11 Tf 72 250 Td (Scanned for Leocadia Brightwater today.) Tj 0 Tr 0 -15 Td (Seen by the clerk.) Tj ET 72 200 60 12 re f";
const hidden = (before: string): Case => ({ content: `${SCAN}${before} ${HIDDEN_LINE}`, marks: [{ value: "Leocadia Brightwater", standIn: "PERSON_1" }], reads: [["Leocadia Brightwater", "PERSON_1"]] });

const WRITTEN: Record<string, Case> = {
  "one text object per line": {
    content: "BT /F1 11 Tf 72 250 Td (and her adviser. Her return lists the house at 18 Wren Lane, Leeds as her main home for) Tj ET BT /F1 11 Tf 72 235 Td (the year. Questions go to her.) Tj ET",
    marks: [{ value: "18 Wren Lane, Leeds", standIn: "ADDRESS_1" }],
    reads: [["18 Wren Lane, Leeds", "ADDRESS_1"]],
  },
  "relative moves between lines in one text object": {
    content: "BT /F1 11 Tf 72 250 Td (Send the signed letter to Cornelius Abernathy before Friday.) Tj 0 -15 Td (His phone is 0161 496 0123 and he answers after noon.) Tj ET",
    marks: [
      { value: "Cornelius Abernathy", standIn: "PERSON_1" },
      { value: "0161 496 0123", standIn: "PHONE_1" },
    ],
    reads: [
      ["Cornelius Abernathy", "PERSON_1"],
      ["0161 496 0123", "PHONE_1"],
    ],
  },
  "a text matrix for each word": {
    content: `BT /F1 11 Tf ${wordByWord(["The", "account", "holder", "Philippa", "Oyelaran-Smith", "signed", "it."], (x) => `1 0 0 1 ${x.toFixed(3)} 250 Tm`)} ET`,
    marks: [{ value: "PhilippaOyelaran-Smith", standIn: "PERSON_1" }],
    reads: [["PhilippaOyelaran-Smith", "PERSON_1"]],
  },
  "a kerned array with the value split across its strings": {
    content: "BT /F1 11 Tf 72 250 Td [(Paid t) 20 (o Ja) -15 (cqueline B) 30 (eaumont-Ra) 12 (y on Mon) 25 (day.)] TJ 0 -15 Td [(Card ) 10 (4929 ) -20 (1234 5) 15 (678 9012) 30 ( was used.)] TJ ET",
    marks: [
      { value: "Jacqueline Beaumont-Ray", standIn: "PERSON_1" },
      { value: "4929 1234 5678 9012", standIn: "ACCOUNT_1" },
    ],
    reads: [
      ["Jacqueline Beaumont-Ray", "PERSON_1"],
      ["4929 1234 5678 9012", "ACCOUNT_1"],
    ],
  },
  "one show command for each word": {
    content: `BT /F1 11 Tf 72 250 Td ${wordByWord(["The", "witness", "was", "Ottoline", "Fairweather", "of", "Leeds."], (_, previous) => (previous === "" ? "" : `${(widthOf(previous) + WORD_GAP).toFixed(3)} 0 Td`))} ET`,
    marks: [{ value: "OttolineFairweather", standIn: "PERSON_1" }],
    reads: [["OttolineFairweather", "PERSON_1"]],
  },
  "a value over two show commands": {
    content: "BT /F1 11 Tf 72 250 Td (Please pay Maximilian Ha) Tj (rtwell-Jones today.) Tj ET",
    marks: [{ value: "Maximilian Hartwell-Jones", standIn: "PERSON_1" }],
    reads: [["Maximilian Hartwell-Jones", "PERSON_1"]],
  },
  "a value over two text objects": {
    content: `BT /F1 11 Tf 72 250 Td (Please pay Maximilian Ha) Tj ET BT /F1 11 Tf ${(72 + widthOf("Please pay Maximilian Ha")).toFixed(3)} 250 Td (rtwell-Jones today.) Tj ET`,
    marks: [{ value: "Maximilian Hartwell-Jones", standIn: "PERSON_1" }],
    reads: [["Maximilian Hartwell-Jones", "PERSON_1"]],
  },
  "a value over two lines": {
    content: "BT /F1 11 Tf 72 250 Td (The deed was witnessed by Wilhelmina) Tj 0 -15 Td (Castellanos at the office.) Tj ET",
    marks: [{ value: "WilhelminaCastellanos", standIn: "PERSON_1" }],
    reads: [["WilhelminaCastellanos", "PERSON_1"]],
  },
  "a two-byte font": {
    ...twoByte(["The payee Ingrid Solberg-Haas will be paid by", "transfer to 77-01-42 55519023 on Monday."], "Identity-H"),
    marks: [
      { value: "Ingrid Solberg-Haas", standIn: "PERSON_1" },
      { value: "77-01-42 55519023", standIn: "ACCOUNT_1" },
    ],
    reads: [
      ["Ingrid Solberg-Haas", "PERSON_1"],
      ["77-01-42 55519023", "ACCOUNT_1"],
    ],
  },
  "character spacing, word spacing and horizontal scaling": {
    content: "BT /F1 11 Tf 1.2 Tc 4 Tw 80 Tz 72 250 Td (The adviser Evangeline Thistlewood will call.) Tj 0 -15 Td (Her line is 020 7946 0321 on weekdays.) Tj ET",
    marks: [
      { value: "Evangeline Thistlewood", standIn: "PERSON_1" },
      { value: "020 7946 0321", standIn: "PHONE_1" },
    ],
    reads: [
      ["Evangeline Thistlewood", "PERSON_1"],
      ["020 7946 0321", "PHONE_1"],
    ],
  },
  "a rise": {
    content: "BT /F1 11 Tf 72 250 Td (Signed by ) Tj 3 Ts (Augustina Pemberton) Tj 0 Ts ( in the presence of a witness.) Tj ET",
    marks: [{ value: "Augustina Pemberton", standIn: "PERSON_1" }],
    reads: [["Augustina Pemberton", "PERSON_1"]],
  },
  "a scaling matrix": {
    content: "BT /F1 1 Tf 11 0 0 11 72 250 Tm (Refer the file to Leopold Kowalczyk today.) Tj ET",
    marks: [{ value: "Leopold Kowalczyk", standIn: "PERSON_1" }],
    reads: [["Leopold Kowalczyk", "PERSON_1"]],
  },
  "a quarter turn": {
    content: "BT /F1 11 Tf 0 1 -1 0 560 40 Tm (Reviewer: Marisol Etxeberria, by hand) Tj ET",
    marks: [{ value: "Marisol Etxeberria", standIn: "PERSON_1" }],
    reads: [["Marisol Etxeberria", "PERSON_1"]],
  },
  "stroked text": {
    content: "BT 1 Tr /F1 11 Tf 72 250 Td (Outlined for Constance Delacroix-Mayer here.) Tj ET 72 200 60 12 re f",
    marks: [{ value: "Constance Delacroix-Mayer", standIn: "PERSON_1" }],
    reads: [["Constance Delacroix-Mayer", "PERSON_1"]],
  },
  "hidden text over an image, the fill colour unset": { ...hidden(""), resources: scan },
  "hidden text over an image, the fill set as a plain grey": { ...hidden("0.3 g"), resources: scan },
  "hidden text over an image, the fill set in a named colour space": {
    ...hidden("1 0 0 rg 72 280 10 10 re f /CS0 cs"),
    resources: (document) => ({ ...scan(document), ColorSpace: { CS0: ["CalRGB", { WhitePoint: [0.9505, 1, 1.089] }] } }),
  },
  "hidden text over an image, the fill set by a colour command with no colour space named": { ...hidden("0.5 sc"), resources: scan },
  "text in a form drawn once": { ...form(1), marks: [{ value: "Rosalind Achebe", standIn: "PERSON_1" }], reads: [["Rosalind Achebe", "PERSON_1"]] },
  "text in a form drawn twice, both places marked": {
    ...form(2),
    marks: [
      { value: "Rosalind Achebe", nth: 0, standIn: "PERSON_1" },
      { value: "Rosalind Achebe", nth: 1, standIn: "PERSON_1" },
    ],
    reads: [
      ["Rosalind Achebe", "PERSON_1"],
      ["Rosalind Achebe", "PERSON_1"],
    ],
  },
  "text in a form drawn twice, one place marked": { ...form(2), marks: [{ value: "Rosalind Achebe", nth: 0, standIn: "PERSON_1" }], reads: [["Rosalind Achebe", "PERSON_1"]], keptElsewhere: true },
  "hidden text in a form that inherits its colour": {
    content: `${SCAN}q 0 0 1 rg /Fm0 Do Q`,
    resources: (document) => ({
      XObject: {
        ...scan(document).XObject,
        Fm0: document.addStream(HIDDEN_LINE, { Type: "XObject", Subtype: "Form", BBox: PAGE, Resources: { Font: { F1: document.addObject(font("Helvetica")) } } }),
      },
    }),
    marks: [{ value: "Leocadia Brightwater", standIn: "PERSON_1" }],
    reads: [["Leocadia Brightwater", "PERSON_1"]],
  },
  "a value in a font nothing else uses": {
    content: "BT /F1 11 Tf 72 250 Td (Witness: ) Tj /F2 11 Tf (Bartholomew Okonkwo-Reyes) Tj /F1 11 Tf ( signed.) Tj ET",
    resources: (document) => ({ Font: { F2: document.addObject(font("Times-Roman")) } }),
    marks: [{ value: "Bartholomew Okonkwo-Reyes", standIn: "PERSON_1" }],
    reads: [["Bartholomew Okonkwo-Reyes", "PERSON_1"]],
  },
  "three stand-in fonts in the order A, B, A with the middle one declined": {
    content: "BT /F1 11 Tf 72 250 Td (Ask Primrose Vantongeren first.) Tj ET q BT 7 Tr /F1 11 Tf 72 235 Td (Ignatius Featherstonehaugh) Tj ET Q BT /F1 11 Tf 72 220 Td (Then Wolfgang Abernethy-Price.) Tj ET",
    marks: [
      { value: "Primrose Vantongeren", standIn: "PERSON_1", font: 0 },
      { value: "Ignatius Featherstonehaugh", standIn: "PERSON_2", font: 1 },
      { value: "Wolfgang Abernethy-Price", standIn: "PERSON_3", font: 0 },
    ],
    reads: [
      ["Primrose Vantongeren", "PERSON_1"],
      ["Ignatius Featherstonehaugh", ""],
      ["Wolfgang Abernethy-Price", "PERSON_3"],
    ],
  },
  "a font the content names but the resources lack": {
    content:
      "BT /Rpl70000 11 Tf 72 270 Td (Early line.) Tj ET BT /F1 11 Tf 72 250 Td (Pay Octavia Wainwright-Hale now.) Tj ET BT /F1 11 Tf 72 235 Td (Then Barnaby Quist-Holloway.) Tj ET BT /Rpl70001 11 Tf 72 215 Td (Late line.) Tj ET BT /Rpl70002 11 Tf 72 200 Td (Later line.) Tj ET",
    marks: [
      { value: "Octavia Wainwright-Hale", standIn: "PERSON_1", font: 0 },
      { value: "Barnaby Quist-Holloway", standIn: "PERSON_2", font: 1 },
    ],
    reads: [
      ["Octavia Wainwright-Hale", "PERSON_1"],
      ["Barnaby Quist-Holloway", "PERSON_2"],
    ],
  },
  "two annotations over one character, the one with the keys listed second": {
    content: "BT /F1 11 Tf 72 250 Td (The notary Seraphina Holloway-Grant sealed it.) Tj ET",
    marks: [{ value: "Seraphina Holloway-Grant", standIn: "PERSON_1" }],
    reads: [["Seraphina Holloway-Grant", "PERSON_1"]],
    coverFirst: true,
  },
  "a copy of the line that a clip cuts away, drawn first": {
    content: "q 0 0 50 50 re W n BT /F1 11 Tf 72 250 Td (Paid to Evander Quillfeather today.) Tj ET Q BT /F1 11 Tf 72 250 Td (Paid to Evander Quillfeather today.) Tj ET",
    marks: [{ value: "Evander Quillfeather", standIn: "PERSON_1" }],
    reads: [
      ["Evander Quillfeather", ""],
      ["Evander Quillfeather", "PERSON_1"],
    ],
  },
  "a font name RplN with more digits than the patch tracks": {
    content: "BT /Rpl1234567 11 Tf 72 270 Td (Early line.) Tj ET BT /F1 11 Tf 72 250 Td (Pay Octavia Wainwright-Hale now.) Tj ET",
    marks: [{ value: "Octavia Wainwright-Hale", standIn: "PERSON_1" }],
    reads: [["Octavia Wainwright-Hale", "PERSON_1"]],
  },
  "a stand-in wider than its room, squeezed to it": {
    content: "BT /F1 11 Tf 72 250 Td (Signed by Al Li on Friday.) Tj ET",
    marks: [{ value: "Al Li", standIn: "PERSON_1" }],
    reads: [["Al Li", "PERSON_1"]],
  },
  // Restore writes a value into an AI's file in a composite font, already in its two-byte codes.
  "a Greek value in two-byte codes, squeezed to its room": {
    content: "BT /F1 11 Tf 72 250 Td (Signed by PERSON_1 on Friday.) Tj 0 -15 Td (Filed at noon.) Tj ET",
    marks: [{ value: "PERSON_1", standIn: "Αλέξανδρος Παπαδόπουλος", font: "codes" }],
    reads: [["PERSON_1", "Αλέξανδρος Παπαδόπουλος"]],
  },
  "a Cyrillic value in two-byte codes, squeezed to its room": {
    content: "BT /F1 11 Tf 1.2 Tc 4 Tw 72 250 Td [(Payment from PE) 15 (RSON_2 was late.)] TJ ET",
    marks: [{ value: "PERSON_2", standIn: "Иван Петров Ёлкин", font: "codes" }],
    reads: [["PERSON_2", "Иван Петров Ёлкин"]],
  },
  "a Chinese value in two-byte codes, squeezed to its room": {
    content: "BT /F1 11 Tf 72 250 Td (Contact PERSON_3 and ACCOUNT_1 today.) Tj ET",
    marks: [
      { value: "PERSON_3", standIn: "陳美玲 黃志強", font: "codes-cjk" },
      { value: "ACCOUNT_1", standIn: "PERSON_1", font: 0 },
    ],
    reads: [
      ["PERSON_3", "陳美玲 黃志強"],
      ["ACCOUNT_1", "PERSON_1"],
    ],
  },
  "a Chinese value in two-byte codes, in a line of two-byte text": {
    ...twoByte(["Contact PERSON_3 by noon.", "Then file it."], "Identity-H"),
    marks: [{ value: "PERSON_3", standIn: "张伟 王芳 李娜", font: "codes-cjk" }],
    reads: [["PERSON_3", "张伟 王芳 李娜"]],
  },
};

const LINE = "(Signed Cassius Ambrose-Lyle today.) Tj ET";
const KERNED_LINE = "[(Signed Cass) 20 (ius Ambrose-Lyle to) -10 (day.)] TJ ET";
/** `drawn` is how many times the device is given the text: a clipping mode that also fills or strokes gives it once for each. */
const declined = (content: string, mark: Partial<Mark> = {}, drawn = 1): Case => {
  const value = mark.value ?? "Cassius Ambrose-Lyle";
  return { content, marks: [{ value, standIn: "PERSON_1", ...mark }], reads: Array.from({ length: drawn }, () => [value, ""] as const) };
};

const DECLINED: Record<string, Case> = {
  ...Object.fromEntries([
      [4, 2],
      [5, 2],
      [6, 3],
      [7, 1],
    ].map(([mode, drawn]) => [`clipping text, mode ${mode}`, declined(`BT ${mode} Tr /F1 24 Tf 72 240 Td ${LINE} 0.2 g 72 230 400 40 re f`, {}, drawn)])),
  // MuPDF draws no text in mode 8, so a reader gets nothing before or after; the marks are placed
  // by the same line in mode 0, and the file's strings show the value gone.
  "an undefined text mode": { ...declined(`BT 8 Tr /F1 11 Tf 72 250 Td ${LINE}`), reads: [], measure: `BT /F1 11 Tf 72 250 Td ${LINE}` },
  "vertical text": { ...twoByte(["Signed Cassius Ambrose-Lyle today."], "Identity-V"), marks: [{ value: "Cassius Ambrose-Lyle", standIn: "PERSON_1" }], reads: [["Cassius Ambrose-Lyle", ""]] },
  "a Type3 font": {
    content: "BT /T3 11 Tf 72 250 Td (SIGNED CASSIUS AMBROSE TODAY) Tj ET",
    resources: type3,
    marks: [{ value: "CASSIUS AMBROSE", standIn: "PERSON_1" }],
    reads: [["CASSIUS AMBROSE", ""]],
  },
  // Every glyph of a line with no width stands at its start, so the value cannot be marked apart from its line.
  "horizontal scaling of zero": declined(`BT 0 Tz /F1 11 Tf 72 250 Td ${LINE}`, { value: "Signed Cassius Ambrose-Lyle today." }),
  "horizontal scaling of less than zero": declined(`BT -100 Tz /F1 11 Tf 300 250 Td ${LINE}`),
  "a character outside the clip": declined(`q 0 0 50 50 re W n BT /F1 11 Tf 72 250 Td ${LINE} Q`),
  "a /ReplaceAt that matches no character": declined(`BT /F1 11 Tf 72 250 Td ${LINE}`, { at: 2 }),
  // The value starts at the page's origin, where a missing or unreadable /ReplaceAt must not land.
  "no /ReplaceAt": declined(`BT /F1 11 Tf 0 0 Td (Cassius Ambrose-Lyle signed today.) Tj ET`, { at: "missing" }),
  "a /ReplaceAt that is not a number": declined(`BT /F1 11 Tf 0 0 Td (Cassius Ambrose-Lyle signed today.) Tj ET`, { at: "not-a-number" }),
  "a /ReplaceFont that is not a simple font": declined(`BT /F1 11 Tf 72 250 Td ${LINE}`, { font: "type0" }),
  "a /ReplaceFont that is not a font": declined(`BT /F1 11 Tf 72 250 Td ${KERNED_LINE}`, { font: "not-a-font" }),
  // MuPDF loads any simple font dictionary, falling back to a built-in font, so a font that fails
  // to load cannot be made here. A name it cannot give the font fails at the same point, after the
  // annotation was chosen: the content already names Rpl99999, the last name the patch would use.
  "no font name left for the stand-in": declined(`BT /Rpl99999 11 Tf 72 270 Td (Early line.) Tj ET BT /F1 11 Tf 72 250 Td ${KERNED_LINE}`),
  "two-byte codes cut short by a byte": declined(`BT /F1 11 Tf 72 250 Td ${LINE}`, { standIn: "Αλέξανδρος", font: "codes", oddCodes: true }),
  "two-byte codes for a composite font not encoded Identity-H": declined(`BT /F1 11 Tf 72 250 Td ${LINE}`, { standIn: "Αλέξανδρος", font: "codes-vertical" }),
};

describe("patch 0006 writes the replacement where the value was", () => {
  test.each(Object.entries(WRITTEN))("%s", (_, testCase) => expectWritten(testCase));
});

describe("patch 0006 writes nothing, and sends nothing else, for", () => {
  test.each(Object.entries(DECLINED))("%s", (_, testCase) => expectDeclined(testCase));
});

// The patch's first promise: with no annotation carrying the keys, redaction's output is unchanged.
// The snapshots were recorded on 2 December 2026 from MuPDF 1.28.6 with patches 0001 to 0005 only,
// the build committed at cee0a7a (a local build of those patches gives the same bytes); the
// vendored build must give the same content streams. They are recorded again only when the build
// changes on purpose, from the new build without patch 0006 (vendor/mupdf/README.md says how). A
// case added to WRITTEN or DECLINED gets its snapshot from that build too: run here, on the
// vendored build, Vitest would write the missing snapshot from the patched build, and this test
// would prove nothing for it.
describe("with no keys, the redaction gives the content of the build before patch 0006", () => {
  test.each(Object.entries({ ...WRITTEN, ...DECLINED }))("%s", (_, testCase) => {
    expect(redact(testCase, false).content).toMatchSnapshot();
  });
});

