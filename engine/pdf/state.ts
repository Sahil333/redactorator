import type * as mupdf from "mupdf";
import type { OcrRange, Source } from "../model/document";
import { isPageIndex, type PageIndex } from "../model/geometry";
import type { FileNumber } from "../pdf-protocol/messages";
import { fail, post } from "./messages";
import { load } from "./read";

interface Opened {
  readonly file: FileNumber;
  /** The document's working copy, which preparation made. Each apply starts again from these bytes. */
  readonly bytes: Uint8Array;
  readonly working: mupdf.PDFDocument;
  /** Where our OCR layer's words are in each page's text, for the pages that have any (T23). */
  readonly ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>;
  output: mupdf.Document | undefined;
}

let opened: Opened | undefined;

function closeAll(): void {
  opened?.working.destroy();
  opened?.output?.destroy();
  opened = undefined;
}

export function open(file: FileNumber, bytes: ArrayBuffer, ocr: readonly (readonly OcrRange[])[]): void {
  closeAll();
  const copy = new Uint8Array(bytes.slice(0));
  const loaded = load(bytes);
  if ("code" in loaded) {
    fail(file, loaded.code, loaded.message);
    return;
  }
  const pages = ocr.flatMap((ranges, page): [PageIndex, readonly OcrRange[]][] => (isPageIndex(page) && ranges.length > 0 ? [[page, ranges]] : []));
  opened = { file, bytes: copy, working: loaded.document, ocr: new Map(pages), output: undefined };
  post({ type: "opened", file, document: loaded.model });
}

export function current(file: FileNumber): Opened | undefined {
  return opened?.file === file ? opened : undefined;
}

// The restore worker's restored PDFs, by number, open until the app closes each one's tab. The
// project's worker never holds any.
const restored = new Map<FileNumber, mupdf.Document>();

/** Keeps a restored PDF open under `file`, so its pages can be drawn. */
export function keepRestored(file: FileNumber, document: mupdf.Document): void {
  restored.get(file)?.destroy();
  restored.set(file, document);
}

export const restoredDocument = (file: FileNumber): mupdf.Document | undefined => restored.get(file);

export function closeRestored(file: FileNumber): void {
  restored.get(file)?.destroy();
  restored.delete(file);
}

/** The document a render reads. `Source` "original" names the working copy, which stands in for the user's file. */
export function sourceDocument(file: FileNumber, source: Source): mupdf.Document | undefined {
  const document = current(file);
  return source === "original" ? document?.working : document?.output;
}
