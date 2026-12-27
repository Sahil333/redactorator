// Shaping the rows of a document (docs/designs/phased-workbench.md, section 5): moving an edge, which
// can split a row or join it to another; merging values; and taking a merge apart. Each is worked
// out at once on the document's page texts and is one step of undo. What Auto found settles first,
// for the row reshaped alone.
import type { Result } from "../../../api/errors";
import type { MergePick, RowPlaceRef, Session } from "../../../api/facade";
import type { ShapeStep } from "../../../api/state";
import { everyPlace } from "../../../model/findings";
import { itemKey, markName, rowKey, type Mark } from "../../../model/marks";
import { inOrder, keptText, mergeWays, namesText, partsOf, stretchOf, stretchText, withPlacesMerged, withSplit, withStretch, type Picked } from "../../../model/merges";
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
    return { row, key: itemKey(mark), pieces: mark.target.pieces, text: keptText(markName(mark)), as: { type: mark.type, source, isHere: reachesHere(record, row) } };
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
  return { row: key, key, pieces: [{ page, start, end }], text: keptText(stretchText(on.chars.get(page) ?? [], start, end)), as };
}

/** A place picked to merge, as `namedIn` tells of it, and what the command said of it. */
interface PickedPlace extends Named {
  readonly pick: MergePick;
}

function pickedIn(at: At, pick: MergePick): PickedPlace | undefined {
  const named = namedIn(at, pick);
  return named && { ...named, pick, hasMore: pick.isWhole === true };
}

/** The mark or the place left visible that a picked place is, once its row settled. */
const markOf = (rows: Places, { pick, key, pieces }: PickedPlace): Mark | undefined =>
  "mark" in pick ? [...rows.marks, ...rows.visible].find(({ id }) => id === pick.mark) : placeAt(rows, key, pieces[0]);

/** The places a pick takes: the one it is, or every place of its row. */
const placesOf = ({ marks, visible }: Places, { pick }: PickedPlace, mark: Mark | undefined): Mark["id"][] =>
  mark === undefined ? [] : pick.isWhole === true ? [...marks, ...visible].flatMap((each) => (rowKey(each) === rowKey(mark) ? [each.id] : [])) : [mark.id];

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
        const settled = named && withRowsSettled(at, [named.key]);
        const mark = settled && ("mark" in ref ? [...settled.marks, ...settled.visible].find(({ id }) => id === ref.mark) : placeAt(settled, named.key, named.pieces[0]));
        const moved = mark && withMovedEdges(settled, mark.id, start, end, at.on);
        if (named === undefined || settled === undefined || mark === undefined || moved === undefined) return unknownMark;
        const edge = start === named.pieces[0].start ? "end" : "start";
        const join = nudged ? JSON.stringify(["edge", mark.id, edge]) : undefined;
        shaped(at.record, moved, { kind: "edit", change: "edges", mark: mark.id, text: named.text, key: named.key }, join);
        // The value as found is the user's to shape from here on: a run offers it again, and no review now.
        findings.removeRow(document, named.key, [named.key], { isHalf: true, ...(join !== undefined && { join }) });
        return { ok: true, value: { markId: mark.id } };
      }),
    merge: (document, picks, how) =>
      onDocument<{ readonly markId: Mark["id"] }>(document, (at) => {
        const picked = inOrder(picks.flatMap((pick) => pickedIn(at, pick) ?? []));
        const [first] = picked;
        const ways = mergeWays(picked, (page) => at.on.chars.get(page));
        if (first === undefined || picked.length !== picks.length || typeof ways === "string" || !ways.includes(how)) return unknownMark;
        const reach = picked.some(({ as }) => as.isHere) ? "here" : "every";
        if (how === "values") {
          const settled = withRowsSettled(at, picked.map(({ key }) => key));
          const marks = settled && picked.flatMap((pick) => markOf(settled, pick) ?? []);
          const [mark] = marks ?? [];
          if (settled === undefined || marks === undefined || mark === undefined || marks.length < picked.length) return unknownMark;
          const parts = partsOf(settled, marks.map(({ id }) => id));
          const rows = withPlacesMerged(settled, picked.flatMap((pick, index) => placesOf(settled, pick, marks[index])), parts, { type: first.as.type, reach });
          shaped(at.record, rows, { kind: "edit", change: "merged", mark: mark.id, text: namesText([...new Set(picked.map(({ text }) => text))]), key: first.row });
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
        const names = first.merge?.parts.map(({ text }) => text) ?? [keptText(markName(first))];
        shaped(record, withRowsWhole(rows, new Set(places.flatMap((mark) => (mark.merge === undefined ? [] : [itemKey(mark)]))), on), { kind: "edit", change: "split", mark: first.id, text: namesText(names), key: row });
        return { ok: true, value: undefined };
      }),
  };
}
