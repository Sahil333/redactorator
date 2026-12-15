// Six facts about the repo's MuPDF.js build that Phase 5 relies on, each asserted as observed: the
// second layer of D20 in docs/designs/pseudonyms-and-restore.md, whose appendix "Facts about
// MuPDF.js (slice S0b)" records them. A seventh, Phase 7's question Q10, says how our OCR layer can
// be taken out of a page that redaction rewrote (docs/designs/ocr-and-images.md, T34), and an eighth
// what the removal of text not drawn takes, and over what area, which deleting another program's
// layer rests on (T31). A new build that changes one fails here.
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import { putReplacement } from "./replace";
import { readText } from "./text";

const HEIGHT = 400;
type Resources = (document: mupdf.PDFDocument) => Record<string, unknown>;

function onePage(content: string, resources: Resources): mupdf.PDFDocument {
  const document = new mupdf.PDFDocument();
  document.insertPage(-1, document.addPage([0, 0, HEIGHT, HEIGHT], 0, document.addObject(resources(document)), content));
  return document;
}

const helvetica: Resources = (document) => ({
  Font: { F: document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }) },
});

interface Read {
  readonly c: string;
  readonly box: mupdf.Rect;
  readonly color: mupdf.Color;
}

function readChars(page: mupdf.Page): Read[] {
  const found: Read[] = [];
  const text = page.toStructuredText("preserve-whitespace");
  try {
    text.walk({
      onChar(c, _origin, _font, _size, quad, color) {
        const xs = [quad[0], quad[2], quad[4], quad[6]];
        const ys = [quad[1], quad[3], quad[5], quad[7]];
        found.push({ c, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color });
      },
    });
  } finally {
    text.destroy();
  }
  return found;
}

function reopened(bytes: Uint8Array): mupdf.PDFDocument {
  const document = mupdf.Document.openDocument(bytes.slice(), "application/pdf");
  if (!(document instanceof mupdf.PDFDocument)) throw new Error("Not a PDF");
  return document;
}

const textOf = (page: mupdf.Page) => readChars(page).map((read) => read.c).join("");

// `area` is in MuPDF's page space, y down.
function redactArea(page: mupdf.PDFPage, area: mupdf.Rect, image: number, lineArt: number, text: number): void {
  page.createAnnotation("Redact").setRect(area);
  page.applyRedactions(false, image, lineArt, text);
}

function contentOf(page: mupdf.PDFPage): string {
  const contents = page.getObject().get("Contents");
  if (!contents.isArray()) return contents.readStream().asString();
  return Array.from({ length: contents.length }, (_, index) => contents.get(index).readStream().asString()).join("\n");
}

function imagesOf(document: mupdf.PDFDocument, page: mupdf.PDFPage): Map<string, Uint8ClampedArray> {
  const images = new Map<string, Uint8ClampedArray>();
  page
    .getObject()
    .get("Resources")
    .get("XObject")
    .forEach((value, key) => {
      images.set(String(key), document.loadImage(value).toPixmap().getPixels().slice());
    });
  return images;
}

