import type * as mupdf from "mupdf";
import { missingGlyphs, movedGlyphs, shownGlyphs } from "./glyphs";
import { openLocked } from "./openLocked";
import { documentModel } from "./read";
import { open } from "./reopen";
import { pagesOf, withPage } from "./text";

/** Runs `use` on the PDF opened with its password, and lets it go. Throws when the password does not open it. */
function withLocked<T>(bytes: ArrayBuffer, password: string, use: (locked: mupdf.PDFDocument) => T): T {
  const { document, answer } = openLocked(bytes, password);
  try {
    if (answer !== "opens") throw new Error("The password does not open this PDF");
    return use(document);
  } finally {
    document.destroy();
  }
}

/** Whether `unlocked` has the pages of `locked`, of the same sizes, with each letter where it was. Pictures are not compared. */
function isSame(locked: mupdf.PDFDocument, unlocked: mupdf.PDFDocument): boolean {
  const before = documentModel(locked)?.pages;
  const after = documentModel(unlocked)?.pages;
  if (before === undefined || after?.length !== before.length) return false;
  if (!before.every(({ width, height }, index) => after[index]?.width === width && after[index].height === height)) return false;
  return pagesOf(locked).every((index) => {
    const was = withPage(locked, index, shownGlyphs);
    const now = withPage(unlocked, index, shownGlyphs);
    return missingGlyphs(was, now, []).length === 0 && movedGlyphs(was, now, []).length === 0;
  });
}

/**
 * A PDF saved without the password that opens it, checked against the file it was made from; or
 * `unlock-failed` for anything that goes wrong (docs/designs/password-protected-pdfs.md, section 8).
 * Preparation compares its result only with the bytes it is given, which are these.
 */
export function unlock(bytes: ArrayBuffer, password: string): Uint8Array<ArrayBuffer> | "unlock-failed" {
  let unlocked: mupdf.PDFDocument | undefined;
  try {
    const saved = withLocked(bytes, password, (locked) => locked.saveToBuffer("encrypt=none").asUint8Array().slice());
    const opened = open(saved);
    unlocked = opened;
    // The file is opened afresh to be compared, as saving it may have changed the one saved.
    return withLocked(bytes, password, (locked) => isSame(locked, opened)) ? saved : "unlock-failed";
  } catch {
    return "unlock-failed";
  } finally {
    unlocked?.destroy();
  }
}
