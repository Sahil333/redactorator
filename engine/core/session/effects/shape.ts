// Shaping the rows of a document (docs/designs/phased-workbench.md, section 5): moving an edge, which
// can split a row or join it to another; merging values; and taking a merge apart. Each is worked
// out at once on the document's page texts and is one step of undo. What Auto found settles first,
// for the row reshaped alone.
import type { Result } from "../../../api/errors";
import type { RowPlaceRef, Session } from "../../../api/facade";
import type { ShapeStep } from "../../../api/state";
import { everyPlace } from "../../../model/findings";
import { itemKey, markName, mergedKey, mergedText, rowKey, type Mark, type MergePart } from "../../../model/marks";
import { inOrder, keptText, mergeWays, partsOf, stretchOf, stretchText, withPlacesMerged, withSplit, withStretch, withWholes, type Picked } from "../../../model/merges";
import { textsByPage } from "../../../model/pageText";
import { reachesHere, rowSource, sectionOf, type Places } from "../../../model/places";
import { everyDocument, type DocumentId, type ProjectDocument } from "../../../model/project";
import { placeAt, rowJoined, withMovedEdges, withRowsWhole, type EdgesOn } from "../../../model/rowEdges";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { settledOn } from "../settled";
import { foundRows, type SearchedText } from "../slices/findings";
import type { FindingsReview } from "./findings";