describe("1. Fonts inside the build", () => {
  const SAMPLES = {
    "Latin with accents": "Zoë Müller-Ångström Łódź",
    Greek: "Αλέξανδρος Παπαδόπουλος",
    Cyrillic: "Иван Петров Ёлкин",
    Devanagari: "राम शर्मा",
    Arabic: "محمد الأحمد",
    Hebrew: "דוד כהן",
    "Chinese (simplified)": "张伟 王芳",
    "Chinese (traditional)": "陳美玲 黃志強",
    Japanese: "やまだ タロウ 山田太郎",
    Korean: "김민수 이영희",
  };
  type Script = keyof typeof SAMPLES;
  const NIMBUS: readonly Script[] = ["Latin with accents", "Greek", "Cyrillic"];
  const DROID: readonly Script[] = [...NIMBUS, "Chinese (simplified)", "Chinese (traditional)", "Japanese", "Korean"];
  // Every name the build loads, what MuPDF calls the font it loads, and the scripts it writes whole.
  const FONTS: Record<string, { readonly loads: string; readonly writes: readonly Script[] }> = {
    Helvetica: { loads: "Helvetica", writes: NIMBUS },
    "Helvetica-Bold": { loads: "Helvetica-Bold", writes: NIMBUS },
    "Helvetica-Oblique": { loads: "Helvetica-Oblique", writes: NIMBUS },
    "Helvetica-BoldOblique": { loads: "Helvetica-BoldOblique", writes: NIMBUS },
    "Times-Roman": { loads: "Times-Roman", writes: NIMBUS },
    "Times-Bold": { loads: "Times-Bold", writes: NIMBUS },
    "Times-Italic": { loads: "Times-Italic", writes: NIMBUS },
    "Times-BoldItalic": { loads: "Times-BoldItalic", writes: NIMBUS },
    Courier: { loads: "Courier", writes: NIMBUS },
    "Courier-Bold": { loads: "Courier-Bold", writes: NIMBUS },
    "Courier-Oblique": { loads: "Courier-Oblique", writes: NIMBUS },
    "Courier-BoldOblique": { loads: "Courier-BoldOblique", writes: NIMBUS },
    Symbol: { loads: "Symbol", writes: [] },
    ZapfDingbats: { loads: "ZapfDingbats", writes: [] },
    "zh-Hans": { loads: "Droid Sans Fallback Regular", writes: DROID },
    "zh-Hant": { loads: "Droid Sans Fallback Regular", writes: DROID },
    ja: { loads: "Droid Sans Fallback Regular", writes: DROID },
    ko: { loads: "Droid Sans Fallback Regular", writes: DROID },
  };
  const scripts = Object.keys(SAMPLES).filter((script): script is Script => script in SAMPLES);
  const writesWhole = (font: mupdf.Font, sample: string) => [...sample].every((c) => c === " " || font.encodeCharacter(c.codePointAt(0) ?? 0) !== 0);

  test.each(Object.entries(FONTS))("%s loads by name and writes exactly its scripts", (name, { loads, writes }) => {
    const font = new mupdf.Font(name);
    expect(font.getName()).toBe(loads);
    expect(scripts.filter((script) => writesWhole(font, SAMPLES[script]))).toEqual(writes);
  });

  test.each(["Noto Sans", "Noto Serif", "Charis SIL", "Droid Sans Fallback", "Nimbus Sans", "Arial"])("%s does not load by name", (name) => {
    expect(() => new mupdf.Font(name)).toThrow(`cannot find builtin font with name '${name}'`);
  });

  test("no font of the build writes Devanagari, Arabic or Hebrew", () => {
    for (const name of Object.keys(FONTS)) {
      const font = new mupdf.Font(name);
      for (const script of ["Devanagari", "Arabic", "Hebrew"] as const) expect(writesWhole(font, SAMPLES[script])).toBe(false);
    }
  });

  // The embedded way of the appendix's question 1: the font embedded with `addFont`, its glyph
  // numbers as the string, the font subset, and the file saved and opened again.
  const written = Object.entries(FONTS).flatMap(([name, { writes }]) => writes.map((script) => [name, script] as const));
  test.each(written)("%s writes %s that MuPDF reads back exactly", (name, script) => {
    const font = new mupdf.Font(name);
    const glyphs = [...SAMPLES[script]].map((c) => font.encodeCharacter(c.codePointAt(0) ?? 0).toString(16).padStart(4, "0")).join("");
    const document = onePage(`BT /F 24 Tf 20 200 Td <${glyphs}> Tj ET`, (each) => ({ Font: { F: each.addFont(font) } }));
    document.subsetFonts();
    expect(textOf(reopened(document.saveToBuffer("garbage=4,compress").asUint8Array()).loadPage(0))).toBe(SAMPLES[script]);
  });
});

