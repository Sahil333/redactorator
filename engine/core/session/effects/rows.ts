// The commands on a row of the list (docs/designs/phased-workbench.md, section 3): one value, whose
// places are its marks, those left visible, and those an open findings review has. Each is one step
// of undo, made of a half on the marks and a half on the findings when the row has both.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { itemKey, type Mark } from "../../../model/marks";
import { valuesOfRow, type Rows } from "../../../model/merges";
import type { MarkType } from "../../../model/markTypes";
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

/** Whether the values `keys` have a mark or a visible place. */
const isMarked = ({ marks, visible }: Rows, keys: readonly string[]): boolean => [...marks, ...visible].some((each) => keys.includes(itemKey(each)));

export function rowsOf({ allowed, change, findings, rememberType }: RowsHost): Omit<Session["review"], "setEdges" | "merge" | "split"> {
  /** The document's places, once the gate allows a change to them. */
  function placesOf(document: DocumentId): Result<Rows> {
    const at = allowed("mark", document);
    if (!at.ok) return at;
    const found = everyDocument(at.value.parts.record.present.project).find(({ id }) => id === document);
    return { ok: true, value: found ?? { marks: [], visible: [], merges: [] } };
  }

  /** Changes the row `row`, every value of it: its marks as `onMarks` says, when it has any, and its findings as `onFindings` says. */
  function onRow(document: DocumentId, row: string, onMarks: (keys: readonly string[]) => SessionChange, onFindings: RowChange): Result<void> {
    const places = placesOf(document);
    if (!places.ok) return places;
    const keys = valuesOfRow(places.value.merges, row);
    const marked = isMarked(places.value, keys);
    if (marked) change(onMarks(keys));
    return findings.changeRows(document, keys, onFindings, marked) || marked ? done : unknownRow;
  }

  return {
    setTicked(document, rows, ticked) {
      const at = placesOf(document);
      if (!at.ok) return at;
      const { marks, visible, merges } = at.value;
      const keys = rows === "all" ? rows : rows.flatMap((row) => valuesOfRow(merges, row));
      const isAsked = (mark: Mark) => keys === "all" || keys.includes(itemKey(mark));
      const places = (ticked ? visible : marks).filter(isAsked).map(({ id }) => id);
      if (places.length > 0) change({ type: "placesHidden", document, places, hidden: ticked, ...(rows === "all" && { isAll: true as const }) });
      const isFound = findings.changeRows(document, keys, { ticked }, places.length > 0);
      return isFound || [...marks, ...visible].some(isAsked) ? done : unknownRow;
    },
    retype(document, row, type) {
      const retyped = onRow(document, row, (keys) => ({ type: "markRetyped", document, keys, markType: type }), { type });
      if (retyped.ok) rememberType(type);
      return retyped;
    },
    setReach: (document, row, reach) => onRow(document, row, (keys) => ({ type: "reachSet", document, keys, reach }), { reach }),
    remove(document, row) {
      const places = placesOf(document);
      if (!places.ok) return places;
      const keys = valuesOfRow(places.value.merges, row);
      const isHalf = isMarked(places.value, keys);
      if (isHalf) change({ type: "markRemoved", document, keys });
      return findings.removeRow(document, row, keys, { isHalf }) || isHalf ? done : unknownRow;
    },
    skip(document) {
      const at = allowed("skip", document);
      if (!at.ok) return at;
      change({ type: "autoSkipped", document });
      return done;
    },
  };
}
