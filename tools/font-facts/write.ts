// For question 1 of docs/designs/pseudonyms-and-restore/mupdf-facts.md: writes one small PDF for
// each font of the MuPDF build and each script it can write, and a manifest of what each holds,
// into a new temporary folder. `tests/oracle/font_facts.py` reads them with pdfminer and PDFium.
//
// Run: pnpm build:tools && node tools/.build/font-facts.mjs
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as mupdf from "mupdf";

const SAMPLES = {
  latin: "Renée Šťastná-Øberg Żółć",
  greek: "Ελένη Γεωργίου",
  cyrillic: "Ольга Щукина-Юрьева",
  "chinese-simplified": "李娜 刘洋",
  "chinese-traditional": "林雅婷 吳建國",
  japanese: "すずき ハナコ 鈴木花子",
  korean: "박지훈 최수빈",
};
type Script = keyof typeof SAMPLES;

/**
 * How the text is written. `embedded`: the font embedded with `addFont` (Identity-H, with a
 * ToUnicode map), its glyph numbers as the string, and the font subset before saving. `cjk`: the
 * font named with `addCJKFont` for the script's own language and not embedded, the string in
 * UTF-16.
 */
type Method = "embedded" | "cjk";

const NIMBUS: readonly Script[] = ["latin", "greek", "cyrillic"];
const WRITES: readonly { readonly font: string; readonly method: Method; readonly scripts: readonly Script[] }[] = [
  { font: "Helvetica", method: "embedded", scripts: NIMBUS },
  { font: "Times-Roman", method: "embedded", scripts: NIMBUS },
  { font: "Courier", method: "embedded", scripts: NIMBUS },
  // zh-Hant, ja and ko load the same font, Droid Sans Fallback.
  { font: "zh-Hans", method: "embedded", scripts: [...NIMBUS, "chinese-simplified", "chinese-traditional", "japanese", "korean"] },
  { font: "zh-Hans", method: "cjk", scripts: ["chinese-simplified"] },
  { font: "zh-Hant", method: "cjk", scripts: ["chinese-traditional"] },
  { font: "ja", method: "cjk", scripts: ["japanese"] },
  { font: "ko", method: "cjk", scripts: ["korean"] },
];

const hex4 = (n: number) => n.toString(16).padStart(4, "0");
const isCJKLanguage = (name: string): name is mupdf.FontCJKLanguage => name in mupdf.Font.CJK_ORDERING_BY_LANG;

function addedFont(document: mupdf.PDFDocument, font: mupdf.Font, name: string, method: Method): mupdf.PDFObject {
  if (method === "embedded") return document.addFont(font);
  if (!isCJKLanguage(name)) throw new Error(`${name} is not a CJK language`);
  return document.addCJKFont(font, name);
}

/** The text as a hex string for `Tj`: glyph numbers for `embedded`, UTF-16 for `cjk`. */
function shown(font: mupdf.Font, method: Method, text: string): string {
  const codes = [...text].map((c) => c.codePointAt(0) ?? 0);
  if (method === "cjk") {
    if (codes.some((code) => code > 0xffff)) throw new Error(`${text} needs UTF-16 surrogates, which this tool does not write`);
    return codes.map(hex4).join("");
  }
  const glyphs = codes.map((code) => font.encodeCharacter(code));
  if (glyphs.some((glyph, index) => glyph === 0 && codes[index] !== 32)) throw new Error(`${font.getName()} cannot write ${text}`);
  return glyphs.map(hex4).join("");
}

function write(name: string, method: Method, text: string): Uint8Array {
  const font = new mupdf.Font(name);
  const document = new mupdf.PDFDocument();
  const resources = document.addObject({ Font: { F: addedFont(document, font, name, method) } });
  document.insertPage(-1, document.addPage([0, 0, 595, 200], 0, resources, `BT /F 24 Tf 36 100 Td <${shown(font, method, text)}> Tj ET`));
  if (method === "embedded") document.subsetFonts();
  const bytes = document.saveToBuffer("garbage=4,compress").asUint8Array().slice();
  document.destroy();
  return bytes;
}

const folder = mkdtempSync(join(tmpdir(), "font-facts-"));
const manifest = WRITES.flatMap(({ font, method, scripts }) =>
  scripts.map((script) => {
    const file = `${font}-${script}-${method}.pdf`;
    const bytes = write(font, method, SAMPLES[script]);
    writeFileSync(join(folder, file), bytes);
    return { file, font, loads: new mupdf.Font(font).getName(), script, method, text: SAMPLES[script], bytes: bytes.length };
  }),
);
writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(folder);
