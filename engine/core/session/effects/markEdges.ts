import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { itemKey, markName, type Mark, type TextTarget } from "../../../model/marks";
import { movedTarget, withMovedMark } from "../../../model/markEdges";
import { everyDocument, type DocumentId } from "../../../model/project";
import { listed, type Places } from "../../../model/places";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { stepsOf } from "../slices/history";
import type { spreaderOf } from "./spreadHere";

interface MarkEdgesHost {
  allowed(command: "add", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly spreader: Pick<ReturnType<typeof spreaderOf>, "spread">;
}

const unknownMark: Result<never> = { ok: false, error: { code: "unknown-mark" } };

type MovedText = Mark & { readonly target: TextTarget };

/** The text mark `id` of the open document `document`, hidden or left visible, if it still stands at its letters; and the document's places. */
function markIn({ parts: { record, viewer, documents } }: SessionView, document: DocumentId, id: Mark["id"]): { readonly mark: MovedText; readonly places: Places } | undefined {
  const places = everyDocument(record.present.project).find((each) => each.id === document);
  const mark = places && [...places.marks, ...places.visible].find((each) => each.id === id);
  if (places === undefined || mark?.target.kind !== "text" || viewer.handle?.document !== document) return undefined;
  return documents.get(document)?.lost.includes(id) === true ? undefined : { mark: { ...mark, target: mark.target }, places };
}

/** The document's places before the step that a move with the token `join` joins; undefined when it starts one. */
function beforeStep({ parts: { record, undoOrder } }: SessionView, document: DocumentId, join: string | undefined): Places | undefined {
  const newest = stepsOf(record, document).past.at(-1);
  return join !== undefined && newest?.join === join && newest.number === undoOrder.counter ? newest.snapshot : undefined;
}

/**
 * `marks.setEdges`: moves the edges of a mark, one step of undo. Presses from the keyboard on one
 * edge join: each starts again from the places before the first of them, so what a value on the
 * way spread to does not stay.
 */
export function markEdgesOf({ allowed, change, spreader }: MarkEdgesHost): Session["marks"]["setEdges"] {
  return (document, markId, start, end, nudged) => {
    const at = allowed("add", document);
    if (!at.ok) return at;
    const now = markIn(at.value, document, markId);
    const target = now && movedTarget(at.value.parts.viewer.texts, now.mark, start, end);
    if (now === undefined || target === undefined) return unknownMark;
    const join = nudged ? JSON.stringify(["mark", markId, start === now.mark.target.pieces[0].start ? "end" : "start"]) : undefined;
    const before = beforeStep(at.value, document, join) ?? now.places;
    const was = [...before.marks, ...before.visible].find(({ id }) => id === markId) ?? now.mark;
    const places = withMovedMark(before, markId, target);
    const from = itemKey(was);
    change({ type: "markMoved", document, mark: markId, ...places, text: markName(was), key: from, ...(join !== undefined && { join }) });
    const moved = places.marks.find(({ id }) => id === markId);
    // An unticked place hides no other, and one that reaches only here leaves a row listed already as it is.
    if (moved !== undefined && !(moved.reach === "here" && listed(before, itemKey(moved)))) spreader.spread(document, [moved], from);
    return { ok: true, value: undefined };
  };
}