describe("2. The colour of each character", () => {
  const eightBit = (color: mupdf.Color) => color.map((channel) => Math.round(channel * 255));

  test("is given as RGB: the fill colour of filled text, converted from grey and CMYK", () => {
    const content = "BT /F 20 Tf 10 300 Td 1 0 0 rg (R) Tj 0 0.5 0 rg (G) Tj 0.5 g (H) Tj 0 1 1 0 k (C) Tj 2 Tr 1 0 0 RG 0 0 1 rg (B) Tj ET";
    const page = onePage(content, helvetica).loadPage(0);
    expect(readChars(page).map((read) => [read.c, eightBit(read.color)])).toEqual([
      ["R", [255, 0, 0]],
      ["G", [0, 128, 0]],
      ["H", [127, 128, 127]],
      ["C", [237, 28, 36]],
      ["B", [0, 0, 255]],
    ]);
  });

  test("is the stroke colour for text that is only stroked, and black for text that is not drawn", () => {
    const content = "BT /F 20 Tf 10 300 Td 0 0 1 rg 1 0 0 RG 1 Tr (S) Tj 3 Tr (I) Tj 7 Tr (K) Tj ET";
    const page = onePage(content, helvetica).loadPage(0);
    expect(readChars(page).map((read) => [read.c, eightBit(read.color)])).toEqual([
      ["S", [255, 0, 0]],
      ["I", [0, 0, 0]],
      ["K", [0, 0, 0]],
    ]);
  });
});

describe("3. A redaction applied for image pixels only", () => {
  // A 10 by 10 grey image drawn twice, each 100 points square: at x 100 and at x 250. Over the
  // first, a red square and a curve.
  const RECT = "120 188 10 10 re f";
  const CURVE = "110 190 m 120 198 130 190 v S";
  const GREY = 100;
  const document = onePage(`q 100 0 0 100 100 100 cm /Im Do Q q 100 0 0 100 250 100 cm /Im Do Q 1 0 0 rg ${RECT} 0 0 1 RG ${CURVE}`, (each) => ({
    XObject: {
      Im: each.addStream(new Uint8Array(100).fill(GREY), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: "DeviceGray" }),
    },
  }));
  const page = document.loadPage(0);
  // x 100 to 155 and, in PDF space, y 185 to 300: the first image's top row and part of its
  // second, its first five columns and part of its sixth. The square (x 120 to 130, y 188 to 198) and
  // the curve (x 110 to 130, y 190 to 198, with its control point) lie wholly inside.
  redactArea(page, [100, HEIGHT - 300, 155, HEIGHT - 185], mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_NONE);
  const [first, second] = imagesOf(document, page).values();

  test("blanks to white every pixel the area touches, partly covered ones too, and no other", () => {
    const blanked = (index: number) => Math.floor(index / 10) <= 1 && index % 10 <= 5;
    expect(first).toEqual(Uint8ClampedArray.from({ length: 100 }, (_, index) => (blanked(index) ? 255 : GREY)));
  });

  test("leaves the same image drawn outside the area as it was", () => {
    expect(second).toEqual(new Uint8ClampedArray(100).fill(GREY));
  });

  test("leaves every drawing, also those wholly inside the area", () => {
    const content = contentOf(page);
    expect(content).toContain(RECT);
    expect(content).toContain(CURVE);
  });
});

