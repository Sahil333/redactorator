// Merging (docs/designs/phased-workbench.md, section 5): what the picked places allow, the two ways
// to merge them, taking a merge apart, and what a merged value is called. Pure functions over a
// document's places. With the text between, one mark stands over the stretch and wherever the same
// text stands; only the values, the places picked say they are one row (`Mark.merge`), and none moves.
import type { FindingPlace } from "./findings";
import { isPageIndex } from "./geometry";
import { itemKey, markKey, markName, mergedKey, rowKey, type Mark, type MarkSource, type MergePart, type TextTarget } from "./marks";
import type { MarkType } from "./markTypes";
import { kept, keptSpan, type KeyPlaces } from "./match";
import { nextPlaceId, reachesHere, reaching, type Places, type RowReach } from "./places";
import { textTarget, type Texts } from "./selection";

/** The text of a merged value: each value's, in order, a space between. */
export const mergedText = (parts: readonly Pick<MergePart, "text">[]): string => parts.map(({ text }) => text).join(" ");

/** Several values named in one line: "Shams, Leela and Hasan Rizvi". */
export const namesText = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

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
  /** Set when it stands for other places of its row too, which a merge of only the values takes. */
  readonly hasMore?: boolean;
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
 * whole stretch is hidden, unless one of them stands for more places, which are then every value's. Over a page's end, or where one of them holds all the others, only the
 * values can be merged. `charsOf`: a page's characters; none is known while it is not read, and
 * then the choice stays open.
 */
export function mergeWays(picked: readonly Picked[], charsOf: (page: FindingPlace["page"]) => readonly string[] | undefined): MergeWays {
  if (new Set(picked.map(({ row }) => row)).size < 2) return picked.length < 2 ? "few" : "one";
  const stretch = stretchOf(picked);
  if (stretch === undefined || picked.some(({ pieces: [piece] }) => piece.start === stretch.start && piece.end === stretch.end)) return ["values"];
  return isSideBySide(picked, stretch, charsOf(stretch.page)) && !picked.some(({ hasMore }) => hasMore === true) ? ["between"] : ["between", "values"];
}

/** Whether no letter or digit stands between the picked places in `stretch`, which runs over them all; false while its page's characters are not known. */
export function isSideBySide(picked: readonly Picked[], stretch: FindingPlace, chars: readonly string[] | undefined): boolean {
  const pieces = picked.flatMap((each) => each.pieces);
  const isBetween = (_: string, at: number) => !pieces.some(({ start, end }) => start <= stretch.start + at && stretch.start + at < end);
  return chars !== undefined && !chars.slice(stretch.start, stretch.end).filter(isBetween).some(kept);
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
export function withStretch({ marks, visible }: Places, stretch: FindingPlace, asOf: (key: string) => MergedAs, pages: Texts, others: KeyPlaces): { readonly rows: Places; readonly mark: Mark["id"] } | undefined {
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
  return { rows: { marks: hidden, visible: [...visible.filter((mark) => !taken(mark)), ...more] }, mark: first.id };
}

/** The values of the places `ids`, in that order, each named once: a place merged already brings the values of its row. */
export function partsOf({ marks, visible }: Places, ids: readonly Mark["id"][]): MergePart[] {
  const byId = new Map([...marks, ...visible].map((mark) => [mark.id, mark]));
  const parts = ids.flatMap((id) => {
    const mark = byId.get(id);
    return mark === undefined ? [] : (mark.merge?.parts ?? [{ key: itemKey(mark), text: keptText(markName(mark)) }]);
  });
  return parts.filter(({ key }, index) => parts.findIndex((part) => part.key === key) === index);
}

/**
 * `rows` with the places `ids` as one row of the values `parts`, of `type`, reaching as `reach` says, or as
 * the row those values have already is; a place merged already brings its whole row. No place moves, no tick
 * changes, and the other places of the values stay in the rows they were in.
 */
export function withPlacesMerged({ marks, visible }: Places, ids: readonly Mark["id"][], parts: readonly MergePart[], as: Pick<MergedAs, "type" | "reach">): Places {
  const all = [...marks, ...visible];
  const picked = new Set(ids);
  const row = mergedKey(parts.map(({ key }) => key));
  const there = all.find((mark) => mark.merge !== undefined && rowKey(mark) === row);
  const { type, reach } = there === undefined ? as : { type: there.type, reach: reachesHere({ marks, visible }, row) ? ("here" as const) : ("every" as const) };
  const brought = new Set(all.flatMap((mark) => (mark.merge !== undefined && picked.has(mark.id) ? [rowKey(mark)] : [])));
  const joined = (list: readonly Mark[]) =>
    list.map((mark): Mark => {
      if (!picked.has(mark.id) && !brought.has(rowKey(mark))) return mark;
      const { edged: _edged, ...own } = mark;
      const was = mark.merge ?? { type: mark.type, ...(mark.reach && { reach: mark.reach }) };
      return { ...reaching(own, reach), type, merge: { ...was, parts } };
    });
  return { marks: joined(marks), visible: joined(visible) };
}

/** `mark` in its own value's row again: as that row is in `rows` if there is one, else as the first of its places taken out with it was before the merge. */
export function apart(rows: Places, mark: Mark): Mark {
  const all = [...rows.marks, ...rows.visible];
  const { merge: _merge, ...alone } = mark;
  const own = all.find((each) => rowKey(each) === itemKey(mark));
  if (own !== undefined) return { ...reaching(alone, reachesHere(rows, itemKey(mark)) ? "here" : "every"), type: own.type };
  const was = all.find((each) => rowKey(each) === rowKey(mark) && itemKey(each) === itemKey(mark))?.merge;
  return was === undefined ? alone : { ...reaching(alone, was.reach ?? "every"), type: was.type };
}

/**
 * `rows` with the row `row` taken apart: its places each in its value's row again;
 * or the marks a merge put over a stretch gone, which leaves the values under them. Undefined when no merge made it.
 */
export function withSplit({ marks, visible }: Places, row: string): Places | undefined {
  const isIn = (mark: Mark) => rowKey(mark) === row;
  const split = (list: readonly Mark[]) => list.map((mark) => (isIn(mark) ? apart({ marks, visible }, mark) : mark));
  if ([...marks, ...visible].some((mark) => isIn(mark) && mark.merge !== undefined)) return { marks: split(marks), visible: split(visible) };
  const isMerged = (mark: Mark) => mark.merged === true && isIn(mark);
  const made = [...marks, ...visible].filter(isMerged).map(({ merged: _merged, ...mark }): Mark => mark);
  if (made.length === 0) return undefined;
  // Where the whole text is hidden as a value of its own too, the merge's places stay in its row, readable, or an approval would hide them again.
  const isValue = marks.some((mark) => isIn(mark) && !isMerged(mark));
  return { marks: marks.filter((mark) => !isMerged(mark)), visible: [...visible.filter((mark) => !isMerged(mark)), ...(isValue ? made : [])] };
}
