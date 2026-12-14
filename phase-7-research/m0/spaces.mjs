// M0, part 2, a follow-up of font.mjs: does a space read between the words PaddleOCR actually gives?
//
// T21 writes each word as its own text object "with their gaps, so a space is read between them".
// font.mjs found that MuPDF reads a space only for a gap of about 0.2 to 0.8 em. This script writes
// the spike's own PP-OCRv5 readings (its browser run on the program-made pages, outside the
// repository) into a one-page PDF each, in T22's font (CIDToGIDMap to glyph 0), and counts, for every
// pair of neighbouring words on one of the engine's lines, what the app's reading puts between them.
//
// Three ways of writing a line:
//   gaps          T21 as drafted: the words alone, at their boxes
//   space-object  also a space code in each gap wider than nothing, fitted into it, as its own object
//   space-tj      each word but its line's last ends with a space code pulled back to no width
//                 (`[<word> <0020> 500] TJ`), so the gap is left as it is
//
//   node phase-7-research/m0/spaces.mjs [--pages 10] [--out <folder>]
//
// Prints counts only; the readings' text never leaves the data folder.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as mupdf from "mupdf";
import { ASTRAL, codeOf, hex4, type0Font } from "./layer-font.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const DATA = process.env.REDACTORATOR_OCR_DATA ?? join(homedir(), "redactorator-data", "phase-7");
const PAGES = Number(arg("pages", "10"));
const OUT = arg("out", "m0-spaces-out");
mkdirSync(OUT, { recursive: true });
const FONT = { width: 500, ascent: 800, descent: -200, fontFile: "ttf", cidToGid: "stream0" };
const READING_OPTIONS = "preserve-whitespace,ignore-actualtext";
const PT = 72 / 300;

// A word of the reading as written: its baseline's start (y up, points), angle, width and height.
function placed(word, pageH) {
  const [tl, , br, bl] = word.quad.map(([x, y]) => [x * PT, pageH - y * PT]);
  const dx = br[0] - bl[0], dy = br[1] - bl[1];
  const width = Math.hypot(dx, dy), c = dx / width, s = dy / width;
  const height = Math.abs((tl[0] - bl[0]) * -s + (tl[1] - bl[1]) * c);
  return { text: word.text, line: word.line, x: bl[0], y: bl[1], c, s, width, height };
}

function wordOp(w, codes, { trailingSpace = false, width = w.width, n = [...w.text].length } = {}) {
  const tz = (100 * width) / (n * w.height * (FONT.width / 1000));
  const lift = (-FONT.descent / 1000) * w.height;
  const ox = w.x - lift * w.s, oy = w.y + lift * w.c;
  const show = trailingSpace ? `[<${codes}> <0020> ${FONT.width}] TJ` : `<${codes}> Tj`;
  return `BT /F ${w.height.toFixed(4)} Tf 3 Tr ${tz.toFixed(4)} Tz ${w.c.toFixed(6)} ${w.s.toFixed(6)} ${(-w.s).toFixed(6)} ${w.c.toFixed(6)} ${ox.toFixed(4)} ${oy.toFixed(4)} Tm ${show} ET`;
}

function layer(words, how) {
  const ops = [];
  for (const [i, w] of words.entries()) {
    const next = words[i + 1]?.line === w.line ? words[i + 1] : undefined;
    const codes = [...w.text].map((ch) => hex4(codeOf(ch))).join("");
    ops.push(wordOp(w, codes, { trailingSpace: how === "space-tj" && next !== undefined }));
    if (how === "space-object" && next) {
      const end = [w.x + w.width * w.c, w.y + w.width * w.s];
      const gap = (next.x - end[0]) * w.c + (next.y - end[1]) * w.s;
      if (gap > 0.01) ops.push(wordOp({ ...w, x: end[0], y: end[1] }, "0020", { width: gap, n: 1 }));
    }
  }
  return ops.join("\n");
}

function pdf(words, how, pageW, pageH) {
  ASTRAL.clear();
  const doc = new mupdf.PDFDocument();
  const content = layer(words, how);
  const resources = doc.addObject({ Font: { F: type0Font(doc, FONT) } });
  doc.insertPage(-1, doc.addPage([0, 0, pageW, pageH], 0, resources, content));
  const bytes = doc.saveToBuffer("compress").asUint8Array().slice();
  doc.destroy();
  return bytes;
}

