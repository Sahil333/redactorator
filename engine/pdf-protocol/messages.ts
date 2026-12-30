// The messages between the UI and the PDF worker.
import type { Brand } from "../model/brand";
import type { CheckPlace, CheckReport } from "../model/check";
import { readerTag, type Appearance, type DocumentModel, type Edit, type ImageFormat, type OcrRange, type PageText, type Pixels, type Reading, type ReaderTag, type RemovalKind, type Source, type WrittenStandIn } from "../model/document";
import { readerErrorCodes, restoreErrorCodes, writerErrorCodes } from "../model/errors";
import type { PageIndex } from "../model/geometry";
import type { Found } from "../model/match";
import type { RestoreRecord } from "../model/restore";

/** Numbers each file the UI opens, starting at 1. */
export type FileNumber = Brand<number, "FileNumber">;

/** Numbers each file the UI asks the engine to prepare, starting at 1. */
export type PreparationNumber = Brand<number, "PreparationNumber">;

/** Numbers each search the UI asks the engine to run over documents' text, starting at 1. */
export type MatchNumber = Brand<number, "MatchNumber">;

/** Numbers each request about a file's password, to try one or to unlock with it, starting at 1. */
export type AttemptNumber = Brand<number, "AttemptNumber">;

export const isAttemptNumber = (value: unknown): value is AttemptNumber =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/**
 * Whether a password opens a file, or, tried with none, whether it needs one; `unreadable` when it
 * does not open as a PDF.
 */
export const triedAnswers = ["opens", "wrong", "needs-password", "not-needed", "unreadable"] as const;
export type TriedAnswer = (typeof triedAnswers)[number];

export const isFileNumber = (value: unknown): value is FileNumber =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

export const isPreparationNumber = (value: unknown): value is PreparationNumber =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/**
 * How this build prepares and reads PDFs, its MuPDF build included. It changes on any change to
 * preparation, to reading, or to vendor/mupdf's patches or SHA256SUMS; and on any change to how a
 * text document is read or laid out (engine/text). The worker's `ready` says it
 * too, so a worker of another build is never used.
 */
export const READER_TAG: ReaderTag = readerTag("pdf-5");

export const isMatchNumber = (value: unknown): value is MatchNumber =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

// `file` numbers each file the UI opens; the worker echoes it in every reply so
// the UI can drop a reply about a file the user has since replaced.
// A preparation makes a document's working copy from the file the user picked, reads its text
// and images, and keeps nothing. `open` takes a working copy. A match searches documents' text for keys (engine/model/match.ts), each document
// given as each page's characters.
export type PdfRequest =
  | { readonly type: "prepare"; readonly preparation: PreparationNumber; readonly bytes: ArrayBuffer }
  // An image file's pixels, decoded by the browser, wrapped as a one-page PDF, one point a pixel, and
  // prepared as `prepare` prepares a file; its answer is the same (docs/designs/ocr-and-images.md, T38).
  | { readonly type: "wrap"; readonly preparation: PreparationNumber; readonly image: Pixels }
  // Whether the password opens the file, or, with none, whether it needs one; and the file saved
  // without its password (docs/designs/password-protected-pdfs.md, section 8). No other message
  // holds a password, and no answer or error does.
  | { readonly type: "tryPassword"; readonly attempt: AttemptNumber; readonly bytes: ArrayBuffer; readonly password?: string }
  | { readonly type: "unlock"; readonly attempt: AttemptNumber; readonly bytes: ArrayBuffer; readonly password: string }
  | {
      readonly type: "match";
      readonly match: MatchNumber;
      readonly keys: readonly string[];
      readonly documents: readonly (readonly (readonly string[])[])[];
    }
  // `ocr` holds, by page, where our OCR layer's words are in the working copy's text, from the stored
  // page text (docs/designs/ocr-and-images.md, T23): `text` gives them back with the page's text, and
  // `apply` takes the layer out of each such page (T34). Empty for a page with none.
  | { readonly type: "open"; readonly file: FileNumber; readonly bytes: ArrayBuffer; readonly ocr: readonly (readonly OcrRange[])[] }
  | {
      readonly type: "render";
      readonly file: FileNumber;
      readonly source: Source;
      readonly page: PageIndex;
      readonly scale: number;
    }
  | { readonly type: "text"; readonly file: FileNumber; readonly page: PageIndex }
  // `hadLayer`: the original had another program's text layer, which preparation deleted, so the
  // cleaned file keeps our layer without the marked words (docs/designs/ocr-and-images.md, T33).
  | {
      readonly type: "apply";
      readonly file: FileNumber;
      readonly edits: readonly Edit[];
      readonly appearance: Appearance;
      readonly hadLayer: boolean;
    }
  // A file `apply` made and checked earlier for the open document, kept by the engine: the worker
  // opens it as the document's output, so `render` can draw it, and writes and checks nothing.
  | { readonly type: "show"; readonly file: FileNumber; readonly bytes: ArrayBuffer }
  // An image file's cleaned file, the output `apply` made, drawn at one pixel a point and written in
  // its format (T39): `encoded` carries the pixels, and the file for PNG and JPEG. A WebP the app
  // writes, and `cutProfile` cuts the colour profile Chrome's encoder adds to it, answered by `cut`.
  | { readonly type: "encode"; readonly file: FileNumber; readonly format: ImageFormat }
  | { readonly type: "cutProfile"; readonly file: FileNumber; readonly bytes: ArrayBuffer }
  // Restore into an AI's PDF, which only the restore worker is asked (docs/designs/pseudonyms-and-restore.md,
  // Technical Plan, section 7). `file` numbers each PDF it restores; the worker keeps each restored PDF
  // open under it, so its pages can be drawn, until `restoreClose`.
  | { readonly type: "restore"; readonly file: FileNumber; readonly bytes: ArrayBuffer; readonly records: readonly RestoreRecord[] }
  | { readonly type: "restorePage"; readonly file: FileNumber; readonly page: PageIndex; readonly scale: number }
  | { readonly type: "restoreClose"; readonly file: FileNumber };

