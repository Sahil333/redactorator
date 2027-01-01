// What the commands that shape a document's rows share (docs/designs/phased-workbench.md, sections 3
// and 5): the document as such a command finds it, the places it names, and how the rows it makes
// land, one step of undo. What Auto found of a row settles first, for that row alone.
import type { Result } from "../../../api/errors";
import type { RowPlaceRef, ShapeStep, UndoStep } from "../../../api/state";
import { everyPlace, type FindingPlace } from "../../../model/findings";
import { itemKey, markName, rowKey, type Mark } from "../../../model/marks";
import { isPageIndex } from "../../../model/geometry";
import { keyOf, plainKey } from "../../../model/match";
import { keptText, stretchText, type Picked } from "../../../model/merges";
import { sharedValues } from "../../../model/acrossFiles";
import { oneValuesAfter, valueName, type OneValue } from "../../../model/oneValues";
import { textsByPage } from "../../../model/pageText";
import { holds, isPickedAt, joinUnticked, nextPlaceId, reachesHere, reachingEvery, rowSource, sectionOf, type Places } from "../../../model/places";
import { everyDocument, type DocumentId, type ProjectDocument } from "../../../model/project";
import { isRemoved } from "../../../model/removals";
import { placeAt, targetAs, withRowsWhole, type EdgesOn } from "../../../model/rowEdges";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { settledOn } from "../settled";
import { foundRows, type SearchedText } from "../slices/findings";
import type { FindingsReview } from "./findings";

