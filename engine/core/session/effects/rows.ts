// The commands on a row of the list (docs/designs/phased-workbench.md, section 3): one value, whose
// places are its marks, those left visible, and those an open findings review has. Each is one step
// of undo, made of a half on the marks and a half on the findings when the row has both.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { rowKey, type Mark } from "../../../model/marks";
import type { MarkType } from "../../../model/markTypes";
import { withShared } from "../../../model/acrossFiles";
import { rowsWith, type ValueLists } from "../../../model/oneValues";
import { listed } from "../../../model/places";
import { everyDocument, type DocumentId } from "../../../model/project";
import { isRemoved } from "../../../model/removals";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import type { FindingsReview, RowChange } from "./findings";

interface RowsHost {
  allowed(command: "mark" | "skip", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly findings: Pick<FindingsReview, "changeRows">;
  /** A type the user typed joins the settings. */
  rememberType(type: MarkType): void;
}

const done: Result<void> = { ok: true, value: undefined };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

export function rowsOf({ allowed, change, findings, rememberType }: RowsHost): Pick<Session["review"], "setTicked" | "retype" | "setReach" | "skip"> {
  /** The document's places and the one value merges that hold in it, once the gate allows a change to them. */
  function placesOf(document: DocumentId): Result<ValueLists> {
    const at = allowed("mark", document);
    if (!at.ok) return at;
    const { project } = at.value.parts.record.present;
    const found = everyDocument(project).find(({ id }) => id === document);
    return { ok: true, value: found === undefined ? { marks: [], visible: [], oneValues: [] } : withShared(project, found) };
  }

  /** Changes the row `row`, or every row that is one value with it: their marks as `onMarks` says, when they have any, and their findings as `onFindings` says. Merged values have none, but for what a run going finds of them: theirs settled as they merged. */
  function onRow(document: DocumentId, row: string, onMarks: (rows: readonly string[]) => SessionChange, onFindings: RowChange): Result<void> {
    const places = placesOf(document);
    if (!places.ok) return places;
    const rows = rowsWith(places.value.oneValues, row);
    const marked = rows.some((each) => listed(places.value, each));
    if (marked) change(onMarks(rows));
    return findings.changeRows(document, rows, onFindings, marked) || marked ? done : unknownRow;
  }

  return {
    setTicked(document, named, ticked) {
      const at = placesOf(document);
      if (!at.ok) return at;
      const { marks, visible, oneValues } = at.value;
      const rows = named === "all" ? named : named.flatMap((row) => rowsWith(oneValues, row));
      const isAsked = (mark: Mark) => (rows === "all" ? !isRemoved(mark) : rows.includes(rowKey(mark)));
      const places = (ticked ? visible : marks).filter(isAsked).map(({ id }) => id);
      if (places.length > 0) change({ type: "placesHidden", document, places, hidden: ticked, ...(rows === "all" && { isAll: true as const }) });
      const isFound = findings.changeRows(document, rows, { ticked }, places.length > 0);
      return isFound || [...marks, ...visible].some(isAsked) ? done : unknownRow;
    },
    retype(document, row, type) {
      const retyped = onRow(document, row, (rows) => ({ type: "markRetyped", document, rows, markType: type }), { type });
      if (retyped.ok) rememberType(type);
      return retyped;
    },
    setReach: (document, row, reach) => onRow(document, row, (rows) => ({ type: "reachSet", document, rows, reach }), { reach }),
    skip(document) {
      const at = allowed("skip", document);
      if (!at.ok) return at;
      change({ type: "autoSkipped", document });
      return done;
    },
  };
}
