import type * as mupdf from "mupdf";
import type { Appearance, Edit, OcrRange, WrittenStandIn } from "../../model/document";
import type { PageIndex } from "../../model/geometry";
import { check } from "./check";
import { openPdf } from "./common";
import { editsByPage, redact } from "./redact";

export { openPdf, WriteRefused } from "./common";

/**
 * Writes the cleaned file from the working copy's bytes and checks it, with the stand-ins it wrote.
 * `ocr` gives, by page, the ranges of our OCR layer's words in the working copy's text (T23): the
 * layer is taken out of every such page (T34), unless `hadLayer`, when the original had another
 * program's layer and ours stays without the marked words (T33).
 */
export function writeAndCheck(
  original: mupdf.PDFDocument,
  bytes: Uint8Array,
  edits: readonly Edit[],
  appearance: Appearance,
  ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>,
  hadLayer: boolean,
): { bytes: Uint8Array<ArrayBuffer>; output: mupdf.PDFDocument; written: WrittenStandIn[] } {
  const byPage = editsByPage(original, edits, ocr, hadLayer);
  const { bytes: file, written } = redact(bytes, byPage, appearance);
  const output = openPdf(file);
  try {
    check(original, output, byPage, appearance, ocr, hadLayer);
  } catch (error) {
    output.destroy();
    throw error;
  }
  return { bytes: file, output, written };
}