describe("4. A redaction applied to text only, at a character's edge", () => {
  const SIZE = 100;
  const letter = (c: string) => onePage(`BT /F ${SIZE} Tf 100 100 Td (${c}) Tj ET`, helvetica);
  const INK_PIXELS_A_POINT = 4;
  function inkIn(c: string, [x0, y0, x1, y1]: mupdf.Rect): number {
    const pixmap = letter(c).loadPage(0).toPixmap([INK_PIXELS_A_POINT, 0, 0, INK_PIXELS_A_POINT, 0, 0], mupdf.ColorSpace.DeviceGray, false);
    const [width, pixels] = [pixmap.getWidth(), pixmap.getPixels()];
    let ink = 0;
    for (let y = Math.ceil(y0 * INK_PIXELS_A_POINT); y < Math.floor(y1 * INK_PIXELS_A_POINT); y++) for (let x = Math.ceil(x0 * INK_PIXELS_A_POINT); x < Math.floor(x1 * INK_PIXELS_A_POINT); x++) if ((pixels[y * width + x] ?? 255) < 128) ink++;
    return ink;
  }
  function removedBy(c: string, area: mupdf.Rect): boolean {
    const page = letter(c).loadPage(0);
    redactArea(page, area, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    return textOf(page) === "";
  }
  const part = (c: string, [fx0, fy0, fx1, fy1]: readonly [number, number, number, number]): mupdf.Rect => {
    const [read] = readChars(letter(c).loadPage(0));
    if (read === undefined) throw new Error("No character");
    const [x0, y0, x1, y1] = read.box;
    const [w, h] = [x1 - x0, y1 - y0];
    return [x0 + fx0 * w, y0 + fy0 * h, x0 + fx1 * w, y0 + fy1 * h];
  };

  test.each([
    ["covers it whole", "I", [-0.1, -0.1, 1.1, 1.1], "some", true],
    ["covers its centre only, on its ink", "I", [0.45, 0.45, 0.55, 0.55], "some", true],
    ["covers its centre only, off its ink (inside an O)", "O", [0.49, 0.49, 0.51, 0.51], "none", true],
    ["covers its left edge past a tenth of its width, off its ink", "I", [-0.1, 0.4, 0.2, 0.6], "none", true],
    ["covers its left edge within a tenth of its width, on its ink (an underscore's end)", "_", [-0.1, 0.5, 0.05, 0.9], "some", false],
    ["covers its left edge within a tenth of its width, off its ink", "I", [-0.1, 0.4, 0.05, 0.6], "none", false],
  ] as const)("a box that %s: the character %s, ink under the box %s, removed %s", (_, c, fractions, ink, removed) => {
    const area = part(c, fractions);
    expect(inkIn(c, area) > 0).toBe(ink === "some");
    expect(removedBy(c, area)).toBe(removed);
  });

  test.each([
    ["left", [-0.1, 0.4, 0.09, 0.6], [-0.1, 0.4, 0.11, 0.6]],
    ["right", [0.91, 0.4, 1.1, 0.6], [0.89, 0.4, 1.1, 0.6]],
    ["top", [0.4, -0.1, 0.6, 0.09], [0.4, -0.1, 0.6, 0.11]],
    ["bottom", [0.4, 0.91, 0.6, 1.1], [0.4, 0.89, 0.6, 1.1]],
  ] as const)("removes a character when a box reaches more than a tenth into its box from the %s", (_, short, past) => {
    for (const c of ["I", "O", "W"]) {
      expect(removedBy(c, part(c, short))).toBe(false);
      expect(removedBy(c, part(c, past))).toBe(true);
    }
  });
});

describe("5. Saving one document twice", () => {
  const source = onePage("q 100 0 0 100 100 100 cm /Im Do Q q 50 0 0 50 300 300 cm /Im Do Q 0 0 1 RG 2 w 110 110 m 190 190 l S BT /F 20 Tf 50 300 Td (Alice Smith wrote this) Tj ET", (each) => ({
    ...helvetica(each),
    XObject: {
      Im: each.addStream(Uint8Array.from({ length: 300 }, (_, index) => (index * 37) % 256), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: "DeviceRGB" }),
    },
  }));
  const id = source.newArray();
  id.push(source.newByteString([1, 2, 3, 4, 5, 6, 7, 8]));
  id.push(source.newByteString([1, 2, 3, 4, 5, 6, 7, 8]));
  source.getTrailer().put("ID", id);
  const bytes = source.saveToBuffer("compress").asUint8Array().slice();

  // The writer's steps today (engine/pdf/write/redact.ts): text, then pixels and covered line
  // art, then a box drawn on top, and a full save.
  function written(): Uint8Array {
    const document = reopened(bytes);
    const page = document.loadPage(0);
    redactArea(page, [45, HEIGHT - 320, 110, HEIGHT - 295], mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    redactArea(page, [100, HEIGHT - 200, 150, HEIGHT - 150], mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_NONE);
    page.getObject().delete("Annots");
    const contents = document.newArray();
    contents.push(page.getObject().get("Contents"));
    contents.push(document.addStream("q 0 g 100 150 50 50 re f Q\n", {}));
    page.getObject().put("Contents", contents);
    document.getTrailer().delete("Info");
    return document.saveToBuffer("garbage=4,compress,encrypt=none").asUint8Array().slice();
  }
  const [a, b] = [written(), written()];
  const opened = (saved: Uint8Array) => {
    const document = reopened(saved);
    const page = document.loadPage(0);
    return { content: contentOf(page), images: imagesOf(document, page), id: document.getTrailer().get("ID") };
  };

  test("gives the same page content streams and the same image pixels", () => {
    const [first, second] = [opened(a), opened(b)];
    expect(first.content).toBe(second.content);
    expect(first.images.size).toBe(2);
    expect(first.images).toEqual(second.images);
  });

  test("gives files that differ only in the second string of the trailer's ID", () => {
    const [first, second] = [opened(a), opened(b)];
    expect(first.id.get(0).asByteString()).toEqual(second.id.get(0).asByteString());
    expect(first.id.get(1).asByteString()).not.toEqual(second.id.get(1).asByteString());
    // The ID is the trailer's last entry. Its second string is random bytes, which MuPDF writes as
    // hex or as a literal string, so it is cut out by place, not by its form.
    const withoutId = (saved: Uint8Array) => {
      const text = Array.from(saved, (byte) => String.fromCharCode(byte)).join("");
      const end = text.lastIndexOf(">>", text.lastIndexOf("startxref"));
      const start = text.lastIndexOf("/ID[", end);
      if (start < 0) throw new Error("no /ID in the trailer");
      return text.slice(0, start) + text.slice(end);
    };
    expect(withoutId(a)).toBe(withoutId(b));
  });
});

describe("6. Applying redactions on a page", () => {
  test("also applies the Redact annotations the file already held", () => {
    // The file's own annotation lies over the first line; ours over the second.
    const original = onePage("BT /F 20 Tf 10 300 Td (AAAA) Tj 0 -100 Td (BBBB) Tj ET", helvetica);
    original.loadPage(0).createAnnotation("Redact").setRect([5, HEIGHT - 305, 70, HEIGHT - 275]);
    const document = reopened(original.saveToBuffer("").asUint8Array());
    const page = document.loadPage(0);
    expect(textOf(page)).toBe("AAAABBBB");
    redactArea(page, [5, HEIGHT - 205, 70, HEIGHT - 175], mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    expect(textOf(page)).toBe("");
    expect(page.getObject().get("Annots").length).toBe(0);
  });
});

describe("7. Taking our layer out of a page redaction rewrote (Q10)", () => {
  // MuPDF's text removal that takes only text not drawn (render mode 3, or no opacity); MuPDF.js
  // names no constant for it.
  const REDACT_TEXT_REMOVE_INVISIBLE = 2;
  const PICTURE = `q ${HEIGHT} 0 0 ${HEIGHT} 0 0 cm /Im Do Q`;
  // A typed stamp inside the box of the layer's word "Claim", and a typed line apart.
  const TYPED = "BT /F 6 Tf 0 Tr 0 g 1 0 0 1 62 301 Tm (PAID) Tj ET BT /F 12 Tf 0 Tr 0 g 1 0 0 1 60 100 Tm (Typed line) Tj ET";
  // Our layer as the layer step writes it: one text object a word, render mode 3, a space after
  // each word but the last of its line.
  const LAYER = [
    "BT /F 12 Tf 3 Tr 1 0 0 1 60 300 Tm [(Claim) ( ) 0] TJ ET",
    "BT /F 12 Tf 3 Tr 1 0 0 1 106 300 Tm [(Desmond) ( ) 0] TJ ET",
    "BT /F 12 Tf 3 Tr 1 0 0 1 168 300 Tm (Achterberg) Tj ET",
  ].join("\n");
  type Way = "named mark" | "form" | "second pass";

  /** The page: a picture over it all, the typed text, and our layer held the way `way` holds it. */
  function scan(way: Way): mupdf.PDFDocument {
    let ocg: mupdf.PDFObject | undefined;
    const document = onePage(way === "named mark" ? `${PICTURE} ${TYPED} /OC /OCR BDC ${LAYER} EMC` : way === "form" ? `${PICTURE} ${TYPED} /OCR Do` : `${PICTURE} ${TYPED} ${LAYER}`, (each) => {
      const font = helvetica(each);
      ocg = each.addObject({ Type: "OCG", Name: "OCR" });
      const layer = each.addStream(LAYER, { Type: "XObject", Subtype: "Form", BBox: [0, 0, HEIGHT, HEIGHT], Resources: font });
      const picture = each.addStream(new Uint8Array(100).fill(200), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: "DeviceGray" });
      return { ...font, XObject: { Im: picture, ...(way === "form" ? { OCR: layer } : {}) }, Properties: { OCR: ocg } };
    });
    if (way === "named mark" && ocg !== undefined) document.getTrailer().get("Root").put("OCProperties", { OCGs: [ocg], D: { ON: [ocg] } });
    return document;
  }

  /** The writer's text pass: "Desmond" removed, and the stand-in PERSON_1 written at its place (patch 0006). */
  function pseudonymised(document: mupdf.PDFDocument): void {
    const page = document.loadPage(0);
    const { text, ink, places } = readText(page);
    const start = text.chars.map(({ c }) => c).join("").indexOf("Desmond");
    const bands = ink.chars.slice(start, start + "Desmond".length).flatMap(({ box }) => (box === undefined ? [] : [box]));
    const area: mupdf.Rect = [Math.min(...bands.map((b) => b.x0)), Math.min(...bands.map((b) => b.y0)), Math.max(...bands.map((b) => b.x1)), Math.max(...bands.map((b) => b.y1))];
    const annotation = page.createAnnotation("Redact");
    annotation.setRect(area);
    const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    const at = places[start]?.origin;
    if (at === undefined) throw new Error("No origin");
    putReplacement(document, page, annotation, { text: "PERSON_1", font: { object: font, advance: () => 600 }, at, width: 80 });
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  }

  /** `document` saved with a layer that is off, opened again (MuPDF reads which layers are off as it opens a file), and saved with `drop-hidden-oc`. */
  function droppingHidden(document: mupdf.PDFDocument, off: mupdf.PDFObject): Uint8Array {
    document.getTrailer().get("Root").put("OCProperties", { OCGs: [off], D: { OFF: [off] } });
    return reopened(document.saveToBuffer("").asUint8Array()).saveToBuffer("drop-hidden-oc,garbage=4,compress").asUint8Array().slice();
  }

  /** The three things T34 asks of a page once our layer is taken out. */
  function judged(saved: Uint8Array) {
    const read = textOf(reopened(saved).loadPage(0)).replace(/\s/g, "");
    return { ocrGone: !/Claim|Desmond|Achterberg/.test(read), othersKept: read.includes("PAID") && read.includes("Typedline"), standIn: read.includes("PERSON_1") };
  }

  test("way 1: redaction keeps a named mark round the layer, but writes the stand-in inside it, so taking the mark out takes the stand-in", () => {
    const document = scan("named mark");
    pseudonymised(document);
    const content = contentOf(document.loadPage(0)).replace(/\s+/g, " ");
    expect(content).toMatch(/\/OC ?\/OCR BDC.*PERSON_1.*EMC/);
    const ocg = document.loadPage(0).getObject().get("Resources").get("Properties").get("OCR");
    expect(judged(droppingHidden(document, ocg))).toEqual({ ocrGone: true, othersKept: true, standIn: false });
  });

  test("way 2: redaction draws a copy of the layer's form and writes the stand-in inside the copy, so taking the form out takes the stand-in", () => {
    const document = scan("form");
    pseudonymised(document);
    const page = document.loadPage(0);
    const forms: string[] = [];
    page.getObject().get("Resources").get("XObject").forEach((value) => {
      if (value.get("Subtype").asName() === "Form") forms.push(value.readStream().asString());
    });
    expect(forms).toHaveLength(1);
    expect(forms[0]).toContain("PERSON_1");
    expect(contentOf(page)).not.toContain("PERSON_1");
    const off = document.addObject({ Type: "OCG", Name: "OCR" });
    page.getObject().get("Resources").get("XObject").forEach((value) => {
      if (value.get("Subtype").asName() === "Form") value.put("OC", off);
    });
    expect(judged(droppingHidden(document, off))).toEqual({ ocrGone: true, othersKept: true, standIn: false });
  });

  test("way 3 holds: a second pass that takes only text not drawn, one area a layer character, takes every one and keeps the typed stamp inside a word box and the stand-in, which the patch writes drawn", () => {
    // The areas as the writer gives them: one Redact annotation, one quad point a character.
    // The layer's characters, read where the layer step put them: its spaces too.
    const layer = readChars(onePage(LAYER, helvetica).loadPage(0));
    const document = scan("second pass");
    pseudonymised(document);
    const page = document.loadPage(0);
    page.createAnnotation("Redact").setQuadPoints(layer.map(({ box: [x0, y0, x1, y1] }): mupdf.Quad => [x0, y0, x1, y0, x0, y1, x1, y1]));
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE_INVISIBLE);
    const saved = document.saveToBuffer("garbage=4,compress").asUint8Array().slice();
    expect(judged(saved)).toEqual({ ocrGone: true, othersKept: true, standIn: true });
    // Nothing of the layer is left, not even its spaces, and the picture is still drawn.
    const after = reopened(saved).loadPage(0);
    expect(textOf(after).replace(/\s/g, "")).toBe("PAIDTypedlinePERSON_1");
    expect(contentOf(after)).toMatch(/\/Im\w* Do/);
  });
});

