// Merging (docs/designs/phased-workbench.md, section 5): what the picked places allow, the two ways
// to merge them, taking a merge apart, and what a merged value is called. Pure functions over a
// document's places. With the text between, one mark stands over the stretch and wherever the same
// text stands; only the values, the places picked say they are one row (`Mark.merge`), and none moves.
import type { FindingPlace } from "./findings";
import { isPageIndex } from "./geometry";
import { itemKey, markKey, markName, rowKey, type Mark, type MarkSource, type MergePart, type TextTarget } from "./marks";
import type { MarkType } from "./markTypes";
import { kept, keptSpan, type KeyPlaces } from "./match";
import { withMarkedAgain } from "./removals";
import { isPickedAt, nextPlaceId, reachesHere, reaching, withoutAsking, type Places, type RowReach } from "./places";
import { textTarget, type Texts } from "./selection";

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

/** What a merged row says made it: "one", a one value merge (`oneValues.ts`); "plain", where nothing stood between the values, so that both other ways gave the same. */
export type MergeKind = MergeHow | "one" | "plain";

/** Which merge made the row whose places are `marks`; undefined when none did. A one value merge is not said by its places. */
export function mergeKindOf(marks: readonly Pick<Mark, "merge" | "merged" | "plain">[]): Exclude<MergeKind, "one"> | undefined {
  if (marks.some(({ merge }) => merge !== undefined)) return "values";
  const whole = marks.filter(({ merged }) => merged === true);
  if (whole.length === 0) return undefined;
  return whole.every(({ plain }) => plain === true) ? "plain" : "between";
}

/** What the picked places allow: nothing yet, `one` when they are all of one row; or the ways to merge them. */
export type MergeWays = "few" | "one" | readonly [MergeHow, ...MergeHow[]];

/** Whether nothing stands between the places that allow `ways`: with one way, the whole stretch, both would give the same. */
export const isPlainMerge = (ways: MergeWays): boolean => typeof ways !== "string" && ways.length === 1 && ways[0] === "between";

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
  const chars = stretch && charsOf(stretch.page);
  if (stretch === undefined) return ["values"];
  const pieces = picked.flatMap((each) => each.pieces);
  /** Whether a letter or digit of the stretch is in none of `held`; while the page is not read, whether any of it is. */
  const isLeft = (held: readonly FindingPlace[]) => {
    const isOut = (at: number) => !held.some(({ start, end }) => start <= at && at < end);
    return chars === undefined ? isOut(stretch.start) || isOut(stretch.end - 1) : chars.slice(stretch.start, stretch.end).some((c, at) => kept(c) && isOut(stretch.start + at));
  };
  if (pieces.some((piece) => !isLeft([piece]))) return ["values"];
  return chars === undefined || isLeft(pieces) ? ["between", "values"] : ["between"];
}

/** What a row gives the places that join it; a merge with no row yet, what the first value picked gives its marks. */
export interface MergedAs {
  readonly type: MarkType;
  readonly source: MarkSource | undefined;
  readonly reach: RowReach;
  /** Nothing stands between the values merged. */
  readonly plain?: true;
}

/** The mark of `list` that reads as `key` at a place, a sign at its end aside, if one does. */
const holding = (list: readonly Mark[], key: string, { page, start, end }: FindingPlace): Mark | undefined =>
  list.find((mark) => markKey(mark) === key && mark.target.kind === "text" && mark.target.pieces.some((piece) => piece.page === page && ((piece.start <= start && end <= piece.end) || (start <= piece.start && piece.end <= end))));

const wholeAt = (id: Mark["id"], target: TextTarget, { type, source, reach, plain }: MergedAs): Mark => ({ id, type, linkId: "", isNew: false, target, merged: true, ...(plain && { plain }), ...(source !== undefined && { source }), ...(reach === "here" && { reach }) });

/**
 * `rows` with a merged mark at every place where the text `key` stands and no mark of it does, in the row `as` tells of; in
 * a row that reaches only here those are left visible. A place left visible already stays so, and one that a merge
 * has a value of is none (`isPickedAt`).
 */
export function withWholes({ marks, visible }: Places, key: string, as: MergedAs, pages: Texts, others: KeyPlaces): Places {
  let id = nextPlaceId({ marks, visible });
  const hidden = [...marks];
  const left = [...visible];
  for (const place of others(key).flatMap(({ page, start, end }) => (isPageIndex(page) ? [{ page, start, end }] : []))) {
    const isHeld = holding([...hidden, ...left], key, place) !== undefined || isPickedAt([...hidden, ...left], place);
    const target = textTarget(pages, [{ ...place, key }]);
    if (!isHeld && typeof target !== "string") (as.reach === "every" ? hidden : left).push(wholeAt(id++, target, as));
  }
  return { marks: hidden, visible: left };
}

/**
 * `rows` with a merged mark over `stretch`, and at every other place where its whole text stands (`withWholes`). A mark of
 * that text that stands already is as good, and in a row that reaches every place those left visible, or removed, are hidden too. `asOf`: what the row of the whole text is like. Undefined when the stretch has no letters on `pages`.
 */
