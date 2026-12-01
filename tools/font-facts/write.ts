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
 * What to write, and how. `embedded`: the font embedded with `addFont` (Identity-H, with a
 * ToUnicode map), its glyph numbers as the string, and the font subset before saving. `cjk`: the
 * font named with `addCJKFont` for the script's own language and not embedded, the string in
 * UTF-16.
 */
type Write =
  | { readonly method: "embedded"; readonly font: string; readonly scripts: readonly Script[] }
  | { readonly method: "cjk"; readonly font: mupdf.FontCJKLanguage; readonly scripts: readonly Script[] };

const NIMBUS: readonly Script[] = ["latin", "greek", "cyrillic"];
const WRITES: readonly Write[] = [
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

function shown(font: mupdf.Font, method: Write["method"], text: string): string {
  if (method === "cjk") return Array.from({ length: text.length }, (_, index) => hex4(text.charCodeAt(index))).join("");
  const codes = [...text].map((c) => c.codePointAt(0) ?? 0);
  const glyphs = codes.map((code) => font.encodeCharacter(code));
  if (glyphs.some((glyph, index) => glyph === 0 && codes[index] !== 32)) throw new Error(`${font.getName()} cannot write ${text}`);
  return glyphs.map(hex4).join("");
}

function write(what: Write, text: string): Uint8Array {
  const font = new mupdf.Font(what.font);
  const document = new mupdf.PDFDocument();
  const added = what.method === "embedded" ? document.addFont(font) : document.addCJKFont(font, what.font);
  const resources = document.addObject({ Font: { F: added } });
  document.insertPage(-1, document.addPage([0, 0, 595, 200], 0, resources, `BT /F 24 Tf 36 100 Td <${shown(font, what.method, text)}> Tj ET`));
  if (what.method === "embedded") document.subsetFonts();
  const bytes = document.saveToBuffer("garbage=4,compress").asUint8Array().slice();
  document.destroy();
  return bytes;
}

const folder = mkdtempSync(join(tmpdir(), "font-facts-"));
const manifest = WRITES.flatMap((what) =>
  what.scripts.map((script) => {
    const { font, method } = what;
    const file = `${font}-${script}-${method}.pdf`;
    const bytes = write(what, SAMPLES[script]);
    writeFileSync(join(folder, file), bytes);
    return { file, font, loads: new mupdf.Font(font).getName(), script, method, text: SAMPLES[script], bytes: bytes.length };
  }),
);
writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(folder);
