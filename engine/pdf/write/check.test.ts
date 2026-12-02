// The fifth layer of D20 in docs/designs/pseudonyms-and-restore.md: the app's own check refuses a
// pseudonymised page whose stand-in is missing or does not show (rule 4). Each page is built in
// memory and written by the real writer.
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Edit } from "../../model/document";
import { isPageIndex } from "../../model/geometry";
import { rangeText } from "../../model/pageText";
import { isStandIn } from "../../model/standIns";
import { readText, withPage } from "../text";
import { writeAndCheck, WriteRefused } from "./index";

const LINE = "BT /F1 12 Tf 72 700 Td (Received from Benedict Ashcombe today.) Tj ET";

/** A one-page PDF in Helvetica drawing `content`. */
function build(content: string): Uint8Array {
  const document = new mupdf.PDFDocument();
  const font = document.addObject({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
  // An axial shading from grey to white across the value, for a name painted as one.
  const shading = document.addObject({ ShadingType: 2, ColorSpace: "DeviceGray", Coords: [150, 0, 260, 0], Function: document.addObject({ FunctionType: 2, Domain: [0, 1], C0: [0.5], C1: [1], N: 1 }) });
  // A tiling pattern whose cell is a small square, for a name painted as one.
  const pattern = document.addStream("0 0 4 4 re f", { Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 8, 8], XStep: 8, YStep: 8, Resources: {} });
  document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, document.addObject({ Font: { F1: font }, Shading: { Sh0: shading }, Pattern: { P0: pattern } }), content));
  // A new document's catalog holds an Info of MuPDF's own, which no cleaned file may keep.
  document.getTrailer().get("Root").delete("Info");
  return document.saveToBuffer("").asUint8Array().slice();
}

/** Writes `content` with "Benedict Ashcombe" marked as one stretch whose stand-in is PERSON_1, and checks it. */
function pseudonymise(content: string) {
  const bytes = build(content);
  const original = mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();
  const [page, standIn] = [0, "PERSON_1"];
  if (original === null || !isPageIndex(page) || !isStandIn(standIn)) throw new Error("Not a PDF");
  const { text } = withPage(original, page, readText);
  const start = text.chars.map(({ c }) => c).join("").indexOf("Benedict Ashcombe");
  const end = start + "Benedict Ashcombe".length;
  const edit: Edit = { kind: "standIn", standIn, parts: [{ page, start, end, text: rangeText(text, start, end) }] };
  return () => writeAndCheck(original, bytes, [edit], { colour: "#000000", label: true });
}

/** The refusal `write` throws. */
function refusal(write: () => unknown): WriteRefused {
  try {
    write();
  } catch (error) {
    if (error instanceof WriteRefused) return error;
    throw error;
  }
  throw new Error("The file was not refused");
}

describe("the check's rule 4", () => {
  test("passes a stand-in that is written and shows, and reports where it is drawn", () => {
    const { written, output } = pseudonymise(LINE)();
    output.destroy();
    expect(written).toMatchObject([{ page: 0, standIn: "PERSON_1" }]);
  });

  test("refuses a stand-in under a filled shape drawn after it, with the page and the value's line box", () => {
    const refused = refusal(pseudonymise(`${LINE} 0.5 g 150 690 120 25 re f`));
    expect(refused.code).toBe("stand-in-missing");
    expect(refused.data).toMatchObject({ page: 0, boxes: [{ y0: expect.any(Number) }] });
  });

  test("refuses a stand-in hidden by a shape over it, also when an underline runs through its box", () => {
    expect(refusal(pseudonymise(`${LINE} 0 g 72 698 m 400 698 l S 1 g 150 690 120 25 re f`)).code).toBe("stand-in-missing");
  });

  test("refuses a stand-in drawn in the colour of what is behind it", () => {
    expect(refusal(pseudonymise(`1 g ${LINE}`)).code).toBe("stand-in-missing");
  });

  test("refuses a value in text the patch writes no stand-in for, a stencil", () => {
    expect(refusal(pseudonymise(`BT /F1 12 Tf 7 Tr 72 700 Td (Received from Benedict Ashcombe today.) Tj ET`)).code).toBe("stand-in-missing");
  });

  test("rule 7 refuses a value on a shape painted through a clipping path, as a name filled with a gradient is", () => {
    const refused = refusal(pseudonymise(`q 150 688 m 260 688 l 205 712 l h W n 0.8 g 0 0 612 792 re f Q 0 g ${LINE}`));
    expect(refused.code).toBe("drawing-under-value");
  });

  test("refuses a stand-in whose last letters a shape drawn after it covers, and one drawn almost in the colour behind it", () => {
    expect(refusal(pseudonymise(`${LINE} 1 g 190 690 20 20 re f`)).code).toBe("stand-in-missing");
    expect(refusal(pseudonymise(`0.97 g ${LINE}`)).code).toBe("stand-in-missing");
  });

  test("refuses a stand-in most of whose height a shape drawn after it covers", () => {
    expect(refusal(pseudonymise(`${LINE} 1 g 140 698 140 9 re f`)).code).toBe("stand-in-missing");
  });

  test("rule 7 refuses a value on a shading painted under it", () => {
    expect(refusal(pseudonymise(`q 150 688 110 24 re W n /Sh0 sh Q 0 g ${LINE}`)).code).toBe("drawing-under-value");
  });

  test("rule 7 refuses a value on an area filled with a tiling pattern", () => {
    expect(refusal(pseudonymise(`q /Pattern cs /P0 scn 150 688 110 24 re f Q 0 g ${LINE}`)).code).toBe("drawing-under-value");
  });
});
