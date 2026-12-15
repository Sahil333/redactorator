import type * as mupdf from "mupdf";
import type { Appearance, Edit } from "../model/document";
import type { FileNumber } from "../pdf-protocol/messages";
import { fail, post } from "./messages";
import { documentModel } from "./read";
import { current } from "./state";
import { checkStructure } from "./structure";
import { openPdf, writeAndCheck, WriteRefused } from "./write";

/**
 * With no edits, and no OCR layer or one the cleaned file keeps, there is nothing to write: the working copy is the cleaned file, downloaded as it
 * is once its structure passes (review answer 6). A copy is posted, as the working bytes stay for
 * the next apply.
 */
function unchanged(working: mupdf.PDFDocument, workingBytes: Uint8Array): ReturnType<typeof writeAndCheck> {
  if (checkStructure(working) !== undefined) throw new WriteRefused("check-failed");
  const bytes = workingBytes.slice();
  return { bytes, output: openPdf(bytes), written: [] };
}

/** `hadLayer`: the original had another program's text layer, so our layer stays in the cleaned file (T33). */
export function apply(file: FileNumber, edits: readonly Edit[], appearance: Appearance, hadLayer: boolean): void {
  const document = current(file);
  if (document === undefined) {
    fail(file, "apply-failed", "The open document changed. Open the PDF again.");
    return;
  }
  document.output?.destroy();
  document.output = undefined;
  let output: mupdf.PDFDocument | undefined;
  try {
    // With our OCR layer on a page, the writer runs with no edits too, as the layer must go (T34),
    // unless the original had a foreign layer, when ours stays (T33).
    const written =
      edits.length === 0 && (document.ocr.size === 0 || hadLayer)
        ? unchanged(document.working, document.bytes)
        : writeAndCheck(document.working, document.bytes, edits, appearance, document.ocr, hadLayer);
    const bytes = written.bytes;
    output = written.output;
    const model = documentModel(output);
    if (model === undefined) throw new WriteRefused("check-failed");
    document.output = output;
    post({ type: "applied", file, bytes: bytes.buffer, output: model, written: written.written }, [bytes.buffer]);
  } catch (error) {
    // Fail closed: nothing reaches the UI to download unless every check passed.
    output?.destroy();
    if (error instanceof WriteRefused) fail(file, error.code, undefined, error.data);
    else fail(file, "apply-failed");
  }
}

/**
 * Opens a file `apply` made and checked earlier for the open document as its output again, so its
 * pages can be drawn. It writes and checks nothing: the engine sends only a file it kept while that
 * file still matches what it was made from.
 */
export function show(file: FileNumber, bytes: ArrayBuffer): void {
  const document = current(file);
  if (document === undefined) {
    fail(file, "apply-failed", "The open document changed. Open the PDF again.");
    return;
  }
  document.output?.destroy();
  document.output = undefined;
  try {
    document.output = openPdf(new Uint8Array(bytes));
    post({ type: "shown", file });
  } catch {
    fail(file, "apply-failed");
  }
}
