// Merging (docs/designs/phased-workbench.md, section 5): what the picked places allow, the two ways
// to merge them, taking a merge apart, and what a merged value is called. Pure functions over a
// document's places. With the text between, one mark stands over the stretch and wherever the same
// text stands; only the values, an entry of `merges` makes several values one, and no place moves.
import type { FindingPlace } from "./findings";
import { itemKey, markKey, type Mark, type MarkSource, type TextTarget } from "./marks";
import { kept, keptSpan, type KeyPlaces } from "./match";
import type { MarkType } from "./markTypes";
import { isPageIndex } from "./geometry";
import { nextPlaceId, reaching, type Places, type RowReach } from "./places";
import { textTarget, type Texts } from "./selection";

/** One value of a merge: its key and text, and the type and reach it had before, which Split gives back. */
export interface MergePart {
  readonly key: string;
  readonly text: string;
  readonly type: MarkType;
  readonly reach?: "here";
}

/** Values merged as "only the values": two at least, in the order they were picked on the pages. */
export interface Merge {
  readonly parts: readonly MergePart[];
}

/** A document's places with what the user merged: what its list is made of. */
export interface Rows extends Places {
  readonly merges: readonly Merge[];
}

/** One name for several values, which no text has: a key never starts with this sign. */
const JOINT = "&";

/** What names the row, and the stand-in, of the values `keys` merged into one; of one value, its own key. */
export const mergedKey = (keys: readonly string[]): string => (keys.length === 1 ? (keys[0] ?? "") : keys.map((key) => `${JOINT}${key}`).join(""));

/** The text of a merged value: each value's, in order, a space between. */
export const mergedText = (parts: readonly Pick<MergePart, "text">[]): string => parts.map(({ text }) => text).join(" ");

/** Several values named in one line: "Shams, Leela and Hasan Rizvi". */
export const namesText = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The merge the value `key` is a part of, if one is. */
export const mergeOf = (merges: readonly Merge[], key: string): Merge | undefined => merges.find(({ parts }) => parts.some((part) => part.key === key));

const keysOf = ({ parts }: Merge): string[] => parts.map(({ key }) => key);

/** What names the row a place of the value `key`, an item key, is in: the value's, or its merge's. */
export function rowKeyOf(merges: readonly Merge[], key: string): string {
  const merge = mergeOf(merges, key);
  return merge === undefined ? key : mergedKey(keysOf(merge));
}

/** The merge that makes the row `row`, if one does. */
export const mergeOfRow = (merges: readonly Merge[], row: string): Merge | undefined => merges.find((merge) => mergedKey(keysOf(merge)) === row);

/** The item keys of the values in the row `row`: those of its merge, or its own. */
export function valuesOfRow(merges: readonly Merge[], row: string): readonly string[] {
  const merge = mergeOfRow(merges, row);
  return merge === undefined ? [row] : keysOf(merge);
}

/** The text of a stretch of a page's characters, a line end or a run of spaces read as one space. */
export const stretchText = (chars: readonly string[], start: number, end: number): string => chars.slice(start, end).join("").replace(/\s+/gu, " ");

/** `text` without the characters at its two ends that its key drops. */
export function keptText(text: string): string {
  const points = [...text];
  const { start, end } = keptSpan(points);
  return points.slice(start, end).join("");
}

/** A place picked to merge: its row, and the ranges it covers, one a page. */
export interface Picked {
  readonly row: string;
  readonly pieces: readonly [FindingPlace, ...FindingPlace[]];
}

/** How picked values are merged: with all the text between the first and the last, or only the values. */
export type MergeHow = "between" | "values";

/** What the picked places allow: nothing yet, `one` when they are all of one row; or the ways to merge them. */
export type MergeWays = "few" | "one" | readonly [MergeHow, ...MergeHow[]];

/** Picked places in the order they stand. */
export const inOrder = <T extends Picked>(picked: readonly T[]): T[] =>
  picked.toSorted((a, b) => a.pieces[0].page - b.pieces[0].page || a.pieces[0].start - b.pieces[0].start || a.pieces[0].end - b.pieces[0].end);

/** The stretch from the first of `picked` to the last; undefined when they are on more than one page. */
export function stretchOf(picked: readonly Picked[]): FindingPlace | undefined {
  const pieces = picked.flatMap((each) => each.pieces);
  const [one] = pieces;
  if (one === undefined || pieces.some(({ page }) => page !== one.page)) return undefined;
  return { page: one.page, start: Math.min(...pieces.map(({ start }) => start)), end: Math.max(...pieces.map(({ end }) => end)) };
}

/**
 * What `picked` allows. On one page with no letter or digit between them there is no choice: the
 * whole stretch is hidden. Over a page's end, or where one of them holds all the others, only the
 * values can be merged. `charsOf`: a page's characters; none is known while it is not read, and
 * then the choice stays open.
 */
export function mergeWays(picked: readonly Picked[], charsOf: (page: FindingPlace["page"]) => readonly string[] | undefined): MergeWays {
  if (new Set(picked.map(({ row }) => row)).size < 2) return picked.length < 2 ? "few" : "one";
  const stretch = stretchOf(picked);
  if (stretch === undefined || picked.some(({ pieces: [piece] }) => piece.start === stretch.start && piece.end === stretch.end)) return ["values"];
  const pieces = picked.flatMap((each) => each.pieces);
  const isBetween = (_: string, at: number) => !pieces.some(({ start, end }) => start <= stretch.start + at && stretch.start + at < end);
  const between = charsOf(stretch.page)?.slice(stretch.start, stretch.end).filter(isBetween);
  return between === undefined || between.some(kept) ? ["between", "values"] : ["between"];
}

