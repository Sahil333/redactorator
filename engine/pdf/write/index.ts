import type * as mupdf from "mupdf";
import { noFindings, refusing, withFindings, type CheckCode, type CheckReport } from "../../model/check";
import type { Appearance, Edit, OcrRange, WrittenStandIn } from "../../model/document";
import type { PageIndex } from "../../model/geometry";
import { check } from "./check";
import { openPdf, WriteRefused } from "./common";
import { editsByPage, redact } from "./redact";

export { openPdf, WriteRefused } from "./common";

/**
 * Writes the cleaned file from the working copy's bytes and checks it, with the stand-ins it wrote
 * and what the check found. A finding whose code `rules` says refuses throws it as `WriteRefused`,
 * and no file is given out (docs/designs/warn-never-refuse.md). `ocr` gives, by page, the ranges of
 * our OCR layer's words in the working copy's text (T23): the layer is taken out of every such page
 * (T34), unless `hadLayer`, when the original had another program's layer and ours stays without
 * the marked words (T33).
 */
export function writeAndCheck(
  original: mupdf.PDFDocument,
  bytes: Uint8Array,
  edits: readonly Edit[],
  appearance: Appearance,
  ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>,
  hadLayer: boolean,
  rules: Readonly<Record<CheckCode, "warn" | "refuse">>,
): { bytes: Uint8Array<ArrayBuffer>; output: mupdf.PDFDocument; written: WrittenStandIn[]; warnings: CheckReport } {
  const byPage = editsByPage(original, edits, ocr, hadLayer);
  const { bytes: file, written } = redact(bytes, byPage, appearance);
  const output = openPdf(file);
  try {
    const findings = check(original, output, byPage, appearance, ocr, hadLayer);
    const refused = refusing(findings, rules);
    if (refused !== undefined) {
      const { code, ...place } = refused;
      throw new WriteRefused(code, place);
    }
    return { bytes: file, output, written, warnings: withFindings(noFindings, findings) };
  } catch (error) {
    output.destroy();
    throw error;
  }
}