export interface ShapeHost {
  allowed(command: "add", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly findings: Pick<FindingsReview, "removeRow" | "textOf" | "removalMade">;
  /** Resolves once no new mark's spread is under way; undefined when none is. */
  spreading(): Promise<void> | undefined;
  /** The step undo takes back next on the document, and that undo. */
  lastStep(document: DocumentId): UndoStep | undefined;
  undo(document: DocumentId): Result<void>;
}

const unknownMark: Result<never> = { ok: false, error: { code: "unknown-mark" } };

/** A document as a command finds it: its record, its page texts, and what its open reviews have. */
export interface At {
  readonly view: SessionView;
  readonly record: ProjectDocument;
  /** The one value merges that hold in it, other documents' too (`model/acrossFiles.ts`). */
  readonly shared: readonly OneValue[];
  readonly text: SearchedText;
  readonly on: EdgesOn;
}

/** A place a command names, as it stands: the name of the value its row is of, its own row's, its value's key, its ranges, and what its row is. */
export interface Named extends Picked {
  readonly ref: RowPlaceRef;
  readonly own: string;
  readonly key: string;
  readonly text: string;
  readonly as: Pick<Mark, "type" | "source"> & { readonly isHere: boolean };
}

/** `record` with the findings of the rows `keys` settled, those rows alone; itself when no review has any of them. */
export function withRowsSettled({ view, record, text, on }: At, keys: readonly string[]): ProjectDocument | undefined {
  if (!keys.some((key) => on.found.has(key))) return record;
  const open = settledOn(view.parts, record, text.pages, { others: text.others, only: new Set(keys) });
  return open !== undefined && open.settled.unreadable.length > 0 ? undefined : (open?.document ?? record);
}

/** The place `ref` names, hidden, left visible or found; undefined for a box, a lost or removed place, and one that is gone. */
export function namedIn({ view, record, shared, on }: At, ref: RowPlaceRef): Named | undefined {
  if ("mark" in ref) {
    const mark = [...record.marks, ...record.visible].find(({ id }) => id === ref.mark);
    if (mark?.target.kind !== "text" || on.lost.has(mark.id) || isRemoved(mark)) return undefined;
    const own = rowKey(mark);
    const source = sectionOf(rowSource(record, own));
    return { ref, own, row: valueName(shared, own), key: itemKey(mark), pieces: mark.target.pieces, text: keptText(markName(mark)), as: { type: mark.type, source, isHere: reachesHere(record, own) } };
  }
  const { key, place } = ref;
  const reviews = Object.values(view.parts.findings.present.get(record.id) ?? {});
  const finding = reviews.flatMap(({ findings }) => findings).find((each) => each.key === key);
  const at = finding && everyPlace(finding).find((each) => each.place.page === place.page && each.place.start === place.start && each.place.end === place.end);
  const row = on.found.get(key);
  if (finding === undefined || at === undefined || row === undefined) return undefined;
  const { page, start, end } = at.span;
  const own = [...record.marks, ...record.visible].find((mark) => rowKey(mark) === key);
  const as = own === undefined ? { type: row.type, source: row.source, isHere: row.reach === "here" } : { type: own.type, source: sectionOf(rowSource(record, key)), isHere: reachesHere(record, key) && row.reach === "here" };
  return { ref, own: key, row: valueName(shared, key), key, pieces: [{ page, start, end }], text: keptText(stretchText(on.chars.get(page) ?? [], start, end)), as };
}

/** The mark or the place left visible that a named place is, once its row settled. */
export const markOf = (rows: Places, { ref, key, pieces }: Named): Mark | undefined =>
  "mark" in ref ? [...rows.marks, ...rows.visible].find(({ id }) => id === ref.mark) : placeAt(rows, key, pieces[0]);

/** `rows` with every place of the texts `keys` in the rows they have, those no row lists left visible; but none of a merge's whole text where a place picked for a merge stands. */
export function withEveryPlace(rows: Places, keys: ReadonlySet<string>, on: EdgesOn): Places {
  if (keys.size === 0) return rows;
  const all = [...rows.marks, ...rows.visible];
  const known = new Set(rows.visible.map(({ id }) => id));
  const merged = new Set(all.flatMap((mark) => (mark.merge !== undefined || mark.merged === true ? [rowKey(mark)] : [])));
  const { marks, visible } = withRowsWhole(rows, keys, on);
  const isNone = (mark: Mark) => mark.target.kind === "text" && merged.has(rowKey(mark)) && mark.target.pieces.some((piece) => isPickedAt(all, piece));
  return { marks, visible: visible.filter((mark) => known.has(mark.id) || !isNone(mark)) };
}

/** Whether a place stands wholly inside another. */
export const isInside = (inner: Omit<FindingPlace, "page"> & { readonly page: number }, outer: FindingPlace) => inner.page === outer.page && outer.start <= inner.start && inner.end <= outer.end;

/** The places of the row `one`, a row by its own text, that stand in one of `gone` and that no place of `rows` holds, as places of that row. */
function placesIn(rows: Places, one: Mark, gone: readonly FindingPlace[], { pages, others }: EdgesOn): Mark[] {
  const key = rowKey(one);
  const { merged: _merged, edged: _edged, asks: _asks, ...like } = one;
  const targets = others(key).flatMap((place) => (isPageIndex(place.page) && gone.some((piece) => isInside(place, piece)) ? (targetAs({ pages }, { ...place, page: place.page }, key) ?? []) : []));
  const next = nextPlaceId(rows);
  return targets.filter((target) => !holds([...rows.marks, ...rows.visible], target)).map((target, index) => ({ ...like, id: next + index, linkId: "", isNew: false, target }));
}

/**
 * `rows` with the places that stand in what the marks `removed` leave readable once they are gone, of the texts of rows that no longer value covers there: they join
 * their rows as at an approval, which would hide them, so that a shorter value inside a removed longer one is listed again.
 */
export function withUncovered(rows: Places, removed: readonly Mark[], on: EdgesOn): Places {
  const gone = removed.flatMap(({ target }) => (target.kind === "text" ? target.pieces : []));
  const texts = gone.map(({ text }) => keyOf(text));
  // Of a merge there is nothing to list, and an open finding of the text lists such a place itself.
  const isAsked = (mark: Mark) => mark.target.kind === "text" && !isRemoved(mark) && mark.merge === undefined && mark.merged !== true && !on.found.has(rowKey(mark)) && texts.some((text) => text.includes(plainKey(rowKey(mark))));
  const every = reachingEvery(rows);
  const unticked = joinUnticked(rows, on.lost);
  let { marks, visible } = rows;
  for (const [key, one] of new Map([...marks, ...visible].filter(isAsked).map((mark) => [rowKey(mark), mark]))) {
    const uncovered = placesIn({ marks, visible }, one, gone, on);
    if (every.has(key) && !unticked.has(key)) marks = [...marks, ...uncovered];
    else visible = [...visible, ...uncovered];
  }
  return { marks, visible };
}

/** What the rows a command made land as: `join`, for a part of the newest step made with that token; `renamed`, a row whose edge moved; `oneValues`, where the command changed them itself. */
interface Landing {
  readonly step: ShapeStep;
  readonly join?: string;
  readonly renamed?: Parameters<typeof oneValuesAfter>[2];
  readonly oneValues?: readonly OneValue[];
}

/** Runs the commands that shape rows, and lands what they make. */
export function shaperOf({ allowed, change, findings, spreading }: ShapeHost) {
  return {
    /**
     * Runs `act` on the document as it is, once its page texts are read and no new mark is still
     * spreading. Both hold as a rule, and then it has run before this returns.
     */
    async onDocument<T>(document: DocumentId, act: (at: At) => Result<T>): Promise<Result<T>> {
      const asked = allowed("add", document);
      if (!asked.ok) return asked;
      const spread = spreading();
      if (spread !== undefined) await spread;
      const known = findings.textOf(document);
      const text = known instanceof Promise ? await known : known;
      if (text === undefined) return { ok: false, error: { code: "search-failed" } };
      const now = allowed("add", document);
      if (!now.ok) return now;
      const { parts } = now.value;
      const record = everyDocument(parts.record.present.project).find(({ id }) => id === document);
      if (record === undefined) return unknownMark;
      const on: EdgesOn = { pages: textsByPage(text.pages), chars: text.chars, others: text.others, lost: new Set(parts.documents.get(document)?.lost), found: foundRows(parts.findings.present.get(document)) };
      return act({ view: now.value, record, shared: sharedValues(parts.record.present.project, record), text, on });
    },
    /** Lands `rows` on the document as `record` was before its row settled: what was rejected stays so, for undo to find. */
    shaped({ record, on }: Pick<At, "record" | "on">, made: Places, { step, join, renamed, oneValues = oneValuesAfter(record, made, renamed) }: Landing) {
      const { shown, rejected } = record;
      // The whole text of a merge may stand where the places of another did, which are picked no more.
      // Nor may one that is no merge's any more be left out, which goes on to every place of its text again.
      const merged = [...made.marks, ...made.visible, ...record.marks, ...record.visible].filter((mark) => mark.merged === true || mark.merge !== undefined);
      const rows = withEveryPlace(made, new Set(merged.map(rowKey)), on);
      change({ type: "rowsShaped", document: record.id, rows: { marks: rows.marks, visible: rows.visible, oneValues, shown, rejected }, step, ...(join !== undefined && { join }) });
    },
  };
}
