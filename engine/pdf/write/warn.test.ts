// The check on a written file warns and never refuses (docs/designs/warn-never-refuse.md): every rule
// runs on every page, each failure is a finding of its code and where it applies, and a rule whose
// switch is set to "refuse" refuses the file as before. Rules 4 and 7, our layer's rules and the
// rule on extra text removed are shown both ways in check.test.ts; here are the rules it does not
// reach, and the collecting. A page the writer cannot be made to move text on is judged by `check`
// on a written file made by hand.
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import { checkRules, type CheckFinding } from "../../model/check";
import type { Edit } from "../../model/document";
import { isPageIndex, pointBox, type Box, type PageIndex } from "../../model/geometry";
import { check } from "./check";
import type { PageEdits } from "./common";
import { writeAndCheck, WriteRefused } from "./index";

/** A PDF in Helvetica of one page for each of `pages`' contents, with no Info unless `info`. */
function build(pages: readonly string[], info = false): mupdf.PDFDocument {
  const document = new mupdf.PDFDocument();
  const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
  for (const content of pages) document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font } }), content));
  if (!info) document.getTrailer().get("Root").delete("Info");
  else document.getTrailer().put("Info", document.addObject({ Author: "Someone" }));
  const saved = mupdf.Document.openDocument(document.saveToBuffer("").asUint8Array().slice(), "application/pdf").asPDF();
  if (saved === null) throw new Error("Not a PDF");
  return saved;
}

const bytesOf = (document: mupdf.PDFDocument) => document.saveToBuffer("").asUint8Array().slice();

function box(x0: number, y0: number, x1: number, y1: number): Box {
  const made = pointBox(x0, y0, x1, y1);
  if (made === undefined) throw new Error("Not a box");
  return made;
}

function pageIndex(index: number): PageIndex {
  if (!isPageIndex(index)) throw new Error("Not a page");
  return index;
}

// A redaction in a corner, far from every letter and drawing, so a page is judged by the check.
const corner: PageEdits = { redactions: [{ box: box(500, 20, 560, 40), textArea: box(500, 30, 560, 40), printed: "" }], stretches: [], ocr: [], layer: [] };
const plain = { colour: "#000000", label: false } as const;
const LINE = "BT /F1 12 Tf 72 700 Td (Paid to Jane Roe today.) Tj ET";
const MOVED = "BT /F1 12 Tf 72 700 Td (Paid to Jane Roe) Tj ET BT /F1 12 Tf 240 700 Td (today.) Tj ET";
// Two zigzags, each a single path that is neither a rectangle nor a straight line, in MuPDF's page
// space from y 592 to 692 and 392 to 492; the boxes over their left halves.
const ZIGZAGS = "0 g 2 w 100 100 m 150 200 l 200 100 l 250 200 l S 100 300 m 150 400 l 200 300 l 250 400 l S";
const overLeftHalves = [box(90, 585, 170, 700), box(90, 385, 170, 500)];
// The areas a box must cover to remove them: their points with 20 pt for mitred joins (1 pt, half the
// line width, × twice the miter limit 10) and the 1 pt the check adds.
const zigzagReaches = [box(79, 571, 271, 713), box(79, 371, 271, 513)];

/** What `write` throws under `rules`. */
function thrown(write: () => unknown): WriteRefused {
  try {
    write();
  } catch (error) {
    if (error instanceof WriteRefused) return error;
    throw error;
  }
  throw new Error("The file was not refused");
}

describe("the check on a written file", () => {
  test("finds nothing in a clean file", () => {
    const file = build([LINE]);
    expect(check(file, build([LINE]), new Map([[pageIndex(0), corner]]), plain, new Map(), false)).toEqual([]);
  });

  test("finds text moved on its line, on each page where it moved, and the structure, after every rule on every page has run", () => {
    const findings = check(build([LINE, LINE]), build([MOVED, MOVED], true), new Map([[pageIndex(0), corner], [pageIndex(1), corner]]), plain, new Map(), false);
    expect(findings).toEqual<CheckFinding[]>([{ code: "check-failed" }, { code: "text-moved", page: pageIndex(0) }, { code: "text-moved", page: pageIndex(1) }]);
  });

  test("gives out a file with a box over part of a drawing, with one finding that outlines the area each such drawing needs a box over, and refuses it with that rule set to refuse", () => {
    const original = build([ZIGZAGS]);
    const page = pageIndex(0);
    const edits: Edit[] = overLeftHalves.map((each) => ({ kind: "box", page, box: each, label: "Signature" }));
    const write = (rules: typeof checkRules) => writeAndCheck(original, bytesOf(original), edits, plain, new Map(), false, rules);
    const { output, warnings } = write(checkRules);
    output.destroy();
    expect(warnings).toEqual({ findings: [{ code: "partly-covered-drawing", page, boxes: zigzagReaches }], more: 0 });
    const refused = thrown(() => write({ ...checkRules, "partly-covered-drawing": "refuse" }));
    expect(refused).toMatchObject({ code: "partly-covered-drawing", data: { page, boxes: zigzagReaches } });
  });

  test("outlines a drawing filled and stroked at once by the reach of its stroke alone, as the area its fill needs lies inside it", () => {
    const original = build(["0 g 2 w 100 100 m 150 200 l 200 100 l 250 200 l h B"]);
    const page = pageIndex(0);
    const edits: Edit[] = [{ kind: "box", page, box: box(90, 585, 170, 700), label: "Signature" }];
    const { output, warnings } = writeAndCheck(original, bytesOf(original), edits, plain, new Map(), false, checkRules);
    output.destroy();
    expect(warnings.findings).toEqual([{ code: "partly-covered-drawing", page, boxes: [zigzagReaches[0]] }]);
  });

  test("refuses only by the rules set to refuse: another rule's finding still gives the file out", () => {
    const original = build([ZIGZAGS]);
    const edits: Edit[] = [{ kind: "box", page: pageIndex(0), box: overLeftHalves[0] ?? box(0, 0, 1, 1), label: "Signature" }];
    const { output, warnings } = writeAndCheck(original, bytesOf(original), edits, plain, new Map(), false, { ...checkRules, "text-moved": "refuse", "stand-in-missing": "refuse" });
    output.destroy();
    expect(warnings.findings.map(({ code }) => code)).toEqual(["partly-covered-drawing"]);
  });
});
