import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";

// Undo goes back this many changes per document.
const HISTORY_LIMIT = 100;

/**
 * One step: its number in the order both histories share (undoOrder.ts), which it keeps as it is
 * undone and redone; the snapshot undo, or redo, goes to; its tag; and the token with which the
 * next change may join it.
 */
interface Step<S, T> {
  readonly number: number;
  readonly snapshot: S;
  readonly tag: T;
  readonly join?: string;
}

/** A document's steps to undo and to redo, the next one last in each. */
interface Steps<S, T> {
  readonly past: readonly Step<S, T>[];
  readonly future: readonly Step<S, T>[];
}

export interface HistoryPart<P, S, T> {
  /** The wrapped slice's part. */
  readonly present: P;
  /** Each document's steps; a document with no entry has none. */
  readonly steps: ReadonlyMap<DocumentId, Steps<S, T>>;
}

/** What a change did to a history: the part after it, and the document of a step it made (`isNew`), undid or redid. */
interface Outcome<P, S, T> {
  readonly part: HistoryPart<P, S, T>;
  readonly step?: { readonly document: DocumentId; readonly isNew: boolean; /** It is the other half of the step made last, whose number it shares. */ readonly isHalf?: true };
}

/**
 * What an undoable change does to the history: the document it changes, its step's tag, a token
 * that joins it to the newest step made with the same token, and whether it is the half of a change
 * of a row whose other half just made a step in the other history: both have one number, and are undone together.
 */
interface Undoable<T> {
  readonly document: DocumentId;
  readonly tag: T;
  readonly join?: string;
  readonly isHalf?: boolean;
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

const noSteps = { past: [], future: [] } satisfies Steps<never, never>;

export const withNoHistory = <P, S, T>(present: P): HistoryPart<P, S, T> => ({ present, steps: new Map() });

export const stepsOf = <S, T>(part: HistoryPart<unknown, S, T>, document: DocumentId): Steps<S, T> => part.steps.get(document) ?? noSteps;

/** `part` with nothing to redo on `document`, where the other history made a step. */
export function withoutRedo<P, S, T>(part: HistoryPart<P, S, T>, document: DocumentId): HistoryPart<P, S, T> {
  const { past, future } = stepsOf(part, document);
  return future.length === 0 ? part : { ...part, steps: new Map(part.steps).set(document, { past, future: [] }) };
}

/**
 * Wraps `inner` with per-document undo and redo, kept as `keeping` says. An undoable change
 * records a snapshot from before it and clears redo, unless it joins the newest step: then that
 * step's snapshot stays, and so it takes both back. `counter` is the Session's count of steps
 * before the change (undoOrder.ts): a new step takes the next number, and a change joins the
 * newest step only while no step of any document has been made, undone or redone since.
 */
export function history<P, S, T>(inner: (part: P, change: SessionChange) => P, keeping: Keeping<P, S, T>): (part: HistoryPart<P, S, T>, change: SessionChange, counter: number) => Outcome<P, S, T> {
  function step(part: HistoryPart<P, S, T>, document: DocumentId, direction: "undo" | "redo"): Outcome<P, S, T> {
    const { past, future } = stepsOf(part, document);
    const to = (direction === "undo" ? past : future).at(-1);
    if (to === undefined) return { part };
    const back = { ...to, snapshot: keeping.snapshot(part.present, document) };
    const steps = direction === "undo" ? { past: past.slice(0, -1), future: [...future, back] } : { past: [...past, back], future: future.slice(0, -1) };
    return { part: { present: inner(part.present, keeping.restored(document, to.snapshot)), steps: new Map(part.steps).set(document, steps) }, step: { document, isNew: false } };
  }

  function recorded(part: HistoryPart<P, S, T>, present: P, { document, tag, join, isHalf = false }: Undoable<T>, counter: number): Outcome<P, S, T> {
    const { past } = stepsOf(part, document);
    const newest = past.at(-1);
    const withPast = (steps: readonly Step<S, T>[]) => ({ present, steps: new Map(part.steps).set(document, { past: steps, future: [] }) });
    if (newest !== undefined && join !== undefined && join === newest.join && newest.number === counter) {
      return { part: withPast([...past.slice(0, -1), { ...newest, tag }]) };
    }
    const made = { number: isHalf ? counter : counter + 1, snapshot: keeping.snapshot(part.present, document), tag, ...(join !== undefined && { join }) };
    return { part: withPast([...past, made].slice(-HISTORY_LIMIT)), step: { document, isNew: true, ...(isHalf && { isHalf: true as const }) } };
  }

  return (part, change, counter) => {
    const stepping = keeping.stepping(change);
    if (stepping !== undefined) return step(part, stepping.document, stepping.direction);
    const present = inner(part.present, change);
    const ended = keeping.ends(change, present).filter((document) => part.steps.has(document));
    if (ended.length > 0) {
      const steps = new Map(part.steps);
      for (const document of ended) steps.delete(document);
      return { part: { present, steps } };
    }
    const amended = keeping.amended?.(change);
    if (amended !== undefined) {
      const { past, future } = stepsOf(part, amended.document);
      const amend = (one: Step<S, T>) => ({ ...one, snapshot: amended.amend(one.snapshot) });
      return { part: { present, steps: new Map(part.steps).set(amended.document, { past: past.map(amend), future: future.map(amend) }) } };
    }
    const undone = keeping.undoable(change, part.present);
    if (undone === undefined) return { part: present === part.present ? part : { ...part, present } };
    return recorded(part, present, undone, counter);
  };
}
