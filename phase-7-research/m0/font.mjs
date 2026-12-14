// M0, part 2 (design question Q3, decision T22): does MuPDF read back an invisible OCR layer written
// in one font that draws nothing?
//
// Writes a one-page PDF holding a program-made picture and, in a content stream of its own after the
// picture, invisible words (text render mode 3, one text object per word, each at a given four-corner
// box and fitted to its length with Tz), then reads the page back the way the app reads page text
// (engine/pdf/text.ts: toStructuredText with READING_OPTIONS, walked char by char) and checks:
//   - each letter reads back with its character;
//   - each letter's box is within half a point of where it was placed (the word's box cut into equal
//     parts, as one width for every code makes them), both as the app's upright box and corner by
//     corner;
//   - a space is read between the words of a line;
//   - every character of PaddleOCR's Latin dictionary reads back (the coverage page);
//   - the page draws the same pixels with and without the layer, and, for fonts that should draw
//     nothing, also with the layer drawn in render mode 0.
//
// Each construction ("variant") is tried in turn; the summary says which pass.
//
//   node phase-7-research/m0/font.mjs [--out <folder>] [--dict <latin-chars.json>] [--variant <name>]
//
// It imports the repository's own MuPDF build (node_modules/mupdf, the vendored, patched 1.28.6) and
// writes only into --out (default: the scratch folder given, or ./m0-font-out).

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as mupdf from "mupdf";
import { ASTRAL, codeOf, hex4, type0Font } from "./layer-font.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const OUT = arg("out", "m0-font-out");
const DICT = arg("dict", join(homedir(), "redactorator-data/phase-7/downloads/ppocrv5/latin-chars.json"));
const ONLY = arg("variant");
mkdirSync(OUT, { recursive: true });

// The app's reading options (engine/pdf/readingOptions.ts).
const READING_OPTIONS = "preserve-whitespace,ignore-actualtext";
const PAGE_W = 612, PAGE_H = 792;
const TOLERANCE = 0.5;

// The constructions tried. `width` is the advance of every code in thousandths of an em; `ascent`
// and `descent` are where the font's box lies about the baseline, so a word box of height h is
// written at size h with the baseline h × descent / 1000 above its bottom.
const VARIANTS = {
  // T22's first construction: Type 0, Identity-H, an embedded TrueType whose glyphs have no outline,
  // DW for every code, CIDToGIDMap Identity, ToUnicode.
  "type0-ttf-identity": { kind: "type0", width: 500, ascent: 800, descent: -200, fontFile: "ttf", cidToGid: "Identity", drawsNothing: true },
  // The same with every code sent to glyph 0 by a CIDToGIDMap stream, so no code is past the font's
  // one glyph.
  "type0-ttf-gidmap0": { kind: "type0", width: 500, ascent: 800, descent: -200, fontFile: "ttf", cidToGid: "stream0", drawsNothing: true },
  // That font, and each word but its line's last ends with a space code pulled back to no width
  // (`[<word> <0020> 500] TJ`), so the space is written, not left to MuPDF to guess from the gap.
  "type0-ttf-gidmap0-space-tj": { kind: "type0", width: 500, ascent: 800, descent: -200, fontFile: "ttf", cidToGid: "stream0", drawsNothing: true, spaceTj: true },
  // The same as the first, with a full-em width.
  "type0-ttf-identity-w1000": { kind: "type0", width: 1000, ascent: 800, descent: -200, fontFile: "ttf", cidToGid: "Identity", drawsNothing: true },
  // The same as the first, with an OS/2 table in the font.
  "type0-ttf-os2": { kind: "type0", width: 500, ascent: 800, descent: -200, fontFile: "ttf-os2", cidToGid: "Identity", drawsNothing: true },
  // No font file at all: MuPDF picks a substitute, which does draw.
  "type0-no-fontfile": { kind: "type0", width: 500, ascent: 800, descent: -200, fontFile: null, cidToGid: "Identity", drawsNothing: false },
};

// ---------------------------------------------------------------------------------------------
// The words

const rad = (deg) => (deg * Math.PI) / 180;

// A word box in PDF user space (y up): its bottom-left corner, its angle, width and height.
function wordQuad({ x, y, angle, width, height }) {
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle));
  const bl = [x, y], br = [x + width * c, y + width * s];
  const tl = [x - height * s, y + height * c], tr = [br[0] - height * s, br[1] + height * c];
  return { bl, br, tl, tr };
}