// The page as the app reads it: a sequence of letters with their quads, " " and "\n" (a line's end).
function read(bytes) {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  const page = doc.loadPage(0);
  const st = page.toStructuredText(READING_OPTIONS);
  const seq = [];
  st.walk({ onChar(c, _o, _f, _s, quad) { seq.push({ c, quad }); }, endLine() { seq.push({ c: "\n" }); } });
  st.destroy(); page.destroy(); doc.destroy();
  return seq;
}

// Each written letter's centre, in MuPDF's page space (y down).
function letterCentres(words, pageH) {
  const out = [];
  for (const [wi, w] of words.entries()) {
    const n = [...w.text].length, step = w.width / n;
    [...w.text].forEach((ch, li) => {
      const along = (li + 0.5) * step, up = w.height * 0.5;
      out.push({ wi, li, c: ch, at: [w.x + along * w.c - up * w.s, pageH - (w.y + along * w.s + up * w.c)] });
    });
  }
  return out;
}

function judge(words, seq, pageH) {
  const letters = letterCentres(words, pageH);
  const owner = seq.map((g) => {
    if (g.c === " " || g.c === "\n") return null;
    const at = [(g.quad[0] + g.quad[2] + g.quad[4] + g.quad[6]) / 4, (g.quad[1] + g.quad[3] + g.quad[5] + g.quad[7]) / 4];
    let best = null, d = Infinity;
    for (const l of letters) { const e = Math.hypot(l.at[0] - at[0], l.at[1] - at[1]); if (e < d) { d = e; best = l; } }
    return best;
  });
  const misread = owner.filter((o, i) => o && o.c !== seq[i].c).length;
  const lastAt = new Map(), firstAt = new Map();
  owner.forEach((o, i) => { if (!o) return; if (o.li === [...words[o.wi].text].length - 1) lastAt.set(o.wi, i); if (o.li === 0 && !firstAt.has(o.wi)) firstAt.set(o.wi, i); });
  const counts = { pairs: 0, space: 0, none: 0, newline: 0, spaces: 0, other: 0 };
  for (let i = 0; i + 1 < words.length; i++) {
    if (words[i + 1].line !== words[i].line) continue;
    counts.pairs++;
    const a = lastAt.get(i), b = firstAt.get(i + 1);
    if (a === undefined || b === undefined || b <= a) { counts.other++; continue; }
    const between = seq.slice(a + 1, b).map((g) => g.c).join("");
    if (between === "") counts.none++;
    else if (between === " ") counts.space++;
    else if (/^ *$/.test(between)) counts.spaces++;
    else if (/^[ \n]*$/.test(between)) counts.newline++;
    else counts.other++;
  }
  return { ...counts, letters: letters.length, readLetters: owner.filter(Boolean).length, misread };
}

const results = {};
for (const set of ["s1-t2", "s2-phone"]) {
  const folder = join(DATA, "runs", "c2-ppocrv5-latin-web-wasm", set);
  const files = readdirSync(folder).filter((f) => f.endsWith(".json")).sort().slice(0, PAGES);
  for (const how of ["gaps", "space-object", "space-tj"]) {
    const total = { pages: 0, pairs: 0, space: 0, none: 0, newline: 0, spaces: 0, other: 0, letters: 0, readLetters: 0, misread: 0 };
    for (const f of files) {
      const stem = f.slice(0, -5);
      const picture = new mupdf.Image(readFileSync(join(DATA, "sets", set, `${stem}.jpg`)));
      const pageW = picture.getWidth() * PT, pageH = picture.getHeight() * PT;
      const words = JSON.parse(readFileSync(join(folder, f), "utf8")).words.filter((w) => w.text.trim() !== "").map((w) => placed(w, pageH));
      const r = judge(words, read(pdf(words, how, pageW, pageH)), pageH);
      total.pages++;
      for (const k of Object.keys(r)) total[k] += r[k];
    }
    results[`${set} ${how}`] = total;
    const pc = (k) => ((100 * total[k]) / total.pairs).toFixed(1);
    console.log(`${set} ${how}: ${total.pages} pages, ${total.pairs} pairs: one space ${pc("space")}%, none ${pc("none")}%, line break ${pc("newline")}%, two or more spaces ${pc("spaces")}%, other ${pc("other")}%; letters ${total.readLetters}/${total.letters} read, ${total.misread} misread`);
  }
}
writeFileSync(join(OUT, "spaces.json"), JSON.stringify(results, null, 1));
