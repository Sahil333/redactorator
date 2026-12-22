import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";

// Undo goes back this many changes per document.
const HISTORY_LIMIT = 100;

/**
 * Each snapshot's tag is at the same place in its list as the snapshot, and moves with it.
 * `joining`: the token of the newest step while a change with the same token may still join it.
 */
interface Steps<S, T> {
  readonly past: readonly S[];
  readonly future: readonly S[];
  readonly pastTags: readonly T[];
  readonly futureTags: readonly T[];
  readonly joining?: string;
}

export interface HistoryPart<P, S, T> {
  /** The wrapped slice's part. */
  readonly present: P;
  /** Each document's snapshots, to undo back to and redo forward to; a document with no entry has none. */
  readonly steps: ReadonlyMap<DocumentId, Steps<S, T>>;
}

type Slice<P> = (part: P, change: SessionChange) => P;

/** What an undoable change does to the history: the document it changes, its step's tag, and a token that joins it to the newest step made with the same token. */
interface Undoable<T> {
  readonly document: DocumentId;
  readonly tag: T;
  readonly join?: string;
}

/** How a history keeps a slice's steps. */
export interface Keeping<P, S, T> {
  /** The document `change` steps back or forward through this history, and which way. */
  stepping(change: SessionChange): { readonly document: DocumentId; readonly direction: "undo" | "redo" } | undefined;
  /** What `change` adds to the history, if it can be undone; `before` is the wrapped part before it, for the words of its step. */
  undoable(change: SessionChange, before: P): Undoable<T> | undefined;
  /** What a step keeps of `document` in `present`, to go back to. */
  snapshot(present: P, document: DocumentId): S;
  /** The record that brings `document` back to `snapshot`, which the wrapped slice applies with its own rules. */
  restored(document: DocumentId, snapshot: S): SessionChange;
  /** The document whose steps `change` amends, and how it changes each of its snapshots: no step is added, and redo stays. */
  amended?(change: SessionChange): { readonly document: DocumentId; amend(snapshot: S): S } | undefined;
  /** The documents whose history ends with `change`, once the wrapped slice's part is `present`. */
  ends(change: SessionChange, present: P): readonly DocumentId[];
}

const noSteps = { past: [], future: [], pastTags: [], futureTags: [] } satisfies Steps<never, never>;

export const withNoHistory = <P, S, T>(present: P): HistoryPart<P, S, T> => ({ present, steps: new Map() });

export const stepsOf = <S, T>(part: HistoryPart<unknown, S, T>, document: DocumentId): Steps<S, T> => part.steps.get(document) ?? noSteps;

/** Whether undo, or redo, on `document` has a snapshot to go back to. */
export function canStep(part: HistoryPart<unknown, unknown, unknown>, document: DocumentId, direction: "undo" | "redo"): boolean {
  const { past, future } = stepsOf(part, document);
  return (direction === "undo" ? past : future).length > 0;
}

/**
 * Wraps `inner` with per-document undo and redo, kept as `keeping` says. An undoable change
 * records a snapshot from before it and clears redo, unless it joins the newest step: then that
 * step's snapshot stays, and so it takes both back. Undo and redo end a run of joined changes.
 */
export function history<P, S, T>(inner: Slice<P>, keeping: Keeping<P, S, T>): Slice<HistoryPart<P, S, T>> {
  function step(part: HistoryPart<P, S, T>, document: DocumentId, direction: "undo" | "redo"): HistoryPart<P, S, T> {
    const { past, future, pastTags, futureTags } = stepsOf(part, document);
    const to = (direction === "undo" ? past : future).at(-1);
    const tag = (direction === "undo" ? pastTags : futureTags).at(-1);
    if (to === undefined || tag === undefined) return part;
    const now = keeping.snapshot(part.present, document);
    const steps =
      direction === "undo"
        ? { past: past.slice(0, -1), future: [...future, now], pastTags: pastTags.slice(0, -1), futureTags: [...futureTags, tag] }
        : { past: [...past, now], future: future.slice(0, -1), pastTags: [...pastTags, tag], futureTags: futureTags.slice(0, -1) };
    return { present: inner(part.present, keeping.restored(document, to)), steps: new Map(part.steps).set(document, steps) };
  }

  function recorded(part: HistoryPart<P, S, T>, present: P, { document, tag, join }: Undoable<T>): HistoryPart<P, S, T> {
    const before = stepsOf(part, document);
    const joins = join !== undefined && join === before.joining && before.future.length === 0 && before.pastTags.length > 0;
    const past = joins ? before.past : [...before.past, keeping.snapshot(part.present, document)].slice(-HISTORY_LIMIT);
    const pastTags = [...(joins ? before.pastTags.slice(0, -1) : before.pastTags), tag].slice(-HISTORY_LIMIT);
    const steps = { past, future: [], pastTags, futureTags: [], ...(join !== undefined && { joining: join }) };
    return { present, steps: new Map(part.steps).set(document, steps) };
  }

  return (part, change) => {
    const stepped = keeping.stepping(change);
    if (stepped !== undefined) return step(part, stepped.document, stepped.direction);
    const present = inner(part.present, change);
    const ended = keeping.ends(change, present).filter((document) => part.steps.has(document));
    if (ended.length > 0) {
      const steps = new Map(part.steps);
      for (const document of ended) steps.delete(document);
      return { present, steps };
    }
    const amended = keeping.amended?.(change);
    if (amended !== undefined) {
      const steps = stepsOf(part, amended.document);
      const next = { ...steps, past: steps.past.map(amended.amend), future: steps.future.map(amended.amend) };
      return { present, steps: new Map(part.steps).set(amended.document, next) };
    }
    const undone = keeping.undoable(change, part.present);
    if (undone === undefined) return present === part.present ? part : { ...part, present };
    return recorded(part, present, undone);
  };
}
