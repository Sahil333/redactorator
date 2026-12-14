// M0, part 2: the layer's font, T22's construction and its variants, shared by font.mjs and
// spaces.mjs. One Type 0 font for a document: Identity-H, an embedded TrueType whose one glyph has no
// outline, one width for every code, and a ToUnicode map from every code to its character.

// ---------------------------------------------------------------------------------------------
// The font's pieces

// A TrueType font with one glyph, .notdef, that has no outline: 1000 units to the em, ascender 800,
// descender -200, every advance 500. Tables: cmap (empty format 4), glyf (empty), head, hhea, hmtx,
// loca, maxp, name (no records), post (version 3). Optionally OS/2.
export function emptyTrueType({ withOs2 = false } = {}) {
  const u16 = (v) => [(v >> 8) & 255, v & 255];
  const i16 = (v) => u16(v < 0 ? v + 65536 : v);
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const zeros = (n) => new Array(n).fill(0);
  const tables = {
    cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12),
      ...u16(4), ...u16(24), ...u16(0), ...u16(2), ...u16(2), ...u16(0), ...u16(0), ...u16(0xffff), ...u16(0), ...u16(0xffff), ...i16(1), ...u16(0)],
    glyf: [],
    head: [...u32(0x00010000), ...u32(0x00010000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0x000b), ...u16(1000), ...zeros(16),
      ...i16(0), ...i16(-200), ...i16(500), ...i16(800), ...u16(0), ...u16(8), ...i16(2), ...i16(0), ...i16(0)],
    hhea: [...u32(0x00010000), ...i16(800), ...i16(-200), ...i16(0), ...u16(500), ...i16(0), ...i16(0), ...i16(0), ...i16(1), ...i16(0), ...i16(0), ...zeros(8), ...i16(0), ...u16(1)],
    hmtx: [...u16(500), ...i16(0)],
    loca: [...u16(0), ...u16(0)],
    maxp: [...u32(0x00010000), ...u16(1), ...zeros(26)],
    name: [...u16(0), ...u16(0), ...u16(6)],
    post: [...u32(0x00030000), ...u32(0), ...i16(-100), ...i16(50), ...u32(1), ...zeros(16)],
  };
  if (withOs2) {
    // Version 1, 86 bytes: weight 400, width 5, typo ascender 800, descender -200, win ascent 800, descent 200.
    tables["OS/2"] = [...u16(1), ...i16(250), ...u16(400), ...u16(5), ...u16(0), ...zeros(20), ...i16(0), ...zeros(10), ...zeros(16), ...zeros(4),
      ...u16(0x40), ...u16(0), ...u16(0xffff), ...i16(800), ...i16(-200), ...i16(0), ...u16(800), ...u16(200), ...zeros(8)];
  }
  const tags = Object.keys(tables).sort();
  const header = 12 + 16 * tags.length;
  const entry = Math.floor(Math.log2(tags.length));
  const out = [...u32(0x00010000), ...u16(tags.length), ...u16(16 * 2 ** entry), ...u16(entry), ...u16(16 * tags.length - 16 * 2 ** entry)];
  const body = [];
  let offset = header;
  const sum = (bytes) => { let s = 0; for (let i = 0; i < bytes.length; i += 4) s = (s + ((bytes[i] << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0))) >>> 0; return s; };
  for (const tag of tags) {
    const data = tables[tag];
    out.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(sum(data)), ...u32(offset), ...u32(data.length));
    const padded = [...data, ...zeros((4 - (data.length % 4)) % 4)];
    body.push(...padded);
    offset += padded.length;
  }
  return new Uint8Array([...out, ...body]);
}

// The codes the layer writes. A character of the Basic Multilingual Plane is written as its own code
// point (two bytes, Identity-H); the surrogate block D800-DFFF holds no character, so a character
// beyond the BMP gets a code there, given out in order of first use. ToUnicode maps every code back.
export const ASTRAL = new Map();
export function codeOf(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x10000) return cp;
  if (!ASTRAL.has(ch)) ASTRAL.set(ch, 0xd800 + ASTRAL.size);
  return ASTRAL.get(ch);
}
export const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const utf16 = (ch) => [...ch].flatMap((c) => { const cp = c.codePointAt(0); return cp < 0x10000 ? [cp] : [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)]; });

// The whole map: one range per high byte (a bfrange may not cross a change of its first byte), the
// surrogate block left out, then one bfchar per character beyond the BMP.
export function toUnicodeCMap() {
  const ranges = [];
  for (let hi = 0; hi < 256; hi++) if (hi < 0xd8 || hi > 0xdf) ranges.push(`<${hex4(hi << 8)}> <${hex4((hi << 8) | 255)}> <${hex4(hi << 8)}>`);
  const blocks = [];
  for (let i = 0; i < ranges.length; i += 100) blocks.push(`${ranges.slice(i, i + 100).length} beginbfrange\n${ranges.slice(i, i + 100).join("\n")}\nendbfrange`);
  const astral = [...ASTRAL].map(([ch, code]) => `<${hex4(code)}> <${utf16(ch).map(hex4).join("")}>`);
  if (astral.length) blocks.push(`${astral.length} beginbfchar\n${astral.join("\n")}\nendbfchar`);
  return [
    "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
    "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange",
    ...blocks,
    "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end",
  ].join("\n");
}

export function type0Font(doc, v) {
  const descriptor = {
    Type: "FontDescriptor", FontName: "RedactoratorOCR", Flags: 4, FontBBox: [0, v.descent, v.width, v.ascent],
    ItalicAngle: 0, Ascent: v.ascent, Descent: v.descent, CapHeight: v.ascent, StemV: 0,
  };
  if (v.fontFile) {
    const ttf = emptyTrueType({ withOs2: v.fontFile === "ttf-os2" });
    descriptor.FontFile2 = doc.addStream(ttf, { Length1: ttf.length });
  }
  const cid = {
    Type: "Font", Subtype: "CIDFontType2", BaseFont: "RedactoratorOCR",
    CIDSystemInfo: { Registry: "(Adobe)", Ordering: "(Identity)", Supplement: 0 },
    FontDescriptor: doc.addObject(descriptor), DW: v.width,
  };
  cid.CIDToGIDMap = v.cidToGid === "Identity" ? "Identity" : doc.addStream(new Uint8Array(131072), {});
  return doc.addObject({
    Type: "Font", Subtype: "Type0", BaseFont: "RedactoratorOCR", Encoding: "Identity-H",
    DescendantFonts: [doc.addObject(cid)], ToUnicode: doc.addStream(toUnicodeCMap(), {}),
  });
}
