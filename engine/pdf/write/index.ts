import type * as mupdf from "mupdf";
import type { Appearance, Edit, WrittenStandIn } from "../../model/document";
import { check } from "./check";
import { openPdf } from "./common";
import { editsByPage, redact } from "./redact";

export { openPdf, WriteRefused } from "./common";

/** Writes the cleaned file from the working copy's bytes and checks it, with the stand-ins it wrote. */
export function writeAndCheck(
  original: mupdf.PDFDocument,
  bytes: Uint8Array,
  edits: readonly Edit[],
  appearance: Appearance,
): { bytes: Uint8Array<ArrayBuffer>; output: mupdf.PDFDocument; written: WrittenStandIn[] } {
  const byPage = editsByPage(original, edits);
  const { bytes: file, written } = redact(bytes, byPage, appearance);
  const output = openPdf(file);
  try {
    check(original, output, byPage, appearance);
  } catch (error) {
    output.destroy();
    throw error;
  }
  return { bytes: file, output, written };
}