/** What a row gives the places that join it; a merge with no row yet, what the first value picked gives its marks. */
export interface MergedAs {
  readonly type: MarkType;
  readonly source: MarkSource | undefined;
  readonly reach: RowReach;
}

/** The mark of `list` that reads as `key` over the whole of a place, if one does. */
const holding = (list: readonly Mark[], key: string, { page, start, end }: FindingPlace): Mark | undefined =>
  list.find((mark) => markKey(mark) === key && mark.target.kind === "text" && mark.target.pieces.some((piece) => piece.page === page && piece.start <= start && end <= piece.end));

/**
 * `rows` with a merged mark over `stretch`, and at every other place where its whole text stands; in
 * a row that reaches only here those are left visible. A mark of that text that stands already is as
 * good, and a place of it left visible is taken by the mark. `asOf`: what the row of the whole text is like. Undefined when the stretch has no letters on `pages`.
 */
export function withStretch({ marks, visible, merges }: Rows, stretch: FindingPlace, asOf: (key: string) => MergedAs, pages: Texts, others: KeyPlaces): { readonly rows: Rows; readonly mark: Mark["id"] } | undefined {
  const target = textTarget(pages, [stretch]);
  const key = typeof target === "string" ? undefined : markKey({ target });
  if (typeof target === "string" || key === undefined) return undefined;
  const { type, source, reach } = asOf(key);
  let id = nextPlaceId({ marks, visible });
  const markAt = (at: TextTarget): Mark => ({ id: id++, type, linkId: "", isNew: false, target: at, merged: true, ...(source !== undefined && { source }), ...(reach === "here" && { reach }) });
  const first = holding(marks, key, stretch) ?? markAt(target);
  const hidden = marks.includes(first) ? [...marks] : [...marks, first];
  const more: Mark[] = [];
  const standing = reach === "every" ? [] : visible;
  for (const place of others(key).flatMap(({ page, start, end }) => (isPageIndex(page) ? [{ page, start, end }] : []))) {
    const isHeld = holding([...hidden, ...more, ...standing], key, place) !== undefined;
    const at = textTarget(pages, [place]);
    if (!isHeld && typeof at !== "string") (reach === "every" ? hidden : more).push(markAt(at));
  }
  // What was left visible is hidden now: where the mark stands, and in a row that reaches every place anywhere.
  const taken = (mark: Mark) => markKey(mark) === key && mark.target.kind === "text" && holding(reach === "every" ? hidden : [first], key, mark.target.pieces[0]) !== undefined;
  return { rows: { marks: hidden, visible: [...visible.filter((mark) => !taken(mark)), ...more], merges }, mark: first.id };
}

/**
 * `rows` with the values `values`, in their order, as one row of `type`, reaching as `reach` says; a
 * value merged already brings the others of its merge. No place moves and no tick changes.
 */
export function withValuesMerged({ marks, visible, merges }: Rows, values: readonly Pick<MergePart, "key" | "text">[], { type, reach }: Pick<MergedAs, "type" | "reach">): Rows {
  const places = [...marks, ...visible];
  const partOf = ({ key, text }: Pick<MergePart, "key" | "text">): MergePart => {
    const own = places.filter((mark) => itemKey(mark) === key);
    const isHere = own.length > 0 && own.every((mark) => mark.reach === "here");
    return { key, text, type: own[0]?.type ?? type, ...(isHere && { reach: "here" as const }) };
  };
  const parts = new Map<string, MergePart>();
  for (const value of values) for (const part of mergeOf(merges, value.key)?.parts ?? [partOf(value)]) if (!parts.has(part.key)) parts.set(part.key, part);
  const joined = (list: readonly Mark[]) => list.map((mark) => (parts.has(itemKey(mark)) ? { ...reaching(mark, reach), type } : mark));
  return { marks: joined(marks), visible: joined(visible), merges: [...merges.filter((merge) => !keysOf(merge).some((key) => parts.has(key))), { parts: [...parts.values()] }] };
}

/** `merges` without the values `keys`; a merge left with one value goes. */
export const withoutValues = (merges: readonly Merge[], keys: ReadonlySet<string>): Merge[] =>
  merges.flatMap((merge) => {
    const parts = merge.parts.filter(({ key }) => !keys.has(key));
    return parts.length === merge.parts.length ? [merge] : parts.length < 2 ? [] : [{ parts }];
  });

/**
 * `rows` with the row `row` taken apart: its values each a row again, of the type and reach they had;
 * or the marks a merge put over a stretch gone, which leaves the values under them. Undefined when no merge made it.
 */
export function withSplit({ marks, visible, merges }: Rows, row: string): Rows | undefined {
  const merge = mergeOfRow(merges, row);
  if (merge !== undefined) {
    const parts = new Map(merge.parts.map((part) => [part.key, part]));
    const apart = (list: readonly Mark[]) =>
      list.map((mark) => {
        const part = parts.get(itemKey(mark));
        return part === undefined ? mark : { ...reaching(mark, part.reach ?? "every"), type: part.type };
      });
    return { marks: apart(marks), visible: apart(visible), merges: merges.filter((each) => each !== merge) };
  }
  const isMerged = (mark: Mark) => mark.merged === true && itemKey(mark) === row;
  const made = [...marks, ...visible].filter(isMerged).map(({ merged: _merged, ...mark }): Mark => mark);
  if (made.length === 0) return undefined;
  // Where the whole text is hidden as a value of its own too, the merge's places stay in its row, readable, or an approval would hide them again.
  const isValue = marks.some((mark) => itemKey(mark) === row && !isMerged(mark));
  return { marks: marks.filter((mark) => !isMerged(mark)), visible: [...visible.filter((mark) => !isMerged(mark)), ...(isValue ? made : [])], merges };
}
