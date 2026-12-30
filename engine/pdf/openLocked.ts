import * as mupdf from "mupdf";
import type { TriedAnswer } from "../pdf-protocol/messages";
import { passwordForms } from "./passwordForms";

/** A PDF, open until its caller destroys it, and whether its text can be read: what `password` came to, or that it needs one or none. */
interface OpenedLocked {
  readonly document: mupdf.PDFDocument;
  readonly answer: Exclude<TriedAnswer, "unreadable">;
}

// MuPDF answers 0 for a wrong password, and otherwise which of the file's two passwords it was: either opens the file.
const opens = (document: mupdf.PDFDocument, password: string) => passwordForms(password).some((form) => document.authenticatePassword(form) !== 0);

/** Opens a PDF with `password`, when one is given and the file needs one. Throws on bytes that are no PDF. */
export function openLocked(bytes: ArrayBuffer, password: string | undefined): OpenedLocked {
  const document = mupdf.Document.openDocument(bytes, "application/pdf");
  try {
    if (!(document instanceof mupdf.PDFDocument)) throw new Error("Not a PDF");
    if (!document.needsPassword()) return { document, answer: "not-needed" };
    if (password === undefined) return { document, answer: "needs-password" };
    return { document, answer: opens(document, password) ? "opens" : "wrong" };
  } catch (error) {
    document.destroy();
    throw error;
  }
}