// The content of one word: its own text object, render mode 3 (or `mode`), at the word's box.
function wordContent(word, v, mode) {
  const n = [...word.text].length;
  const c = Math.cos(rad(word.angle)), s = Math.sin(rad(word.angle));
  const tz = (100 * word.width) / (n * word.height * (v.width / 1000));
  const lift = (-v.descent / 1000) * word.height;
  const ox = word.x - lift * s, oy = word.y + lift * c;
  const codes = [...word.text].map((ch) => hex4(codeOf(ch))).join("");
  const show = v.spaceTj && word.trailingSpace ? `[<${codes}> <0020> ${v.width}] TJ` : `<${codes}> Tj`;
  return `BT /F ${word.height} Tf ${mode} Tr ${tz.toFixed(4)} Tz ${c.toFixed(6)} ${s.toFixed(6)} ${(-s).toFixed(6)} ${c.toFixed(6)} ${ox.toFixed(4)} ${oy.toFixed(4)} Tm ${show} ET`;
}

// A space code fitted into the gap before the next word, as its own text object.
function spaceContent(gapWord, v, mode) {
  return wordContent({ ...gapWord, text: " " }, v, mode);
}

// The words of a line, with a space object in each gap when `explicit`.
function withSpaces(words, explicit) {
  if (!explicit) return words;
  return words.flatMap((w, i) => {
    const next = words[i + 1];
    if (!next) return [w];
    const c = Math.cos(rad(w.angle)), s = Math.sin(rad(w.angle));
    const end = [w.x + w.width * c, w.y + w.width * s];
    const gap = Math.hypot(next.x - end[0], next.y - end[1]);
    return gap > 0 ? [w, { ...w, space: true, x: end[0], y: end[1], width: gap }] : [w];
  });
}

// WinAnsiEncoding's byte for a character, or null when it has none.
const WIN_EXTRA = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
function winAnsi(ch) {
  if (ch in WIN_EXTRA) return WIN_EXTRA[ch];
  const cp = ch.codePointAt(0);
  if ((cp >= 0x20 && cp < 0x7f) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return null;
}

// Each letter's expected box in MuPDF's page space (y down): the word's box cut into equal parts.
function expectedLetters(word) {
  const n = [...word.text].length;
  return [...word.text].map((ch, i) => {
    const part = { ...word, x: 0, y: 0 };
    const c = Math.cos(rad(word.angle)), s = Math.sin(rad(word.angle));
    const step = word.width / n;
    const q = wordQuad({ ...part, x: word.x + i * step * c, y: word.y + i * step * s, width: step });
    const flip = ([x, y]) => [x, PAGE_H - y];
    return { c: ch, ul: flip(q.tl), ur: flip(q.tr), ll: flip(q.bl), lr: flip(q.br) };
  });
}

// ---------------------------------------------------------------------------------------------
// Pages

// A grey picture of 1,275 by 1,650 pixels (150 dpi) with dark bars where lines of "text" would be.
function picture() {
  const w = 1275, h = 1650;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, w, h], false);
  pix.clear(255);
  const px = pix.getPixels();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((y % 60) < 18 && x > 150 && x < 1100 && (x % 97) < 80) px[y * w + x] = 40;
  return new mupdf.Image(pix);
}

// The line tests: three or four words a line, with gaps, at 0, 2 and 5 degrees, made-up text with
// characters outside Latin-1. Each line also comes with a gap of `gap` points between its words.
const LINE_WORDS = ["Zażółć", "Ștefan", "€1.250,00", "Łódź"];
function lineWords(angle, y0, gap, height = 12) {
  const words = [];
  let along = 0;
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle));
  for (const [i, text] of LINE_WORDS.entries()) {
    const n = [...text].length;
    // Widths an engine might give: not the font's own, a little different word by word.
    const width = n * height * (0.52 + 0.06 * i);
    words.push({ text, angle, height, width, x: 72 + along * c, y: y0 + along * s, trailingSpace: i < LINE_WORDS.length - 1 });
    along += width + gap;
  }
  return words;
}

// The coverage lines: every character of the dictionary, ten to a word, five words to a line.
function coverageWords(chars) {
  const words = [];
  const per = 10, perLine = 5, height = 10;
  for (let i = 0, k = 0; i < chars.length; i += per, k++) {
    const text = chars.slice(i, i + per).join("");
    const line = Math.floor(k / perLine), col = k % perLine;
    words.push({ text, angle: 0, height, width: 80, x: 40 + col * 108, y: PAGE_H - 40 - line * 16, line });
  }
  return words;
}