export function withStretch(before: Places, stretch: FindingPlace, asOf: (key: string) => MergedAs, pages: Texts, others: KeyPlaces): { readonly rows: Places; readonly mark: Mark["id"] } | undefined {
  const target = textTarget(pages, [stretch]);
  const key = typeof target === "string" ? undefined : markKey({ target });
  if (typeof target === "string" || key === undefined) return undefined;
  const as = asOf(key);
  const rows = withMarkedAgain(before, new Set([key]), as.reach);
  const first = holding(rows.marks, key, stretch) ?? wholeAt(nextPlaceId(rows), target, as);
  const marks = rows.marks.includes(first) ? rows.marks : [...rows.marks, first];
  const isTaken = (mark: Mark) => markKey(mark) === key && (as.reach === "every" || (mark.target.kind === "text" && holding([first], key, mark.target.pieces[0]) !== undefined));
  const taken = rows.visible.filter((mark) => isTaken(mark) && holding([first], key, mark.target.kind === "text" ? mark.target.pieces[0] : stretch) === undefined).map(withoutAsking);
  const whole = withWholes({ marks: [...marks, ...taken], visible: rows.visible.filter((mark) => !isTaken(mark)) }, key, as, pages, others);
  // Those that were removed had a type of their own.
  const inRow = (list: readonly Mark[]) => list.map((mark) => (rowKey(mark) === key ? { ...reaching(mark, as.reach), type: as.type } : mark));
  return { rows: { marks: inRow(whole.marks), visible: inRow(whole.visible) }, mark: first.id };
}

/** The merge of the row `mark` is in, a place where its whole text stands included. */
const mergeAt = (all: readonly Mark[], mark: Mark) => mark.merge ?? all.find((each) => each.merge !== undefined && rowKey(each) === rowKey(mark))?.merge;

/** The values of the places `ids`, in that order, each named once: a place in a merged row brings the values of that row, which stay in its order. */
export function partsOf({ marks, visible }: Places, ids: readonly Mark["id"][]): MergePart[] {
  const all = [...marks, ...visible];
  const byId = new Map(all.map((mark) => [mark.id, mark]));
  const picked = ids.flatMap((id) => byId.get(id) ?? []);
  const brought = new Set(picked.flatMap((mark) => mergeAt(all, mark)?.parts.map(({ key }) => key) ?? []));
  const parts = picked.flatMap((mark) => mergeAt(all, mark)?.parts ?? (brought.has(itemKey(mark)) ? [] : [{ key: itemKey(mark), text: keptText(markName(mark)) }]));
  return parts.filter(({ key }, index) => parts.findIndex((part) => part.key === key) === index);
}

/**
 * `rows` with the places `ids` as one row of the values `parts`, like `as`; a place in a merged row brings that
 * whole row, of which the places where its whole text stands stay a value of their own. No place moves, no tick
 * changes, and the other places of the values stay in the rows they were in.
 */
export function withPlacesMerged({ marks, visible }: Places, ids: readonly Mark["id"][], parts: readonly MergePart[], { type, reach }: Pick<MergedAs, "type" | "reach">): Places {
  const picked = new Set(ids);
  const all = [...marks, ...visible];
  const brought = new Set(all.flatMap((mark) => (picked.has(mark.id) && mergeAt(all, mark) !== undefined ? [rowKey(mark)] : [])));
  const joined = (list: readonly Mark[]) =>
    list.map((mark): Mark => {
      if (!picked.has(mark.id) && !brought.has(rowKey(mark))) return mark;
      const { edged: _edged, merged, ...own } = mark;
      if (brought.has(rowKey(mark)) && mark.merge === undefined) return merged === true ? own : mark;
      const was = mark.merge ?? { type: mark.type, ...(mark.reach && { reach: mark.reach }) };
      return { ...reaching(own, reach), type, ...(merged === true && { merged }), merge: { ...was, parts } };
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
 * `rows` with the row `row` taken apart: its places each in its value's row again, and the marks a merge put over a
 * stretch, or wherever its whole text stands, gone, which leaves the values under them. Undefined when no merge made it.
 */
export function withSplit({ marks, visible }: Places, row: string): Places | undefined {
  const isIn = (mark: Mark) => rowKey(mark) === row;
  const isWhole = (mark: Mark) => mark.merged === true && mark.merge === undefined && isIn(mark);
  const all = [...marks, ...visible];
  if (!all.some((mark) => isIn(mark) && (mark.merge !== undefined || isWhole(mark)))) return undefined;
  const split = (list: readonly Mark[]) => list.filter((mark) => !isWhole(mark)).map((mark) => (isIn(mark) ? apart({ marks, visible }, mark) : mark));
  // Where the whole text is hidden as a value of its own too, the merge's places stay in its row, readable, or an approval would hide them again.
  const isValue = marks.some((mark) => isIn(mark) && mark.merge === undefined && !isWhole(mark));
  const left = isValue ? all.filter(isWhole).map(({ merged: _merged, ...mark }): Mark => mark) : [];
  return { marks: split(marks), visible: [...split(visible), ...left] };
}
