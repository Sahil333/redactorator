// The commands on a row of the list (docs/designs/phased-workbench.md, section 3): one value, whose
// places are its marks, those left visible, and those an open findings review has. Each is one step
// of undo, made of a half on the marks and a half on the findings when the row has both.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { itemKey, type Mark } from "../../../model/marks";
import type { MarkType } from "../../../model/markTypes";
import type { Places } from "../../../model/places";
import { everyDocument, type DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import type { FindingsReview, RowChange } from "./findings";

interface RowsHost {
  allowed(command: "mark" | "skip", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly findings: Pick<FindingsReview, "changeRows" | "removed">;
  /** A type the user typed joins the settings. */
  rememberType(type: MarkType): void;
}

const done: Result<void> = { ok: true, value: undefined };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

/** A mark or visible place of the row `key`, if it has one. */
const markOf = ({ marks, visible }: Places, key: string): Mark | undefined => [...marks, ...visible].find((each) => itemKey(each) === key);

export function rowsOf({ allowed, change, findings, rememberType }: RowsHost): Session["review"] {
  /** The document's places, once the gate allows a change to them. */
  function placesOf(document: DocumentId): Result<Places> {
    const at = allowed("mark", document);
    if (!at.ok) return at;
    const found = everyDocument(at.value.parts.record.present.project).find(({ id }) => id === document);
    return { ok: true, value: found ?? { marks: [], visible: [] } };
  }

  /** Changes the row `key`: its marks as `onMarks` says, when it has any, and its findings as `onFindings` says. */
  function onRow(document: DocumentId, key: string, onMarks: (one: Mark) => SessionChange, onFindings: RowChange): Result<void> {
    const places = placesOf(document);
    if (!places.ok) return places;
    const mark = markOf(places.value, key);
    if (mark !== undefined) change(onMarks(mark));
    return findings.changeRows(document, [key], onFindings, mark !== undefined) || mark !== undefined ? done : unknownRow;
  }

  return {
    setTicked(document, rows, ticked) {
      const at = placesOf(document);
      if (!at.ok) return at;
      const { marks, visible } = at.value;
      const isAsked = (mark: Mark) => rows === "all" || rows.includes(itemKey(mark));
      const places = (ticked ? visible : marks).filter(isAsked).map(({ id }) => id);
      if (places.length > 0) change({ type: "placesHidden", document, places, hidden: ticked, ...(rows === "all" && { isAll: true as const }) });
      const isFound = findings.changeRows(document, rows, { ticked }, places.length > 0);
      return isFound || [...marks, ...visible].some(isAsked) ? done : unknownRow;
    },
    retype(document, row, type) {
      const retyped = onRow(document, row, ({ id }) => ({ type: "markRetyped", document, markId: id, markType: type }), { type });
      if (retyped.ok) rememberType(type);
      return retyped;
    },
    setReach: (document, row, reach) => onRow(document, row, () => ({ type: "reachSet", document, key: row, reach }), { reach }),
    remove(document, row) {
      const places = placesOf(document);
      if (!places.ok) return places;
      const mark = markOf(places.value, row);
      if (mark === undefined) return findings.changeRows(document, [row], { isRemoved: true }, false) ? done : unknownRow;
      change({ type: "markRemoved", document, markId: mark.id });
      // What Auto found of it goes, and comes back, with the step on its marks.
      findings.removed(document, row, true);
      return done;
    },
    skip(document) {
      const at = allowed("skip", document);
      if (!at.ok) return at;
      change({ type: "autoSkipped", document });
      return done;
    },
  };
}
