// The page text of a PDF, as the app builds it, written as JSON.
//
//   node tools/ner-spike/pagetext/extract.mjs --out <folder> <file.pdf>...
//
// For each PDF it writes <folder>/<name>.text.json:
//   { pdf, sha256, mupdf, pages: [{ width, height, text, boxes, chars? }] }
// `text` is the page text of dataset/README.md ("Offsets"): the characters of each line,
// "\n" after each line and one more "\n" after each block, blocks and lines in the app's
// reading order. `boxes[i]` is the box of character i as [x0, y0, x1, y1] in points (the
// engine's box convention), or null at a line or block end. `chars` is given only when a
// character is not one UTF-16 unit; offsets then count `chars`, not `text`.
//
// It uses the repo's own MuPDF build (node_modules/mupdf, the one the app ships), the app's
// reading options (engine/pdf/readingOptions.ts) and the app's `readingOrder`
// (engine/model/pageText.ts). The walk below copies `readText` in engine/pdf/text.ts, which
// cannot be imported here because it belongs to the PDF worker. The app reads a document's
// working copy, made by preparing the file; this reads the file itself. The spike report says
// how the two were compared.
//
// PDFs are untrusted data: this script takes paths as arguments and is never run from the
// folder that holds them.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as mupdf from "mupdf";
import { bounds, readingOrder } from "../../../engine/model/pageText.ts";
import { READING_OPTIONS } from "../../../engine/pdf/readingOptions.ts";

const round = (n) => Math.round(n * 100) / 100;

function boxOf(quad) {
  const xs = [quad[0], quad[2], quad[4], quad[6]];
  const ys = [quad[1], quad[3], quad[5], quad[7]];
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const run = (items) => ({ box: bounds(items.map((item) => item.box)), items });

function readPage(page) {
  const structured = page.toStructuredText(READING_OPTIONS);
  const blocks = [];
  let lines = [];
  let glyphs = [];
  try {
    structured.walk({
      beginTextBlock() {
        lines = [];
      },
      beginLine() {
        glyphs = [];
      },
      onChar(c, _origin, _font, _size, quad) {
        glyphs.push({ c: c === "\n" ? " " : c, box: boxOf(quad) });
      },
      endLine() {
        if (glyphs.length > 0) lines.push(run(glyphs));
      },
      endTextBlock() {
        if (lines.length > 0) blocks.push(run(lines));
      },
    });
  } finally {
    structured.destroy();
  }
  const END = { c: "\n", box: undefined };
  const ordered = readingOrder(blocks).flatMap((block) => [
    ...readingOrder(block.items).flatMap((line) => [...line.items, END]),
    END,
  ]);
  const [x0, y0, x1, y1] = page.getBounds();
  const out = {
    width: round(x1 - x0),
    height: round(y1 - y0),
    text: ordered.map((char) => char.c).join(""),
    boxes: ordered.map((char) =>
      char.box === undefined ? null : [round(char.box.x0), round(char.box.y0), round(char.box.x1), round(char.box.y1)],
    ),
  };
  if (ordered.some((char) => char.c.length !== 1)) out.chars = ordered.map((char) => char.c);
  return out;
}

function readPdf(path) {
  const bytes = readFileSync(path);
  const document = mupdf.Document.openDocument(bytes, "application/pdf");
  try {
    const pages = [];
    for (let index = 0; index < document.countPages(); index++) {
      const page = document.loadPage(index);
      try {
        pages.push(readPage(page));
      } finally {
        page.destroy();
      }
    }
    return { pdf: basename(path), sha256: createHash("sha256").update(bytes).digest("hex"), reading_options: READING_OPTIONS, pages };
  } finally {
    document.destroy();
  }
}

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
if (outAt === -1 || args.length < 3) {
  console.error("usage: extract.mjs --out <folder> <file.pdf>...");
  process.exit(2);
}
const outDir = args[outAt + 1];
mkdirSync(outDir, { recursive: true });
for (const path of args.filter((_, index) => index !== outAt && index !== outAt + 1)) {
  const result = readPdf(path);
  writeFileSync(join(outDir, basename(path).replace(/\.pdf$/i, "") + ".text.json"), JSON.stringify(result));
}
