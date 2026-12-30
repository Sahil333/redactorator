import * as mupdf from "mupdf";
import type { TriedAnswer } from "../pdf-protocol/messages";

/** Whether a PDF needs a password to open, without reading its pages. */
export function tryPassword(bytes: ArrayBuffer): TriedAnswer {
  let document: mupdf.Document | undefined;
  try {
    document = mupdf.Document.openDocument(bytes, "application/pdf");
    if (!(document instanceof mupdf.PDFDocument)) return "unreadable";
    return document.needsPassword() ? "needs-password" : "not-needed";
  } catch {
    return "unreadable";
  } finally {
    // An open file is held in WebAssembly memory until destroyed.
    document?.destroy();
  }
}