interface ShapeHost {
  allowed(command: "add", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly findings: Pick<FindingsReview, "removeRow" | "textOf">;
  /** Resolves once no new mark's spread is under way; undefined when none is. */
  spreading(): Promise<void> | undefined;
}

const unknownMark: Result<never> = { ok: false, error: { code: "unknown-mark" } };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

/** A document as a command finds it: its record, its page texts, and what its open reviews have. */
interface At {
  readonly view: SessionView;
  readonly record: ProjectDocument;
  readonly text: SearchedText;
  readonly on: EdgesOn;
}

/** A place a command names, as it stands: its value's key, its ranges, and what its row is. */
interface Named extends Picked {
  readonly ref: RowPlaceRef;
  readonly key: string;
  readonly text: string;
  readonly as: Pick<Mark, "type" | "source"> & { readonly isHere: boolean };
}

/** `record` with the findings of the rows `keys` settled, those rows alone; itself when no review has any of them. */
function withRowsSettled({ view, record, text, on }: At, keys: readonly string[]): ProjectDocument | undefined {
  if (!keys.some((key) => on.found.has(key))) return record;
  const open = settledOn(view.parts, record, text.pages, { others: text.others, only: new Set(keys) });
  return open !== undefined && open.settled.unreadable.length > 0 ? undefined : (open?.document ?? record);
}

/** The place `ref` names, hidden, left visible or found; undefined for a box, a lost place, and one that is gone. */
function namedIn({ view, record, on }: At, ref: RowPlaceRef): Named | undefined {
  if ("mark" in ref) {
    const mark = [...record.marks, ...record.visible].find(({ id }) => id === ref.mark);
    if (mark?.target.kind !== "text" || on.lost.has(mark.id)) return undefined;
    const row = rowKey(mark);
    const source = sectionOf(rowSource(record, row));
    return { ref, row, key: itemKey(mark), pieces: mark.target.pieces, text: keptText(markName(mark)), as: { type: mark.type, source, isHere: reachesHere(record, row) } };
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
  return { ref, row: key, key, pieces: [{ page, start, end }], text: keptText(stretchText(on.chars.get(page) ?? [], start, end)), as };
}

/** The mark or the place left visible that a named place is, once its row settled. */
const markOf = (rows: Places, { ref, key, pieces }: Named): Mark | undefined =>
  "mark" in ref ? [...rows.marks, ...rows.visible].find(({ id }) => id === ref.mark) : placeAt(rows, key, pieces[0]);

/** The place `named` with its edges moved, its row settled first, and what Auto found of the whole text a merged row reads as then too, which is one row with it. */
function movedIn(at: At, named: Named, start: number, end: number): { readonly mark: Mark; readonly moved: Places } | undefined {
  const movedWith = (keys: readonly string[]) => {
    const settled = withRowsSettled(at, keys);
    const mark = settled && markOf(settled, named);
    const moved = mark && withMovedEdges(settled, mark.id, start, end, at.on);
    return moved && { mark, moved };
  };
  const own = movedWith([named.key]);
  const now = own && [...own.moved.marks, ...own.moved.visible].find(({ id }) => id === own.mark.id);
  return now?.merge !== undefined && at.on.found.has(rowKey(now)) ? movedWith([named.key, rowKey(now)]) : own;
}

/** `at`'s document with the places `picked` settled, and what Auto found of their whole text too, which is one row with them; and their marks. */
function mergingOf(at: At, picked: readonly Named[]): { readonly settled: ProjectDocument; readonly marks: readonly Mark[]; readonly parts: readonly MergePart[] } | undefined {
  const settledWith = (more: readonly string[]) => {
    const settled = withRowsSettled(at, [...picked.map(({ key }) => key), ...more]);
    const marks = picked.flatMap((each) => (settled && markOf(settled, each)) ?? []);
    return settled === undefined || marks.length < picked.length ? undefined : { settled, marks, parts: partsOf(settled, marks.map(({ id }) => id)) };
  };
  const own = settledWith([]);
  return own && settledWith([mergedKey(own.parts)]);
}

/** `review.setEdges`, `review.merge` and `review.split`. */
export function shapeOf({ allowed, change, findings, spreading }: ShapeHost): Pick<Session["review"], "setEdges" | "merge" | "split"> {
  /**
   * Runs `act` on the document as it is, once its page texts are read and no new mark is still
   * spreading. Both hold as a rule, and then it has run before this returns.
   */
  async function onDocument<T>(document: DocumentId, act: (at: At) => Result<T>): Promise<Result<T>> {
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
    return act({ view: now.value, record, text, on });
  }

  /** Lands `rows` on the document as `record` was before its row settled: what was rejected stays so, for undo to find. */
  const shaped = (record: ProjectDocument, rows: Places, step: ShapeStep, join?: string) =>
    change({ type: "rowsShaped", document: record.id, rows: { marks: rows.marks, visible: rows.visible, shown: record.shown, rejected: record.rejected }, step, ...(join !== undefined && { join }) });

  return {
    setEdges: (document, ref, start, end, nudged) =>
      onDocument<{ readonly markId: Mark["id"] }>(document, (at) => {
        const named = namedIn(at, ref);
        const now = named && movedIn(at, named, start, end);
        if (named === undefined || now === undefined) return unknownMark;
        const { mark, moved } = now;
        const edge = start === named.pieces[0].start ? "end" : "start";
        const join = nudged ? JSON.stringify(["edge", mark.id, edge]) : undefined;
        shaped(at.record, moved, { kind: "edit", change: "edges", mark: mark.id, text: named.text, key: named.key }, join);
        // The value as found is the user's to shape from here on: a run offers it again, and no review now.
        findings.removeRow(document, named.key, [named.key], { isHalf: true, ...(join !== undefined && { join }) });
        return { ok: true, value: { markId: mark.id } };
      }),
    merge: (document, places, how) =>
      onDocument<{ readonly markId: Mark["id"] }>(document, (at) => {
        const picked = inOrder(places.flatMap((ref) => namedIn(at, ref) ?? []));
        const [first] = picked;
        const ways = mergeWays(picked, (page) => at.on.chars.get(page));
        if (first === undefined || picked.length !== places.length || typeof ways === "string" || !ways.includes(how)) return unknownMark;
        const reach = picked.some(({ as }) => as.isHere) ? "here" : "every";
        if (how === "values") {
          const merging = mergingOf(at, picked);
          const [mark] = merging?.marks ?? [];
          if (merging === undefined || mark === undefined) return unknownMark;
          const { settled, marks, parts } = merging;
          const row = mergedKey(parts);
          const as = rowJoined(settled, row, new Map()) ?? { type: first.as.type, source: first.as.source, reach };
          const merged = withPlacesMerged(settled, marks.map(({ id }) => id), parts, as);
          shaped(at.record, withWholes(merged, row, as, at.on.pages, at.on.others), { kind: "edit", change: "merged", mark: mark.id, text: mergedText(parts), key: first.row });
          return { ok: true, value: { markId: mark.id } };
        }
        const stretch = stretchOf(picked);
        const text = stretch && stretchText(at.on.chars.get(stretch.page) ?? [], stretch.start, stretch.end);
        const merged = stretch && withStretch(at.record, stretch, (key) => rowJoined(at.record, key, at.on.found) ?? { type: first.as.type, source: first.as.source, reach }, at.on.pages, at.on.others);
        if (merged === undefined || text === undefined) return unknownMark;
        shaped(at.record, merged.rows, { kind: "edit", change: "merged", mark: merged.mark, text, key: first.row });
        return { ok: true, value: { markId: merged.mark } };
      }),
    split: (document, row) =>
      onDocument<void>(document, ({ record, on }) => {
        const rows = withSplit(record, row);
        const places = [...record.marks, ...record.visible].filter((mark) => rowKey(mark) === row);
        const [first] = places;
        if (rows === undefined || first === undefined) return unknownRow;
        shaped(record, withRowsWhole(rows, new Set([row, ...places.flatMap((mark) => (mark.merge === undefined ? [] : [itemKey(mark)]))]), on), { kind: "edit", change: "split", mark: first.id, text: first.merge === undefined ? keptText(markName(first)) : mergedText(first.merge.parts), key: row });
        return { ok: true, value: undefined };
      }),
  };
}