function buildPdf(v, words, mode = 3) {
  ASTRAL.clear();
  const doc = new mupdf.PDFDocument();
  const image = doc.addImage(picture());
  const layer = words.map((w) => (w.space ? spaceContent(w, v, mode) : wordContent(w, v, mode))).join("\n");
  const fonts = {};
  fonts.F = type0Font(doc, v);
  const resources = doc.addObject({ XObject: { Im: image }, Font: fonts });
  const pageObj = doc.addPage([0, 0, PAGE_W, PAGE_H], 0, resources, `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /Im Do Q`);
  // The layer in a content stream of its own, after the page's other content (T21).
  const first = pageObj.get("Contents");
  pageObj.put("Contents", [first, doc.addStream(layer, {})]);
  doc.insertPage(-1, pageObj);
  // Saved and opened again, as the working copy would be.
  const bytes = doc.saveToBuffer("compress,garbage").asUint8Array().slice();
  doc.destroy();
  return bytes;
}

// The page's letters as the app reads them: lines of { c, quad } in MuPDF's order.
function readLines(bytes) {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  const page = doc.loadPage(0);
  const st = page.toStructuredText(READING_OPTIONS);
  const lines = [];
  let line = null;
  st.walk({
    beginLine(_b, _w, dir) { line = { dir, chars: [] }; },
    onChar(c, origin, font, size, quad) { line.chars.push({ c, quad, origin, size, font: font.getName() }); },
    endLine() { lines.push(line); },
  });
  st.destroy();
  page.destroy();
  doc.destroy();
  return lines;
}

function render(bytes) {
  const doc = mupdf.Document.openDocument(bytes, "application/pdf");
  const page = doc.loadPage(0);
  const pix = page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceGray, false, true);
  const px = pix.getPixels().slice();
  pix.destroy?.(); page.destroy(); doc.destroy();
  return px;
}

const corners = (q) => ({ ul: [q[0], q[1]], ur: [q[2], q[3]], ll: [q[4], q[5]], lr: [q[6], q[7]] });
const upright = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) });

// Compare one line of expected words with the letters read on one line.
function judgeLine(words, read) {
  const expected = words.flatMap((w, i) => [...expectedLetters(w), ...(i < words.length - 1 ? [{ c: " " }] : [])]);
  const got = read?.chars ?? [];
  const text = got.map((g) => g.c).join("");
  const want = words.map((w) => w.text).join(" ");
  let worstCorner = 0, worstBox = 0;
  const wrong = [];
  for (let i = 0; i < Math.max(expected.length, got.length); i++) {
    const e = expected[i], g = got[i];
    if (!e || !g || e.c !== g.c) { wrong.push({ at: i, want: e?.c, got: g?.c }); continue; }
    if (e.c === " ") continue;
    const gc = corners(g.quad);
    for (const k of ["ul", "ur", "ll", "lr"]) worstCorner = Math.max(worstCorner, Math.hypot(gc[k][0] - e[k][0], gc[k][1] - e[k][1]));
    const eb = upright([e.ul, e.ur, e.ll, e.lr]), gb = upright(Object.values(gc));
    worstBox = Math.max(worstBox, ...["x0", "y0", "x1", "y1"].map((k) => Math.abs(eb[k] - gb[k])));
  }
  return { want, text, sameText: text === want, wrong: wrong.slice(0, 8), worstCorner, worstBox };
}

// ---------------------------------------------------------------------------------------------