export const engineErrorCodes = [...readerErrorCodes, ...writerErrorCodes, ...restoreErrorCodes, "bad-message"] as const;

export interface PdfError {
  readonly code: (typeof engineErrorCodes)[number];
  /** A sentence the worker composed; a code with none has the app's own. */
  readonly message?: string;
  readonly data?: CheckPlace;
  /** With `encrypted` only: whether the protected file has earlier versions, which unlocking it merges into one. */
  readonly hadVersions?: boolean;
}

/** A key found in one of the documents a match searched, which it names by index. */
export interface DocumentFound extends Found {
  readonly document: number;
  readonly page: PageIndex;
}

export type PdfReply =
  | { readonly type: "ready"; readonly readerTag: ReaderTag }
  | {
      readonly type: "prepared";
      readonly preparation: PreparationNumber;
      /** The working copy. */
      readonly preparedBytes: ArrayBuffer;
      readonly reading: Reading;
      /** Sorted, with no repeats. */
      readonly removed: readonly RemovalKind[];
    }
  | { readonly type: "tried"; readonly attempt: AttemptNumber; readonly answer: TriedAnswer }
  | { readonly type: "unlocked"; readonly attempt: AttemptNumber; readonly bytes: ArrayBuffer }
  | { readonly type: "not-unlocked"; readonly attempt: AttemptNumber; readonly error: PdfError }
  | { readonly type: "matched"; readonly match: MatchNumber; readonly found: readonly DocumentFound[] }
  | { readonly type: "refused"; readonly preparation: PreparationNumber; readonly error: PdfError }
  | { readonly type: "opened"; readonly file: FileNumber; readonly document: DocumentModel }
  | {
      readonly type: "rendered";
      readonly file: FileNumber;
      readonly source: Source;
      readonly page: PageIndex;
      readonly image: Pixels;
    }
  | { readonly type: "text"; readonly file: FileNumber; readonly page: PageIndex; readonly text: PageText }
  // A written file, with what its check found (docs/designs/warn-never-refuse.md); a file the check
  // refuses, or none written, is an error with its code instead. `written`: each stand-in the file
  // holds, with its page and the box it is drawn in.
  | {
      readonly type: "applied";
      readonly file: FileNumber;
      readonly bytes: ArrayBuffer;
      readonly output: DocumentModel;
      readonly written: readonly WrittenStandIn[];
      readonly warnings: CheckReport;
    }
  | { readonly type: "shown"; readonly file: FileNumber }
  // `before`, for a JPEG only: the working copy drawn the same way, so the app's check knows what the cleaned page changed.
  | { readonly type: "encoded"; readonly file: FileNumber; readonly image: Pixels; readonly bytes?: ArrayBuffer; readonly before?: Pixels }
  | { readonly type: "cut"; readonly file: FileNumber; readonly bytes: ArrayBuffer }
  // A restored PDF that passed restore's check, its pages, and how many stand-ins it restored. Its pages
  // are drawn with `restorePage`, whose answer is `rendered` with the source "output".
  | { readonly type: "restored"; readonly file: FileNumber; readonly bytes: ArrayBuffer; readonly pages: DocumentModel; readonly count: number }
  // `file` is undefined only for a request the worker could not read.
  | { readonly type: "error"; readonly file: FileNumber | undefined; readonly error: PdfError };
