import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import { without } from "./maps";

/**
 * The one order of the marks' and the findings reviews' steps (docs/designs/mark-during-review.md,
 * section 3). `counter` rises with every step made, undone or redone, on any document, and never
 * goes back: worked out from the steps there are, it would once an approval ends a document's
 * history, and steps made after that would fall below the limit. `limits`: for each document Auto
 * has run on, the counter as its last run started.
 */
export interface UndoOrderPart {
  readonly counter: number;
  readonly limits: ReadonlyMap<DocumentId, number>;
}

export const firstUndoOrder: UndoOrderPart = { counter: 0, limits: new Map() };

/** `stepped`: whether `change` made, undid or redid a step of either history. */
export function undoOrder(part: UndoOrderPart, change: SessionChange, stepped: boolean): UndoOrderPart {
  if (stepped) return { ...part, counter: part.counter + 1 };
  if (change.type === "runStarted") return { ...part, limits: new Map(part.limits).set(change.document, part.counter) };
  if (change.type !== "documentRemoved") return part;
  const limits = without(part.limits, change.document);
  return limits === part.limits ? part : { ...part, limits };
}
