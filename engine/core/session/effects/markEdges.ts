import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { itemKey, markName, type Mark, type TextTarget } from "../../../model/marks";
import { movedTarget, withMovedMark } from "../../../model/markEdges";
import { everyDocument, type DocumentId } from "../../../model/project";
import { listed, type Places } from "../../../model/places";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { foundRows } from "../slices/findings";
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

/** The text mark `id` of the open document `document`, if it still stands at its letters; a place left visible hides nothing, so its edges stay; and the document's places. */
function markIn({ parts: { record, viewer, documents } }: SessionView, document: DocumentId, id: Mark["id"]): { readonly mark: MovedText; readonly places: Places } | undefined {
  const places = everyDocument(record.present.project).find((each) => each.id === document);
  const mark = places?.marks.find((each) => each.id === id);
  if (places === undefined || mark?.target.kind !== "text" || viewer.handle?.document !== document) return undefined;
  return documents.get(document)?.lost.includes(id) === true ? undefined : { mark: { ...mark, target: mark.target }, places };
}

/** The places a move with the token `join` starts from: `now`, or those before the step it joins, with the link ids given since, which undo does not track. */
function before({ parts: { record, undoOrder } }: SessionView, document: DocumentId, join: string | undefined, now: Places): Places {
  const newest = stepsOf(record, document).past.at(-1);
  if (join === undefined || newest?.join !== join || newest.number !== undoOrder.counter) return now;
  const linkIds = new Map([...now.marks, ...now.visible].map((mark) => [mark.id, mark.linkId]));
  const linked = (list: readonly Mark[]) => list.map((mark) => ({ ...mark, linkId: linkIds.get(mark.id) ?? mark.linkId }));
  return { marks: linked(newest.snapshot.marks), visible: linked(newest.snapshot.visible) };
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
    if (now === undefined) return unknownMark;
    const join = nudged ? JSON.stringify(["mark", markId, start === now.mark.target.pieces[0].start ? "end" : "start"]) : undefined;
    const from = before(at.value, document, join, now.places);
    const was = from.marks.find(({ id }) => id === markId) ?? now.mark;
    // By what made it, not the row a press on the way took it through.
    const target = movedTarget(at.value.parts.viewer.texts, { ...was, target: now.mark.target }, start, end);
    if (target === undefined) return unknownMark;
    const key = itemKey({ ...was, target });
    const found = foundRows(at.value.parts.findings.present.get(document)).get(key);
    const places = withMovedMark(from, markId, target, found);
    change({ type: "markMoved", document, mark: markId, ...places, text: markName(was), key: itemKey(was), ...(join !== undefined && { join }) });
    const moved = places.marks.find(({ id }) => id === markId);
    // As a new mark (facade.ts:addMarks), one that reaches only here leaves a value listed already as it is.
    if (moved !== undefined && !(moved.reach === "here" && (found !== undefined || listed(from, key)))) spreader.spread(document, [moved], was);
    return { ok: true, value: undefined };
  };
}
