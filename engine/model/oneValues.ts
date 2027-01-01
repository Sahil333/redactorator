// Rows of a document that a one value merge shows as one: one value, spelled in several ways
// (docs/designs/phased-workbench.md, section 5, "One value, spelled in several ways"). It is a list
// beside the rows, by their names, so each row keeps its places and spreads by its own text. Pure
// functions over a document's places and that list.
import { byPlace, markName, mergedText, ownRowKey, rowKey, type Mark } from "./marks";
import { REDACTED, type MarkType } from "./markTypes";
import { keyOf, plainKey } from "./match";
import { keptText } from "./merges";
import { reachesHere, reaching, type Places } from "./places";

/** A row of a one value merge: its name (`rowKey`), its text, and the type and reach it had, which Split gives back. */
export interface SpelledRow {
  readonly key: string;
  readonly text: string;
  readonly type: MarkType;
  readonly reach?: "here";
}

/**
 * Rows that are one value: `main`, the one whose text names it, and the type they all have. One with a single row says that
 * it is a value by itself, which takes it out of a merge made before (docs/designs/merge-across-files.md, section 3).
 */
export interface OneValue {
  readonly main: string;
  readonly type: MarkType;
  readonly rows: readonly SpelledRow[];
  /** The row whose stand-in it is written with, where that is not the main one's: it had gone out. */
  readonly standIn?: string;
  /** Its number among the merges and splits of the project, a later one over an earlier; none for one made before they were numbered. */
  readonly at?: number;
}

/** A document's places and its one value merges. */
export interface ValueLists extends Places {
  readonly oneValues: readonly OneValue[];
}

/** The one value merge the row `row` is in, if it is in one. */
export const oneValueOf = (oneValues: readonly OneValue[], row: string): OneValue | undefined => oneValues.find(({ rows }) => rows.some(({ key }) => key === row));

/** The names of the rows shown as one with `row`, itself among them. */
export const rowsWith = (oneValues: readonly OneValue[], row: string): readonly string[] => oneValueOf(oneValues, row)?.rows.map(({ key }) => key) ?? [row];

/** What names the value of the row `row`: the main row of its one value merge, or itself. */
export const valueName = (oneValues: readonly OneValue[], row: string): string => oneValueOf(oneValues, row)?.main ?? row;

/** The text of a one value merge's main spelling. */
export const mainText = ({ main, rows }: OneValue): string => rows.find(({ key }) => key === main)?.text ?? "";

/** The text of a place's row, whether or not it is removed: the whole text of merged values, or its own. */
export const rowText = (mark: Mark): string => (mark.merge === undefined ? keptText(markName(mark)) : mergedText(mark.merge.parts));

/** The rows `keys` as a one value merge has them, in that order: those of a merge each is in already come with it. */
export function spelledRows(lists: ValueLists, keys: readonly string[]): SpelledRow[] {
  const all = [...lists.marks, ...lists.visible].toSorted(byPlace);
  const rows = keys.flatMap((key): readonly SpelledRow[] => {
    const known = oneValueOf(lists.oneValues, key);
    const first = all.find((mark) => rowKey(mark) === key);
    if (known !== undefined) return known.rows;
    return first === undefined ? [] : [{ key, text: rowText(first), type: first.type, ...(reachesHere(lists, key) && { reach: "here" as const }) }];
  });
  return rows.filter(({ key }, index) => rows.findIndex((row) => row.key === key) === index);
}

/** `lists` with each place as `update` makes it, given the name of its row. */
function onRows<T extends Places>(lists: T, update: (row: string, mark: Mark) => Mark): T {
  const changed = (list: readonly Mark[]) => list.map((mark) => update(rowKey(mark), mark));
  return { ...lists, marks: changed(lists.marks), visible: changed(lists.visible) };
}

/** `oneValues` with `one` in place of the merges its rows were in. */
export function withEntry(oneValues: readonly OneValue[], one: OneValue): readonly OneValue[] {
  const keys = new Set(one.rows.map(({ key }) => key));
  return [...oneValues.filter(({ rows }) => !rows.some(({ key }) => keys.has(key))), one];
}

/** `lists` with the one value merge `one`: it reaches only here if any of its rows does. Merges they were in go. */
export function withOneValue<T extends ValueLists>(lists: T, one: OneValue): T {
  const { rows, type } = one;
  const keys = new Set(rows.map(({ key }) => key));
  const isHere = rows.some(({ key }) => reachesHere(lists, key));
  return { ...onRows(lists, (row, mark) => (keys.has(row) ? { ...reaching(mark, isHere ? "here" : "every"), type } : mark)), oneValues: withEntry(lists.oneValues, one) };
}

/** `lists` with the one value merge `row` is in taken apart, each row of the type and reach it had; undefined when it is in none. */
export function withoutOneValue<T extends ValueLists>(lists: T, row: string): T | undefined {
  const one = oneValueOf(lists.oneValues, row);
  if (one === undefined) return undefined;
  const was = new Map(one.rows.map((each) => [each.key, each]));
  const apart = onRows(lists, (key, mark) => {
    const own = was.get(key);
    return own === undefined ? mark : { ...reaching(mark, own.reach ?? "every"), type: own.type };
  });
  return { ...apart, oneValues: lists.oneValues.filter((each) => each !== one) };
}