const dict = existsSync(DICT) ? JSON.parse(readFileSync(DICT, "utf8")).filter((c) => c !== "<blank>" && c !== " ") : [];
const results = {};
for (const [name, v] of Object.entries(VARIANTS)) {
  if (ONLY && ONLY !== name) continue;
  const r = (results[name] = { lines: {}, gaps: {} });
  try {
    // 1. Lines at 0, 2 and 5 degrees with a gap of 4 pt (a third of the 12 pt height).
    const lineSets = [0, 2, 5].map((angle, i) => lineWords(angle, 600 - i * 120, 4));
    const bytes = buildPdf(v, lineSets.flat());
    writeFileSync(join(OUT, `${name}-lines.pdf`), bytes);
    const read = readLines(bytes);
    r.readLineCount = read.length;
    r.font = read[0]?.chars[0]?.font;
    for (const [i, angle] of [0, 2, 5].entries()) {
      r.lines[angle] = judgeLine(lineSets[i], read[i]);
    }
    // 2. Pixels: the page with the layer against the picture alone; and with the layer in mode 0.
    const bare = render(buildPdf(v, []));
    const withLayer = render(bytes);
    const mode0 = render(buildPdf(v, lineSets.flat(), 0));
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
    r.pixelsChangedMode3 = diff(bare, withLayer);
    r.pixelsChangedMode0 = diff(bare, mode0);
    // 3. The narrowest gap that still reads as one space, at three heights, with the words alone
    //    (T21: the gap makes the space) and with a space code written into the gap, fitted to it.
    const cases = [[8, 0], [12, 0], [24, 0], [12, 5]];
    for (const [height, angle] of cases) for (const explicit of v.spaceTj ? [false] : [false, true]) {
      const key = `${height}pt ${angle}°${explicit ? " + space code" : ""}`;
      r.gaps[key] = {};
      for (const gap of [0, 0.05, 0.1, 0.15, 0.175, 0.2, 0.25, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9, 1, 2].map((em) => em * height)) {
        const words = withSpaces(lineWords(angle, 600, gap, height), explicit);
        const back = readLines(buildPdf(v, words));
        const got = back.map((l) => l.chars.map((g) => g.c).join("")).join("⏎");
        r.gaps[key][(gap / height).toFixed(2)] = got === LINE_WORDS.join(" ") || got;
      }
    }
    // 4. Coverage: every dictionary character.
    if (dict.length) {
      const words = coverageWords(dict);
      const cov = buildPdf(v, words);
      writeFileSync(join(OUT, `${name}-coverage.pdf`), cov);
      // Each written letter against the letter read nearest its centre: MuPDF may cut the page's
      // lines into blocks in another order, so letters are matched by place, not by sequence.
      const read = readLines(cov).flatMap((l) => l.chars).filter((g) => g.c !== " ");
      const centre = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
      const readAt = read.map((g) => ({ g, at: centre(Object.values(corners(g.quad))) }));
      const written = words.flatMap(expectedLetters);
      const misread = [];
      let worstCorner = 0, worstBox = 0;
      for (const e of written) {
        const at = centre([e.ul, e.ur, e.ll, e.lr]);
        let best = null, bestD = Infinity;
        for (const r2 of readAt) { const d = Math.hypot(r2.at[0] - at[0], r2.at[1] - at[1]); if (d < bestD) { bestD = d; best = r2.g; } }
        if (!best || best.c !== e.c) { misread.push({ want: e.c, wantCode: e.c.codePointAt(0).toString(16), got: best?.c, gotCode: best?.c.codePointAt(0).toString(16) }); continue; }
        const gc = corners(best.quad);
        for (const k of ["ul", "ur", "ll", "lr"]) worstCorner = Math.max(worstCorner, Math.hypot(gc[k][0] - e[k][0], gc[k][1] - e[k][1]));
        const eb = upright([e.ul, e.ur, e.ll, e.lr]), gb = upright(Object.values(gc));
        worstBox = Math.max(worstBox, ...["x0", "y0", "x1", "y1"].map((k) => Math.abs(eb[k] - gb[k])));
      }
      r.coverage = { chars: dict.length, written: written.length, read: read.length, misread: misread.length, misreadChars: misread, worstCorner, worstBox };
    }
  } catch (e) {
    r.error = String(e?.stack ?? e).slice(0, 600);
  }
}

// The design's fallback, Helvetica with WinAnsiEncoding, as a count: the dictionary's characters it has no code for.
results.winAnsiCannotWrite = dict.filter((ch) => winAnsi(ch) === null).length;
writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
console.log(`WinAnsi (Helvetica) has no code for ${results.winAnsiCannotWrite} of the ${dict.length} dictionary characters`);
for (const [name, r] of Object.entries(results)) {
  if (typeof r !== "object") continue;
  if (r.error) { console.log(`${name}: ERROR ${r.error.split("\n")[0]}`); continue; }
  const lines = Object.entries(r.lines).map(([a, j]) => `${a}°: ${j.sameText ? "text ok" : `text "${j.text}"`}, corner ≤ ${j.worstCorner.toFixed(3)}, box ≤ ${j.worstBox.toFixed(3)}`).join("; ");
  const gaps = Object.entries(r.gaps).map(([k, g]) => `${k}: ${Object.entries(g).map(([em, ok]) => `${em}${ok === true ? "✓" : "✗"}`).join(" ")}`).join("\n    ");
  const cov = r.coverage ? `coverage ${r.coverage.chars} chars: ${r.coverage.written} written, ${r.coverage.read} read, ${r.coverage.misread} misread [${r.coverage.misreadChars.map((m) => `${m.want}→${m.got}`).join(" ")}], corner ≤ ${r.coverage.worstCorner.toFixed(3)}, box ≤ ${r.coverage.worstBox.toFixed(3)}` : "";
  console.log(`${name} [font ${r.font}, ${r.readLineCount} lines read]\n  ${lines}\n  pixels changed: mode 3 ${r.pixelsChangedMode3}, mode 0 ${r.pixelsChangedMode0}\n  ${cov}\n  one space read, by gap in em:\n    ${gaps}`);
}
