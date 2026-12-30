// Preparation: the working copy of a document, made once from the user's file, that the app
// shows, reads, marks and writes from (docs/designs/pdf-leak-suite.md, part 1).
import type * as mupdf from "mupdf";
import type { Reading, RemovalKind } from "../../model/document";
import type { ReaderErrorCode } from "../../model/errors";
import { drawnPictures, placedImages } from "../images";
import { nameAt, objectAt, valuesOf } from "../objects";
import { load } from "../read";
import { stripToAllowlist } from "../allowlist";
import { pageText, withPage, withPdfPage } from "../text";
import { flattenAnnotations } from "./annotations";
import { checkPrepared } from "./check";
import { deleteForeignLayers } from "./foreign";
import { cleanContent, removeOutside } from "./page";
import { PageFailed, type PrepareRefusal, type PrepareStep } from "./refusal";
import { open } from "../reopen";

const STEP_8 = "garbage=4,compress,encrypt=none";

export interface Prepared {
  readonly preparedBytes: Uint8Array<ArrayBuffer>;
  readonly reading: Reading;
  /** Sorted, with no repeats. */
  readonly removed: readonly RemovalKind[];
}

/**
 * Why a file can't be prepared; `message` is the reader's own sentence, where it has one. A
 * `prepare-failed` says where (`refusal.ts`).
 */
export interface NotPrepared {
  readonly code: ReaderErrorCode;
  readonly message?: string;
  readonly refused?: PrepareRefusal;
  /** With `encrypted` only: whether the file has earlier versions (`read.ts`). */
  readonly hadVersions?: boolean;
}

const failed = (refused: PrepareRefusal): NotPrepared => ({ code: "prepare-failed", refused });

/**
 * A form drawn only by XFA, which MuPDF can't draw: an `/XFA` entry and no widget on any page. A
 * hybrid form, XFA beside the widgets MuPDF draws, is flattened like any other (owner, 25 Nov 2026).
 */
function isXfaOnly(document: mupdf.PDFDocument): boolean {
  if (document.getTrailer().get("Root", "AcroForm", "XFA").isNull()) return false;
  // Read from the page objects, as an XFA form's placeholder pages need not load.
  for (let index = 0; index < document.countPages(); index++) {
    if (valuesOf(objectAt(document.findPage(index), "Annots")).some((annotation) => nameAt(annotation.resolve(), "Subtype") === "Widget")) return false;
  }
  return true;
}

/** Steps 1 to 9 on the user's file. Any failure refuses the document, saying where; nothing is kept in part. */
export function prepareDocument(bytes: ArrayBuffer): Prepared | NotPrepared {
  const loaded = load(bytes.slice(0));
  if ("code" in loaded) return loaded;
  const { model } = loaded;
  let document = loaded.document;
  let original: mupdf.PDFDocument | undefined;
  const removed = new Set<RemovalKind>();
  let step: PrepareStep = "open";
  try {
    if (isXfaOnly(document)) return { code: "unsupported-form" };
    if (document.countVersions() > 1) removed.add("old-revisions");
    step = "annotations";
    document = flattenAnnotations(document, removed);
    step = "content";
    document = cleanContent(document, removed);
    step = "outside";
    removeOutside(document, removed);
    step = "foreign-layer";
    const foreign = deleteForeignLayers(document, removed);
    step = "allowlist";
    const stripped = stripToAllowlist(document);
    if (stripped === "refused") return failed({ step });
    for (const kind of stripped) removed.add(kind);
    step = "save";
    // The walk above still holds every object it resolved; patch 0005 keeps their streams through
    // this save's garbage collection, whose compress compresses the streams step 7 wrote again.
    const preparedBytes = document.saveToBuffer(STEP_8).asUint8Array().slice();
    document.destroy();
    document = open(preparedBytes);
    original = open(new Uint8Array(bytes));
    step = "check";
    const refused = checkPrepared(original, document, foreign);
    if (refused !== undefined) return failed(refused);
    step = "reading";
    const working = document;
    const [first, ...rest] = model.pages.map((page) => withPage(working, page.index, pageText));
    if (first === undefined) return failed({ step });
    const images = model.pages.flatMap((page) => withPage(working, page.index, (loadedPage) => placedImages(loadedPage, page.index)));
    const pictures = model.pages.map((page) => withPdfPage(working, page.index, (loadedPage) => drawnPictures(loadedPage, page.index)));
    return { preparedBytes, reading: { texts: [first, ...rest], images, pictures }, removed: [...removed].toSorted() };
  } catch (error) {
    return failed(error instanceof PageFailed ? { step, page: error.page } : { step });
  } finally {
    document.destroy();
    original?.destroy();
  }
}
