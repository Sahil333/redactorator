// Our layer's font (docs/designs/ocr-and-images.md, T22, as measurement M0 proved it): one Type 0
// font for a document, with the Identity-H encoding, an embedded TrueType of about 200 bytes whose
// one glyph has no outline, the width 500 for every code, a `CIDToGIDMap` stream that sends every
// code to that glyph, and a ToUnicode map from every code to its character. It draws nothing, in
// any render mode, and MuPDF reads each letter back with its character and its box.
import type * as mupdf from "mupdf";

/** Every code's advance, in thousandths of the font size. */
export const ADVANCE = 500;
/** The font's ascent and descent, in thousandths of the font size: a letter's box is exactly the word box's height. */
const ASCENT = 800;
const DESCENT = -200;
/** The code of the space our layer writes after each word but the last on its line (T21). */
export const SPACE_CODE = 0x20;

// The surrogate block holds no character of its own, so a character beyond the Basic Multilingual
// Plane is given a code there, in the order the document first uses it.
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;

/** The codes of a document's layer: each character's own code point, or one given out for a character beyond the BMP. */
export interface LayerCodes {
  /** The codes `text` is written with, one for each character. */
  of(text: string): number[];
  /** The characters beyond the BMP, with their codes, in the order they were given. */
  readonly astral: ReadonlyMap<string, number>;
}

/** The codes for the words of one document. Throws when its characters beyond the BMP do not fit the surrogate block. */
export function layerCodes(): LayerCodes {
  const astral = new Map<string, number>();
  return {
    astral,
    of: (text) =>
      [...text].map((character) => {
        const point = character.codePointAt(0) ?? 0;
        if (point < 0x10000) return point;
        const known = astral.get(character);
        if (known !== undefined) return known;
        const code = FIRST_SURROGATE + astral.size;
        if (code > LAST_SURROGATE) throw new Error("Too many characters beyond the Basic Multilingual Plane");
        astral.set(character, code);
        return code;
      }),
  };
}

const hex4 = (value: number) => value.toString(16).toUpperCase().padStart(4, "0");

/** `codes` as a hex string of two bytes each, as Identity-H reads them. */
export const hexCodes = (codes: readonly number[]): string => `<${codes.map(hex4).join("")}>`;

/** A character as UTF-16, one or two units. */
const utf16 = (character: string): number[] => Array.from({ length: character.length }, (_, at) => character.charCodeAt(at));

/**
 * The ToUnicode map: one range for each first byte, the surrogate block left out, since a range
 * may not cross a change of its first byte; then one entry for each character beyond the BMP.
 */
