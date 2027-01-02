// Shaping the rows of a document (docs/designs/phased-workbench.md, section 5): moving an edge, which
// can split a row or join it to another; merging values; and taking a merge apart. Each is worked
// out at once on the document's page texts and is one step of undo. What Auto found settles first,
// for the row reshaped alone.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { nextOrder, sharedValues } from "../../../model/acrossFiles";
import { itemKey, mergedKey, mergedText, rowKey, type Mark, type MergePart } from "../../../model/marks";
import { inOrder, isPlainMerge, mergeKindOf, mergeWays, partsOf, stretchOf, stretchText, withPlacesMerged, withSplit, withStretch, withWholes } from "../../../model/merges";
import { mainText, oneValueOf, rowText, rowsWith, spelledRows, withEntry, withoutOneValue, withOneValue, type OneValue } from "../../../model/oneValues";
import { listed, type Places } from "../../../model/places";
import type { ProjectDocument } from "../../../model/project";
import { rowJoined, withMovedEdges, withRowsWhole } from "../../../model/rowEdges";
import { borrowedIn } from "./acrossFiles";
import { markOf, namedIn, shaperOf, withRowsSettled, withUncovered, type At, type Named, type ShapeHost } from "./shaping";

const unknownMark: Result<never> = { ok: false, error: { code: "unknown-mark" } };
const unknownRow: Result<never> = { ok: false, error: { code: "unknown-row" } };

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

/** The row the place `named` was in and the one it is in once its edges moved, with its text, and whether that was a row before. */
function renamedBy(at: At, named: Named, { moved, mark }: { readonly moved: Places; readonly mark: Mark }) {
  const now = [...moved.marks, ...moved.visible].find(({ id }) => id === mark.id);
  if (now === undefined) return undefined;
  const to = rowKey(now);
  return { from: named.own, to, text: rowText(now), isRow: listed(at.record, to) || at.on.found.has(to) };
}

/** The one value merge `one` as made now: over every merge before, and with the stand-in of a spelling that went out, if one did. */
function madeNow({ view }: At, { main, type, rows }: Pick<OneValue, "main" | "type" | "rows">): OneValue {
  const borrowed = borrowedIn(view, rows.map((row) => ({ ...row, type })));
  return { main, type, rows, at: nextOrder(view.parts.record.present.project), ...(borrowed !== undefined && borrowed.key !== main && { standIn: borrowed.key }) };
}

/** `one` as `record` has it: of a merge made in another document, each row that stands in this one with the type and the reach it has here, which Split gives back. */
const asHere = (record: ProjectDocument, one: OneValue): OneValue =>
  record.oneValues.includes(one) ? one : { ...one, rows: one.rows.map((row) => spelledRows({ ...record, oneValues: [] }, [row.key])[0] ?? row) };

/** The merges `apart`, a document once `one` is none of its own, has: where another document's would hold its spellings together still, each is a value by itself from now on. */
function splitFor({ view }: At, apart: ProjectDocument, { rows }: OneValue): readonly OneValue[] {
  const { project } = view.parts.record.present;
  const stillHeld = sharedValues(project, apart);
  if (!rows.some(({ key }) => oneValueOf(stillHeld, key) !== undefined)) return apart.oneValues;
  const at = nextOrder(project);
  return [...apart.oneValues, ...rows.map((row): OneValue => ({ main: row.key, type: row.type, rows: [row], at }))];
}

