// The reading test's fixtures (docs/designs/pseudonyms-and-restore.md, slice S0a). From the plain
// page, deletes each value's characters with MuPDF's redaction applied to text only, then writes
// its stand-in in Helvetica in one of two placements and at four widths, as the writer would.
//
// Run: pnpm reading-fixtures, after tests/oracle/make_fixtures.py has written the plain page.
import * as mupdf from "mupdf";
import { readFileSync, writeFileSync } from "node:fs";
import page from "../../fixtures/reading-page.json" with { type: "json" };

const VALUE = /\[([^|\]]+)\|([^\]]+)\]/g;
const SQUEEZES = [1, 0.8, 0.5, 0.2];
const PLACEMENTS = ["end", "after-text"] as const;
// The writer's own save: one revision, unused objects dropped, streams compressed.
const SAVE = "garbage=4,compress,encrypt=none";
// Keeps the redaction off the characters on either side of a value.
const INSET = 1;

type Placement = (typeof PLACEMENTS)[number];

interface Place {
  value: string;
  standIn: string;
  line: number;
  x: number;
  baseline: number;
  size: number;
  box: mupdf.Rect;
}

interface Char {
  c: string;
  origin: mupdf.Point;
  size: number;
  quad: mupdf.Quad;
}

const helvetica = new mupdf.Font("Helvetica");
const ems = (text: string) => [...text].reduce((sum, c) => sum + helvetica.advanceGlyph(helvetica.encodeCharacter(c)), 0);
const hex = (text: string) => `<${[...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("")}>`;
const compact = (text: string) => text.replace(/\s/g, "");
const save = (document: mupdf.PDFDocument) => document.saveToBuffer(SAVE).asUint8Array().slice();

function charsOf(pdfPage: mupdf.PDFPage): Char[] {
  const chars: Char[] = [];
  const text = pdfPage.toStructuredText("inhibit-spaces");
  text.walk({ onChar: (c, origin, _font, size, quad) => chars.push({ c, origin, size, quad }) });
  text.destroy();
  return chars;
}

const textOf = (pdfPage: mupdf.PDFPage) => compact(charsOf(pdfPage).map(({ c }) => c).join(""));

function placesOf(plainPage: mupdf.PDFPage): Place[] {
  const chars = charsOf(plainPage);
  const text = chars.map(({ c }) => c).join("");
  return page.lines.flatMap(({ text: line }, index) =>
    [...line.matchAll(VALUE)].map(([, value = "", standIn = ""]) => {
      const at = text.indexOf(value);
      const first = chars[at];
      const last = chars[at + value.length - 1];
      if (first === undefined || last === undefined || text.lastIndexOf(value) !== at) throw new Error(`${value} is not on the plain page exactly once: make it unique in fixtures/reading-page.json, then run make_fixtures.py`);
      const box: mupdf.Rect = [first.quad[0], first.quad[1], last.quad[2], last.quad[5]];
      if (ems(standIn) * first.size > box[2] - box[0]) throw new Error(`${standIn} is wider than ${value}, so the writer would squeeze it: choose a longer value in fixtures/reading-page.json`);
      return { value, standIn, line: index, x: first.origin[0], baseline: first.origin[1], size: first.size, box };
    }),
  );
}

/** The plain page with every value's characters deleted, and nothing else changed. */
function deleteValues(plain: Uint8Array, places: readonly Place[]): Uint8Array {
  const document = new mupdf.PDFDocument(plain);
  const pdfPage = document.loadPage(0);
  const plainText = charsOf(pdfPage).map(({ c }) => c).join("");
  const expected = compact(places.reduce((text, { value }) => text.replace(value, ""), plainText));
  for (const { box: [x0, y0, x1, y1] } of places) pdfPage.createAnnotation("Redact").setRect([x0 + INSET, y0, x1 - INSET, y1]);
  pdfPage.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  pdfPage.getObject().delete("Annots");
  if (textOf(pdfPage) !== expected) throw new Error(`the redaction did not delete exactly the values, so INSET no longer fits this MuPDF build: ${textOf(pdfPage)}`);
  return save(document);
}

