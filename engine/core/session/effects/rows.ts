// The commands on a row of the list (docs/designs/phased-workbench.md, section 3): one value, whose
// places are its marks, those left visible, and those an open findings review has. Each is one step
// of undo, made of a half on the marks and a half on the findings when the row has both.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { itemKey, rowKey, type Mark } from "../../../model/marks";
import type { MarkType } from "../../../model/markTypes";
import { listed, type Places } from "../../../model/places";
import { everyDocument, type DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import type { FindingsReview, RowChange } from "./findings";

interface RowsHost {
  allowed(command: "mark" | "skip", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly findings: Pick<FindingsReview, "changeRows" | "removeRow">;
  /** A type the user typed joins the settings. */
  rememberType(type: MarkType): void;
}

const done: Result<void> = { ok: true, value: undefined };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

export function rowsOf({ allowed, change, findings, rememberType }: RowsHost): Omit<Session["review"], "setEdges" | "merge" | "split"> {
  /** The document's places, once the gate allows a change to them. */
  function placesOf(document: DocumentId): Result<Places> {
    const at = allowed("mark", document);
    if (!at.ok) return at;
    const found = everyDocument(at.value.parts.record.present.project).find(({ id }) => id === document);
    return { ok: true, value: found ?? { marks: [], visible: [] } };
  }

  /** Changes the row `row`: its marks as `onMarks` says, when it has any, and its finding as `onFindings` says. Merged values have none: theirs settled as they merged. */
  function onRow(document: DocumentId, row: string, onMarks: SessionChange, onFindings: RowChange): Result<void> {
    const places = placesOf(document);
    if (!places.ok) return places;
    const marked = listed(places.value, row);
    if (marked) change(onMarks);
    return findings.changeRows(document, [row], onFindings, marked) || marked ? done : unknownRow;
  }

  return {
    setTicked(document, rows, ticked) {
      const at = placesOf(document);
      if (!at.ok) return at;
      const { marks, visible } = at.value;
      const isAsked = (mark: Mark) => rows === "all" || rows.includes(rowKey(mark));
      const places = (ticked ? visible : marks).filter(isAsked).map(({ id }) => id);
      if (places.length > 0) change({ type: "placesHidden", document, places, hidden: ticked, ...(rows === "all" && { isAll: true as const }) });
      const isFound = findings.changeRows(document, rows, { ticked }, places.length > 0);
      return isFound || [...marks, ...visible].some(isAsked) ? done : unknownRow;
    },
    retype(document, row, type) {
      const retyped = onRow(document, row, { type: "markRetyped", document, row, markType: type }, { type });
      if (retyped.ok) rememberType(type);
      return retyped;
    },
    setReach: (document, row, reach) => onRow(document, row, { type: "reachSet", document, row, reach }, { reach }),
    remove(document, row) {
      const places = placesOf(document);
      if (!places.ok) return places;
      const own = [...places.value.marks, ...places.value.visible].filter((mark) => rowKey(mark) === row);
      const isHalf = own.length > 0;
      if (isHalf) change({ type: "markRemoved", document, row });
      // What Auto found of merged values is held back by their marks alone, so it goes with them.
      return findings.removeRow(document, row, [...new Set(isHalf ? own.map(itemKey) : [row])], { isHalf }) || isHalf ? done : unknownRow;
    },
    skip(document) {
      const at = allowed("skip", document);
      if (!at.ok) return at;
      change({ type: "autoSkipped", document });
      return done;
    },
  };
}