/** The commands that move an edge, merge rows and take merges apart. */
export function shapeOf(host: ShapeHost): Pick<Session["review"], "setEdges" | "merge" | "mergeAsOne" | "setMain" | "split"> {
  const { findings } = host;
  const { onDocument, shaped } = shaperOf(host);

  return {
    setEdges: (document, ref, start, end, nudged) =>
      onDocument<{ readonly markId: Mark["id"] }>(document, (at) => {
        const named = namedIn(at, ref);
        const now = named && movedIn(at, named, start, end);
        if (named === undefined || now === undefined) return unknownMark;
        const { mark, moved } = now;
        const edge = start === named.pieces[0].start ? "end" : "start";
        const join = nudged ? JSON.stringify(["edge", mark.id, edge]) : undefined;
        const renamed = renamedBy(at, named, now);
        shaped(at, moved, { step: { kind: "edit", change: "edges", mark: mark.id, text: named.text, key: named.key }, ...(join !== undefined && { join }), ...(renamed && { renamed }) });
        // The value as found is the user's to shape from here on: a run offers it again, and no review now.
        findings.removeRow(document, named.key, [named.key], join);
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
          const merged = withWholes(withPlacesMerged(settled, marks.map(({ id }) => id), parts, as), row, as, at.on.pages, at.on.others);
          // A merge taken into this one leaves the places of its whole text a row of their own, which lists every place of it.
          const taken = new Set(marks.flatMap((mark) => (mark.merge === undefined || rowKey(mark) === row ? [] : [rowKey(mark)])));
          shaped(at, withRowsWhole(merged, taken, at.on), { step: { kind: "edit", change: "merged", how, mark: mark.id, text: mergedText(parts), key: first.row } });
          return { ok: true, value: { markId: mark.id } };
        }
        const stretch = stretchOf(picked);
        const text = stretch && stretchText(at.on.chars.get(stretch.page) ?? [], stretch.start, stretch.end);
        const isPlain = isPlainMerge(ways);
        const asOf = (key: string) => ({ ...(rowJoined(at.record, key, at.on.found) ?? { type: first.as.type, source: first.as.source, reach }), ...(isPlain && { plain: true as const }) });
        const merged = stretch && withStretch(at.record, stretch, asOf, at.on.pages, at.on.others);
        if (merged === undefined || text === undefined) return unknownMark;
        shaped(at, merged.rows, { step: { kind: "edit", change: "merged", how: isPlain ? "plain" : how, mark: merged.mark, text, key: first.row } });
        return { ok: true, value: { markId: merged.mark } };
      }),
    mergeAsOne: (document, places, { main, type, others = [] }) =>
      onDocument<{ readonly markId: Mark["id"] }>(document, (at) => {
        const picked = places.flatMap((ref) => namedIn(at, ref) ?? []);
        const [first] = picked;
        if (first === undefined || picked.length !== places.length || new Set(picked.map(({ row }) => row)).size + others.length < 2) return unknownMark;
        const keys = [...new Set(picked.flatMap(({ own }) => rowsWith(at.shared, own)))];
        const settled = withRowsSettled(at, keys);
        const mark = settled && markOf(settled, first);
        if (settled === undefined || mark === undefined) return unknownMark;
        const rows = spelledRows({ ...settled, oneValues: at.shared.map((each) => asHere(settled, each)) }, keys);
        // A spelling of another document is a row with no place here.
        for (const { key, text, type: was } of others) if (!rows.some((row) => row.key === key)) rows.push({ key, text, type: was });
        const text = rows.find(({ key }) => key === main)?.text;
        if (text === undefined || rows.length < 2) return unknownRow;
        const merged = withOneValue(settled, madeNow(at, { main, type, rows }));
        shaped(at, merged, { oneValues: merged.oneValues, step: { kind: "edit", change: "merged", how: "one", mark: mark.id, text, key: main } });
        return { ok: true, value: { markId: mark.id } };
      }),
    setMain: (document, row) =>
      onDocument<void>(document, (at) => {
        const one = oneValueOf(at.shared, row);
        // Merged in another document, its rows here can be what Auto found still.
        const record = withRowsSettled(at, one?.rows.map(({ key }) => key) ?? []);
        const [first] = record === undefined ? [] : firstOf(record, one?.rows.map(({ key }) => key) ?? []);
        const text = one?.rows.find(({ key }) => key === row)?.text;
        if (record === undefined || one === undefined || first === undefined || text === undefined) return unknownRow;
        shaped(at, record, { oneValues: withEntry(record.oneValues, madeNow(at, { ...asHere(record, one), main: row })), step: { kind: "edit", change: "main", mark: first.id, text, key: row } });
        return { ok: true, value: undefined };
      }),
    split: (document, row) =>
      onDocument<void>(document, (at) => {
        const { on } = at;
        const one = oneValueOf(at.shared, row);
        const keys = one?.rows.map(({ key }) => key) ?? [row];
        const record = one === undefined ? at.record : withRowsSettled(at, keys);
        const places = record === undefined ? [] : firstOf(record, keys);
        const [first] = places;
        if (record === undefined || first === undefined) return unknownRow;
        if (one !== undefined) {
          const apart = (at.record.oneValues.includes(one) ? withoutOneValue(record, row) : undefined) ?? record;
          shaped(at, apart, { oneValues: splitFor(at, apart, one), step: { kind: "edit", change: "split", how: "one", mark: first.id, text: mainText(one), key: row } });
          return { ok: true, value: undefined };
        }
        const rows = withSplit(record, row);
        const how = mergeKindOf(places);
        if (rows === undefined || how === undefined) return unknownRow;
        const whole = new Set([row, ...places.flatMap((mark) => (mark.merge === undefined ? [] : [itemKey(mark)]))]);
        const left = new Set([...rows.marks, ...rows.visible].map(({ id }) => id));
        const gone = record.marks.filter(({ id }) => !left.has(id));
        shaped(at, withUncovered(withRowsWhole(rows, whole, on), gone, on), { step: { kind: "edit", change: "split", how, mark: first.id, text: rowText(first), key: row } });
        return { ok: true, value: undefined };
      }),
  };
}

/** The places of the rows `keys` in the document's list, hidden ones first. */
const firstOf = ({ marks, visible }: Places, keys: readonly string[]): readonly Mark[] => [...marks, ...visible].filter((mark) => keys.includes(rowKey(mark)));