/** Stand-ins drawn in page space through the inverse of the page transform, as the writer draws labels. */
function drawn(pdfPage: mupdf.PDFPage, places: readonly Place[], squeeze: number): string {
  if (places.length === 0) return "";
  const inverse = mupdf.Matrix.invert(pdfPage.getTransform()).map((n) => n.toFixed(6)).join(" ");
  const texts = places.map(({ standIn, x, baseline, size }) => `BT 0 g /RedactLabel ${size.toFixed(3)} Tf ${squeeze} 0 0 -1 ${x.toFixed(3)} ${baseline.toFixed(3)} Tm ${hex(standIn)} Tj ET\n`);
  return `\nq ${inverse} cm\n${texts.join("")}Q\n`;
}

function addHelvetica(document: mupdf.PDFDocument, pdfPage: mupdf.PDFPage) {
  const font = document.newDictionary();
  font.put("Type", document.newName("Font"));
  font.put("Subtype", document.newName("Type1"));
  font.put("BaseFont", document.newName("Helvetica"));
  font.put("Encoding", document.newName("WinAnsiEncoding"));
  pdfPage.getObject().get("Resources").get("Font").put("RedactLabel", document.addObject(font));
}

/** After the existing content, which is wrapped in q and Q so that its graphics state cannot move the stand-ins. */
function atEnd(document: mupdf.PDFDocument, pdfPage: mupdf.PDFPage, places: readonly Place[], squeeze: number) {
  const contents = document.newArray();
  contents.push(document.addStream("q\n", {}));
  contents.push(pdfPage.getObject().get("Contents"));
  contents.push(document.addStream(`Q\n${drawn(pdfPage, places, squeeze)}`, {}));
  pdfPage.getObject().put("Contents", contents);
}

/** Directly after the text object that held each value: the plain page has one text object per line. */
function afterText(pdfPage: mupdf.PDFPage, places: readonly Place[], squeeze: number) {
  const contents = pdfPage.getObject().get("Contents");
  const noLongerOnePerLine = "MuPDF's redaction no longer leaves one text object per line, so this placement needs another way to find a value's text object";
  if (!contents.isStream()) throw new Error(noLongerOnePerLine);
  const stream = contents.readStream().asString();
  const ends = [...stream.matchAll(/\bET\b/g)].map(({ index }) => index + "ET".length);
  if (ends.length !== page.lines.length) throw new Error(noLongerOnePerLine);
  const pieces = ends.map((end, line) => stream.slice(ends[line - 1] ?? 0, end) + drawn(pdfPage, places.filter((place) => place.line === line), squeeze));
  contents.writeStream(pieces.join("") + stream.slice(ends.at(-1)));
}

function fixture(redacted: Uint8Array, places: readonly Place[], placement: Placement, squeeze: number): Uint8Array {
  const document = new mupdf.PDFDocument(redacted);
  const pdfPage = document.loadPage(0);
  const before = textOf(pdfPage);
  addHelvetica(document, pdfPage);
  if (placement === "end") atEnd(document, pdfPage, places, squeeze);
  else afterText(pdfPage, places, squeeze);
  const after = places.reduce((text, { standIn }) => text.replace(standIn, ""), textOf(pdfPage));
  if (after !== before) throw new Error(`the stand-ins did not read back in MuPDF, so this fixture would not hold what the writer leaves: ${textOf(pdfPage)}`);
  return save(document);
}

const plain = readFileSync("fixtures/reading-plain.pdf");
const places = placesOf(new mupdf.PDFDocument(plain).loadPage(0));
const redacted = deleteValues(plain, places);
for (const placement of PLACEMENTS) {
  for (const squeeze of SQUEEZES) {
    const name = `fixtures/reading-${placement}-${squeeze * 100}.pdf`;
    writeFileSync(name, fixture(redacted, places, placement, squeeze));
    console.log(`wrote ${name}`);
  }
}