function toUnicode(astral: ReadonlyMap<string, number>): string {
  const ranges: string[] = [];
  for (let high = 0; high < 256; high++) {
    if (high >= FIRST_SURROGATE >> 8 && high <= LAST_SURROGATE >> 8) continue;
    ranges.push(`<${hex4(high << 8)}> <${hex4((high << 8) | 0xff)}> <${hex4(high << 8)}>`);
  }
  const blocks: string[] = [];
  for (let at = 0; at < ranges.length; at += 100) {
    const block = ranges.slice(at, at + 100);
    blocks.push(`${block.length} beginbfrange\n${block.join("\n")}\nendbfrange`);
  }
  const beyond = [...astral].map(([character, code]) => `<${hex4(code)}> <${utf16(character).map(hex4).join("")}>`);
  if (beyond.length > 0) blocks.push(`${beyond.length} beginbfchar\n${beyond.join("\n")}\nendbfchar`);
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

const u16 = (value: number) => [(value >> 8) & 0xff, value & 0xff];
const i16 = (value: number) => u16(value < 0 ? value + 0x10000 : value);
const u32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
const zeros = (count: number) => new Array<number>(count).fill(0);

/** A table's checksum: its bytes as big-endian 32-bit numbers, summed. */
function checksum(bytes: readonly number[]): number {
  let sum = 0;
  for (let at = 0; at < bytes.length; at += 4) sum = (sum + (((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0))) >>> 0;
  return sum;
}

/**
 * A TrueType font with one glyph, .notdef, that has no outline: 1000 units to the em, ascender
 * 800, descender -200, every advance 500. Its tables are the fewest MuPDF loads a font from.
 */
function emptyTrueType(): Uint8Array<ArrayBuffer> {
  const tables: Record<string, number[]> = {
    cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...u16(4), ...u16(24), ...u16(0), ...u16(2), ...u16(2), ...u16(0), ...u16(0), ...u16(0xffff), ...u16(0), ...u16(0xffff), ...i16(1), ...u16(0)],
    glyf: [],
    head: [...u32(0x00010000), ...u32(0x00010000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0x000b), ...u16(1000), ...zeros(16), ...i16(0), ...i16(DESCENT), ...i16(ADVANCE), ...i16(ASCENT), ...u16(0), ...u16(8), ...i16(2), ...i16(0), ...i16(0)],
    hhea: [...u32(0x00010000), ...i16(ASCENT), ...i16(DESCENT), ...i16(0), ...u16(ADVANCE), ...i16(0), ...i16(0), ...i16(0), ...i16(1), ...i16(0), ...i16(0), ...zeros(8), ...i16(0), ...u16(1)],
    hmtx: [...u16(ADVANCE), ...i16(0)],
    loca: [...u16(0), ...u16(0)],
    maxp: [...u32(0x00010000), ...u16(1), ...zeros(26)],
    name: [...u16(0), ...u16(0), ...u16(6)],
    post: [...u32(0x00030000), ...u32(0), ...i16(-100), ...i16(50), ...u32(1), ...zeros(16)],
  };
  const tags = Object.keys(tables).toSorted();
  const power = Math.floor(Math.log2(tags.length));
  const directory = [...u32(0x00010000), ...u16(tags.length), ...u16(16 * 2 ** power), ...u16(power), ...u16(16 * tags.length - 16 * 2 ** power)];
  const body: number[] = [];
  let offset = 12 + 16 * tags.length;
  for (const tag of tags) {
    const data = tables[tag] ?? [];
    directory.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(checksum(data)), ...u32(offset), ...u32(data.length));
    const padded = [...data, ...zeros((4 - (data.length % 4)) % 4)];
    body.push(...padded);
    offset += padded.length;
  }
  return new Uint8Array([...directory, ...body]);
}

const FONT_NAME = "RedactoratorOCR";
// Every code to glyph 0: 65,536 codes of two bytes each.
const CID_TO_GID_BYTES = 0x20000;

/**
 * Adds the layer's font to `document`, its ToUnicode map naming the characters `codes` gave out
 * beyond the BMP, and returns its dictionary. Call it once every word of the document has its codes.
 */
export function addLayerFont(document: mupdf.PDFDocument, codes: LayerCodes): mupdf.PDFObject {
  const file = emptyTrueType();
  const descriptor = document.addObject({
    Type: "FontDescriptor",
    FontName: FONT_NAME,
    Flags: 4,
    FontBBox: [0, DESCENT, ADVANCE, ASCENT],
    ItalicAngle: 0,
    Ascent: ASCENT,
    Descent: DESCENT,
    CapHeight: ASCENT,
    StemV: 0,
    FontFile2: document.addStream(file, { Length1: file.length }),
  });
  // MuPDF.js reads a string as a name unless it is in brackets.
  const cidFont = document.addObject({
    Type: "Font",
    Subtype: "CIDFontType2",
    BaseFont: FONT_NAME,
    CIDSystemInfo: { Registry: "(Adobe)", Ordering: "(Identity)", Supplement: 0 },
    FontDescriptor: descriptor,
    DW: ADVANCE,
    CIDToGIDMap: document.addStream(new Uint8Array(CID_TO_GID_BYTES), {}),
  });
  return document.addObject({
    Type: "Font",
    Subtype: "Type0",
    BaseFont: FONT_NAME,
    Encoding: "Identity-H",
    DescendantFonts: [cidFont],
    ToUnicode: document.addStream(toUnicode(codes.astral), {}),
  });
}
