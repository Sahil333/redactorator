import type * as mupdf from "mupdf";
import type { TriedAnswer } from "../pdf-protocol/messages";
import { openLocked } from "./openLocked";

/** Whether `password` opens a PDF, or with none given whether it needs one, without reading its pages. */
export function tryPassword(bytes: ArrayBuffer, password: string | undefined): TriedAnswer {
  let document: mupdf.PDFDocument | undefined;
  try {
    const opened = openLocked(bytes, password);
    document = opened.document;
    return opened.answer;
  } catch {
    return "unreadable";
  } finally {
    // An open file is held in WebAssembly memory until destroyed.
    document?.destroy();
  }
}
