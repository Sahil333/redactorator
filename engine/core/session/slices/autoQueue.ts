import type { ErrorCode } from "../../../api/errors";
import type { AutoChoices, DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";

/** A press of Run Auto that waits for its turn: its document, and what it looks for, as chosen at the press. */
export interface QueuedRun {
  readonly document: DocumentId;
  readonly choices: AutoChoices;
}

/** A waiting run whose turn came and could not start, and why. */
export interface NotRun {
  readonly document: DocumentId;
  readonly code: ErrorCode;
}

/** The Auto queue (docs/designs/auto-queue.md): kept in the Session only, so none is left after a reload. */
export interface AutoQueuePart {
  /** The runs that wait, in the order they were asked for; one leaves as its run starts. */
  readonly waiting: readonly QueuedRun[];
  /** The runs that could not start, until Auto is asked for on their document again. */
  readonly notRun: readonly NotRun[];
}

export const firstAutoQueue: AutoQueuePart = { waiting: [], notRun: [] };

/** `list` without what is about `document`, or `list` itself when nothing is. */
function without<T extends { readonly document: DocumentId }>(list: readonly T[], document: DocumentId): readonly T[] {
  return list.some((each) => each.document === document) ? list.filter((each) => each.document !== document) : list;
}

export function autoQueue(part: AutoQueuePart, change: SessionChange): AutoQueuePart {
  switch (change.type) {
    case "runQueued":
      return { waiting: [...part.waiting, change.queued], notRun: without(part.notRun, change.queued.document) };
    case "runUnqueued":
    case "draftDiscarded": {
      const waiting = without(part.waiting, change.document);
      return waiting === part.waiting ? part : { ...part, waiting };
    }
    case "runNotStarted":
      return { waiting: without(part.waiting, change.document), notRun: [...without(part.notRun, change.document), { document: change.document, code: change.code }] };
    case "runStarted":
    case "documentRemoved": {
      const waiting = without(part.waiting, change.document);
      const notRun = without(part.notRun, change.document);
      return waiting === part.waiting && notRun === part.notRun ? part : { waiting, notRun };
    }
    default:
      return part;
  }
}