describe("8. The removal of text not drawn, and the area it takes (T31)", () => {
  const REDACT_TEXT_REMOVE_INVISIBLE = 2;
  const PICTURE = `q 200 0 0 200 100 100 cm /Im Do Q`;
  // Each word on its own line, over the picture (y 100 to 300) but the first, which is drawn before it.
  const TEXT = [
    "BT /F 12 Tf 0 Tr 1 0 0 1 110 280 Tm (Under) Tj ET",
    PICTURE,
    "BT /F 12 Tf 0 Tr 1 0 0 1 110 260 Tm (Shown) Tj ET",
    "BT /F 12 Tf 3 Tr 1 0 0 1 110 240 Tm (Hidden) Tj ET",
    "q /Clear gs BT /F 12 Tf 0 Tr 1 0 0 1 110 220 Tm (Clear) Tj ET Q",
    "q BT /F 12 Tf 7 Tr 1 0 0 1 110 200 Tm (Clip) Tj ET Q",
    "BT /F 12 Tf 1 g 0 Tr 1 0 0 1 110 180 Tm (White) Tj ET",
  ].join("\n");
  const page = () =>
    onePage(TEXT, (document) => ({
      ...helvetica(document),
      ExtGState: { Clear: document.addObject({ Type: "ExtGState", ca: 0 }) },
      XObject: { Im: document.addStream(new Uint8Array(100).fill(255), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: "DeviceGray" }) },
    })).loadPage(0);
  const words = (each: mupdf.Page) => textOf(each);

  test("takes text in render mode 3 and text filled with no opacity; keeps visible text, text under a picture, text used as a clip and white text", () => {
    const each = page();
    expect(words(each)).toBe("UnderShownHiddenClearClipWhite");
    redactArea(each, [0, 0, HEIGHT, HEIGHT], mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE_INVISIBLE);
    expect(words(each)).toBe("UnderShownClipWhite");
    expect(contentOf(each)).toMatch(/\/Im\w* Do/);
  });

  test("takes such text only where its area reaches into the letter, as the text removal does", () => {
    const each = page();
    // "Hidden" lies from y 240 to about 252 in PDF space; MuPDF's page space runs y down.
    redactArea(each, [100, HEIGHT - 250, 130, HEIGHT - 245], mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE_INVISIBLE);
    expect(words(each)).toBe("UnderShownenClearClipWhite");
  });

  test("takes a four-corner area by its upright rectangle", () => {
    const each = page();
    const [hidden] = readChars(each).filter(({ c }) => c === "H");
    if (hidden === undefined) throw new Error("No letter");
    const [x0, y0] = hidden.box;
    // A thin band along the rising diagonal of a square whose upper left corner holds the "H": the
    // band passes far from the letter, and its upright rectangle is the whole square.
    const [left, top, side] = [x0 - 1, y0 - 1, 60];
    each.createAnnotation("Redact").setQuadPoints([[left, top + side - 1, left + side - 1, top, left + 1, top + side, left + side, top + 1]]);
    each.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, REDACT_TEXT_REMOVE_INVISIBLE);
    // "Hidden" lies in the square and the band does not cross it; "Clear", below, is in the square too.
    expect(words(each)).toBe("UnderShownClipWhite");
  });
});
