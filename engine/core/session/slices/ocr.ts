import type { OcrStopCode } from "../../../model/errors";
import type { PageIndex } from "../../../model/geometry";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import type { PagesNotRead } from "../../stored/ocr";
import { without } from "./maps";

/** How far a document's reading has got: its pages with pictures that have a final outcome, of all its pages with pictures. */
export interface OcrProgress {
  readonly done: number;
  readonly of: number;
}

/** Pages OCR gave no words, of a joined document, and whether that is every one of its pages with pictures. One object for each time they are named. */
export interface Unread extends PagesNotRead {
  readonly document: DocumentId;
}

/** The reading queue (docs/designs/ocr-and-images.md, T12): kept in the Session only; the record keeps `ocr: "pending"`. */
export interface OcrPart {
  /** The documents still being read, in the order they are read. */
  readonly order: readonly DocumentId[];
  /** The document being read now. */
  readonly reading: DocumentId | undefined;
  /** How far each document's reading has got, once it began in this Session. */
  readonly progress: ReadonlyMap<DocumentId, OcrProgress>;
  /** Set while the queue is stopped, until the user asks it to read on. */
  readonly stopped: OcrStopCode | "interrupted" | undefined;
  /** The page interrupted twice that stopped the queue, while it is stopped for it. */
  readonly interrupted: { readonly document: DocumentId; readonly page: PageIndex } | undefined;
  /** Joined documents with pages not read, as each joined or was prepared again, and as a run of Auto on each ended. */
  readonly unread: ReadonlyMap<DocumentId, Unread>;
  /** Set while a run of Auto has its model stage: the OCR worker is ended until it ends (T17). */
  readonly paused: boolean;
}

export const firstOcr: OcrPart = { order: [], reading: undefined, progress: new Map(), stopped: undefined, interrupted: undefined, unread: new Map(), paused: false };

function joined(part: OcrPart, document: DocumentId, unread: Omit<Unread, "document">): OcrPart {
  const progress = new Map(part.progress);
  progress.delete(document);
  return {
    ...part,
    order: part.order.filter((id) => id !== document),
    reading: part.reading === document ? undefined : part.reading,
    progress,
    unread: unread.pages.length === 0 ? part.unread : new Map(part.unread).set(document, { document, ...unread }),
  };
}

/**
 * A run of Auto ended on `document`: its pages not read are named again, with Auto's result, so
 * "found nothing" is never shown bare for it (section 16). What this Session knows of them comes
 * first; the stored words name them after a reload.
 */
function runEnded(part: OcrPart, { document, unread }: Extract<SessionChange, { readonly type: "runEnded" }>): OcrPart {
  const known = part.unread.get(document) ?? (unread !== undefined && unread.pages.length > 0 ? { document, ...unread } : undefined);
  return known === undefined ? part : { ...part, unread: new Map(part.unread).set(document, { ...known }) };
}

/**
 * A removed document leaves the queue, with what this Session knew of its reading. A stop for a page
 * of it interrupted twice goes with it, as that page is gone (T40).
 */
function removed(part: OcrPart, document: DocumentId): OcrPart {
  const onIt = part.interrupted?.document === document;
  return {
    ...part,
    order: part.order.filter((id) => id !== document),
    reading: part.reading === document ? undefined : part.reading,
    progress: without(part.progress, document),
    unread: without(part.unread, document),
    ...(onIt && { stopped: undefined, interrupted: undefined }),
  };
}

export function ocr(part: OcrPart, change: SessionChange): OcrPart {
  switch (change.type) {
    case "ocrQueued": {
      const added = change.documents.filter((id) => !part.order.includes(id));
      return added.length === 0 ? part : { ...part, order: [...part.order, ...added] };
    }
    case "ocrStarted":
      return { ...part, reading: change.document, stopped: undefined, interrupted: undefined, progress: new Map(part.progress).set(change.document, { done: change.done, of: change.of }) };
    case "ocrPageDone": {
      const was = part.progress.get(change.document);
      return was === undefined ? part : { ...part, progress: new Map(part.progress).set(change.document, { ...was, done: was.done + 1 }) };
    }
    case "ocrNext":
      return part.order.includes(change.document) ? { ...part, order: [change.document, ...part.order.filter((id) => id !== change.document)] } : part;
    case "ocrStopped":
      return { ...part, stopped: change.code, interrupted: change.interrupted, reading: undefined };
    case "ocrPaused":
      return { ...part, paused: true };
    case "ocrResumed":
      return { ...part, paused: false };
    case "runEnded":
      return change.stage === "patterns" && change.next !== undefined ? part : runEnded(part, change);
    case "documentJoined":
      return joined(part, change.document, change.unread);
    case "documentRemoved":
      return removed(part, change.document);
    case "documentPrepared":
      return change.unread === undefined || change.unread.length === 0
        ? part
        : { ...part, unread: new Map(part.unread).set(change.document, { document: change.document, pages: change.unread, all: true }) };
    default:
      return part;
  }
}