/** `oneValues` with the merge `row` is in changed by `change`. */
const onValue = (oneValues: readonly OneValue[], row: string, change: (one: OneValue) => OneValue): readonly OneValue[] => {
  const one = oneValueOf(oneValues, row);
  return one === undefined ? oneValues : oneValues.map((each) => (each === one ? change(one) : each));
};

/** `oneValues` with the merges of the rows `keys` typed as `type`. */
export const valuesTyped = (oneValues: readonly OneValue[], keys: Iterable<string>, type: MarkType): readonly OneValue[] => [...keys].reduce((typed, key) => onValue(typed, key, (one) => ({ ...one, type })), oneValues);

/** `lists` with every place of a one value merge in its one type, but a Redacted one, which only the user types as something a stand-in can be written for. */
export function inOneType<T extends ValueLists>(lists: T): T {
  if (lists.oneValues.length === 0) return lists;
  const types = new Map(lists.oneValues.flatMap(({ rows, type }) => (rows.length > 1 ? rows.map(({ key }) => [key, type] as const) : [])));
  return onRows(lists, (row, mark) => {
    const type = types.get(row);
    return type === undefined || type === mark.type || mark.type === REDACTED ? mark : { ...mark, type };
  });
}

/** The rows that `rows` list, or that were removed whole: a place removed alone keeps no row. */
const rowNames = ({ marks, visible }: Places): ReadonlySet<string> => new Set([...marks, ...visible].filter(({ removed }) => removed?.as !== "place").map(ownRowKey));

/** A row whose edges moved: its name, and that of the row the place moved is in now, with its text. */
interface Renamed {
  readonly from: string;
  readonly to: string;
  readonly text: string;
  /** Whether the new text was a row of its own before, which its places join. */
  readonly isRow: boolean;
}

/** The spellings `rows` once the rows that `isGone` tells of left, the new text of the row that `moved` in the place of its old one, or before it while that stays. */
const spellingsLeft = (rows: readonly SpelledRow[], isGone: (row: string) => boolean, moved: Renamed | undefined): readonly SpelledRow[] =>
  rows.flatMap((row) => (row.key === moved?.from ? [{ ...row, key: moved.to, text: moved.text }, row] : [row])).filter(({ key }) => !isGone(key));

/**
 * The one value merges of `after`, the document's places once its rows were shaped. A spelling whose edge moved goes on as the
 * new text, in its place, or beside it while places still read as it; but where that is a row of its own. A spelling that had
 * a place `before` and has none now goes, and so does a merge with one left, or with those of other documents alone.
 */
export function oneValuesAfter(before: ValueLists, after: Places, renamed?: Renamed): readonly OneValue[] {
  if (before.oneValues.length === 0) return before.oneValues;
  const [had, has] = [rowNames(before), rowNames(after)];
  const isGone = (row: string) => had.has(row) && !has.has(row);
  const isOwn = renamed === undefined || renamed.from === renamed.to || renamed.isRow || oneValueOf(before.oneValues, renamed.to) !== undefined;
  return before.oneValues.flatMap((one) => {
    // A value by itself is no merge that a new text could join.
    if (one.rows.length === 1) return [one];
    const rows = spellingsLeft(one.rows, isGone, isOwn ? undefined : renamed);
    if (rows.length === one.rows.length && rows.every((row, index) => row === one.rows[index])) return [one];
    if (rows.length < 2 || !rows.some(({ key }) => has.has(key))) return [];
    return [{ ...one, main: mainLeft(one.main, rows, renamed), rows }];
  });
}

/** The main spelling among `rows`, those left: `main`, or what an edge moved made of it, or the first. */
function mainLeft(main: string, rows: readonly SpelledRow[], renamed: Renamed | undefined): string {
  const names = [main, ...(renamed?.from === main ? [renamed.to] : [])];
  return names.find((name) => rows.some(({ key }) => key === name)) ?? rows[0]?.key ?? main;
}

/**
 * What a place that reads as the value `key` of type `type` is written as: of a one value merge, the spelling whose stand-in it
 * has. It has the type of the merge, also where it still has the one from before, in a document nobody merged it in; one the user gave it there it keeps.
 */
export function mainSpelling<T extends { readonly key: string; readonly text: string; readonly type: MarkType }>(oneValues: readonly OneValue[], value: T): T {
  const one = oneValues.find(({ rows }) => rows.some(({ key }) => plainKey(key) === value.key));
  if (one === undefined) return value;
  const written = one.rows.find(({ key }) => key === (one.standIn ?? one.main));
  const isOfMerge = value.type === one.type || one.rows.some(({ key, type }) => plainKey(key) === value.key && type === value.type);
  return written === undefined || written.text === "" ? value : { ...value, type: isOfMerge ? one.type : value.type, key: keyOf(written.text), text: written.text };
}
