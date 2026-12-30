// From a document's marks to what a pseudonymised file does with them: removals, deleted and
// boxed as in Redact, and stretches, each written as one stand-in
// (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 5, and D3). Giving stand-ins
// needs each stretch's value only, worked out from the marks wherever one mark covers the whole
// stretch; writing a document needs its exact ranges, trimmed on the page's characters.
import type { PageChar } from "./document";
import type { PageIndex } from "./geometry";
import { mergedKey, mergedText, type Mark, type TextPiece, type TextTarget } from "./marks";
import { kept, keptSpan, keyOf } from "./match";
import { mainSpelling, type OneValue } from "./oneValues";
import { keptText } from "./merges";
import { typeOrder, type MarkType } from "./markTypes";
import { rangeText, rangeTextAs } from "./pageText";
import type { Texts } from "./selection";
import { readsAt } from "./textAnchor";

/** [start, end) of one page's characters. */
export interface PageRange {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
}

/**
 * Text marks whose ranges on a page share a character, chains included, joined into one range
 * per page and in page order, without the characters at the two ends that a key drops
 * (`keptSpan`). `text` is the page's text over those ranges, the parts on two pages joined by one
 * space; `type` that of the mark with the most characters in them.
 */
export interface Stretch {
  readonly ranges: readonly [PageRange, ...PageRange[]];
  readonly type: MarkType;
  readonly key: string;
  readonly text: string;
}

/** What a stretch stands for, which is what a stand-in is given to. */
export type StretchValue = Pick<Stretch, "type" | "key" | "text">;

export interface DocumentStretches {
  /** Drawn boxes, text marks of the type Redacted, and text marks with no letter and no digit, in the order of the marks. */
  readonly removals: readonly Mark[];
  /** In the order stand-ins are given in (D1). */
  readonly stretches: readonly Stretch[];
}

/** The type of a mark that is removed in both modes, and has no stand-in. */
export const REDACTED: MarkType = "other";

type TextMark = Mark & { readonly target: TextTarget };

const isStretchMark = (mark: Mark): mark is TextMark => mark.target.kind === "text" && mark.type !== REDACTED && keyOf(mark.target.text) !== "";

/** Whether a pseudonymised file deletes and boxes `mark`, as Redact does: a drawn box, a text mark of the type Redacted, or one with no letter and no digit. */
export const isRemoval = (mark: Mark): boolean => !isStretchMark(mark);

const shareCharacter = (a: TextPiece, b: TextPiece) => a.page === b.page && a.start < b.end && b.start < a.end;
const touches = (a: TextMark, b: TextMark) => a.target.pieces.some((piece) => b.target.pieces.some((other) => shareCharacter(piece, other)));
const byPlace = (a: TextPiece, b: TextPiece) => a.page - b.page || a.start - b.start;
const firstPiece = (group: readonly TextMark[]) => group.flatMap((mark) => mark.target.pieces).reduce((first, piece) => (byPlace(piece, first) < 0 ? piece : first));

/**
 * The stretch marks in groups whose ranges on a page share a character, chains included (rule
 * 2), by the page, then the start, of each group's first mark (D1), so the order needs no page text.
 */
function groups(marks: readonly Mark[]): TextMark[][] {
  const stretchMarks = marks.filter(isStretchMark);
  const root = stretchMarks.map((_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (root[at] !== at) at = root[at] ?? at;
    return at;
  };
  stretchMarks.forEach((mark, index) =>
    stretchMarks.slice(0, index).forEach((earlier, at) => {
      if (touches(mark, earlier)) root[find(index)] = find(at);
    }),
  );
  const byRoot = new Map<number, TextMark[]>();
  stretchMarks.forEach((mark, index) => byRoot.set(find(index), [...(byRoot.get(find(index)) ?? []), mark]));
  return [...byRoot.values()].sort((a, b) => byPlace(firstPiece(a), firstPiece(b)));
}

const within = (piece: TextPiece, own: TextPiece) => piece.page === own.page && own.start <= piece.start && piece.end <= own.end;

/** The mark of `group` whose ranges hold every other mark's: one mark alone, or cases A and B. Undefined when two marks partly overlap. */
const coverOf = (group: readonly TextMark[]) =>
  group.find((mark) => group.every((other) => other.target.pieces.every((piece) => mark.target.pieces.some((own) => within(piece, own)))));

/** Whether working out the values of the document's stretches needs its page text: only when two marks partly overlap (cases C, D and E). */
export const needsPageText = (marks: readonly Mark[]): boolean => groups(marks).some((group) => coverOf(group) === undefined);

/**
 * A covered group's value, from its marks alone (rule 3): the covering mark's text without its
 * end characters. The marks with the most characters in the stretch are those whose text keeps
 * the same; their type is the first of them in the order of D4 (rule 4).
 */
function valueOf(cover: TextMark, group: readonly TextMark[]): StretchValue {
  const text = keptText(cover.target.text);
  const [type = cover.type] = group
    .filter((mark) => keptText(mark.target.text) === text)
    .map((mark) => mark.type)
    .sort(typeOrder);
  return { type, key: keyOf(text), text };
}

/** The pieces' ranges, joined where they share a character, by page and then start. */
function joined(pieces: readonly TextPiece[]): PageRange[] {
  const ranges: PageRange[] = [];
  for (const { page, start, end } of [...pieces].sort(byPlace)) {
    const last = ranges.at(-1);
    if (last?.page === page && start < last.end) ranges[ranges.length - 1] = { ...last, end: Math.max(last.end, end) };
    else ranges.push({ page, start, end });
  }
  return ranges;
}

/**
 * `ranges` without the characters at their two ends that a key drops, read on the page; a range
 * left empty goes. Two ranges are read with a space between them, as the parts of a mark's text are.
 */
function trimmed(ranges: readonly PageRange[], chars: (page: PageIndex) => readonly PageChar[]): PageRange[] {
  const places = ranges.flatMap((range, index) => [
    ...(index === 0 ? [] : [{ range: undefined, offset: 0, c: " " }]),
    ...Array.from({ length: range.end - range.start }, (_, at) => ({ range, offset: range.start + at, c: chars(range.page)[range.start + at]?.c ?? "\n" })),
  ]);
  const { start, end } = keptSpan(places.map(({ c }) => c));
  const kept = places.slice(start, end);
  return ranges.flatMap((range) => {
    const offsets = kept.filter((place) => place.range === range).map(({ offset }) => offset);
    const [first] = offsets;
    const last = offsets.at(-1);
    return first === undefined || last === undefined ? [] : [{ ...range, start: first, end: last + 1 }];
  });
}

const overlap = (piece: PageRange, range: PageRange) => (piece.page === range.page ? Math.max(0, Math.min(piece.end, range.end) - Math.max(piece.start, range.start)) : 0);

/** The type of the mark with the most characters in `ranges`; on a tie, the type that comes first (rule 4, D4). */
export function typeIn(marks: readonly { readonly type: MarkType; readonly pieces: readonly PageRange[] }[], ranges: readonly PageRange[]): MarkType {
  const counted = marks.map((mark) => ({ type: mark.type, count: mark.pieces.reduce((sum, piece) => sum + ranges.reduce((inside, range) => inside + overlap(piece, range), 0), 0) }));
  counted.sort((a, b) => b.count - a.count || typeOrder(a.type, b.type));
  return counted[0]?.type ?? REDACTED;
}

/** `value`, which the marks `group` make, as the merged one its place is a part of, which has a stand-in of its own (docs/designs/phased-workbench.md, section 5); else itself. */
function asMerged<T extends StretchValue>(group: readonly TextMark[], value: T): T {
  const parts = group.find(({ merge, target }) => merge !== undefined && keptText(target.text) === value.text)?.merge?.parts;
  return parts === undefined ? value : { ...value, key: mergedKey(parts), text: mergedText(parts) };
}

/**
 * The value of each stretch the marks make, in the order stand-ins are given in (D1), from the
 * marks alone: undefined for a stretch of marks that partly overlap, whose value is read on the page.
 * One of a one value merge of `oneValues` is its main spelling.
 */
export function markedValues(marks: readonly Mark[], oneValues: readonly OneValue[]): (StretchValue | undefined)[] {
  return groups(marks).map((group) => {
    const cover = coverOf(group);
    return cover && mainSpelling(oneValues, asMerged(group, valueOf(cover, group)));
  });
}

/**
 * A group's stretch read on the page. A mark whose letters are not at its offsets would make a
 * stretch of other text, so it fails the whole document.
 */
function onPage(group: readonly TextMark[], texts: Texts): Stretch | "page-text-missing" | "mark-lost" {
  const pieces = group.flatMap((mark) => mark.target.pieces);
  if (pieces.some(({ page }) => !texts.has(page))) return "page-text-missing";
  if (!pieces.every((piece) => readsAt(texts, piece))) return "mark-lost";
  const chars = (page: PageIndex) => texts.get(page)?.chars ?? [];
  // A mark that reads at its offsets and has a letter or a digit keeps one, so no range is left empty.
  const [first, ...rest] = trimmed(joined(pieces), chars);
  if (first === undefined) return "mark-lost";
  const ranges: [PageRange, ...PageRange[]] = [first, ...rest];
  // Where the page can be read two ways, the stretch reads as the mark that covers it does, whose value has the stand-in.
  const cover = coverOf(group);
  const text = ranges
    .map(({ page, start, end }) => {
      const on = texts.get(page) ?? { chars: [] };
      return cover === undefined ? rangeText(on, start, end) : rangeTextAs(on, start, end, keyOf(cover.target.text));
    })
    .join(" ");
  return { ranges, type: typeIn(group.map(({ type, target }) => ({ type, pieces: target.pieces })), ranges), key: keyOf(text), text };
}

/**
 * The values stand-ins are given to, in the order of D1 (rules 2 to 5). A stretch one mark covers
 * is worked out from the marks; one of marks that partly overlap is read on the page, from `texts`,
 * which then must hold every page its marks are on. One of a one value merge of `oneValues` is its main spelling.
 */
export function stretchValues(marks: readonly Mark[], oneValues: readonly OneValue[], texts: Texts): StretchValue[] | "page-text-missing" | "mark-lost" {
  const values: StretchValue[] = [];
  for (const group of groups(marks)) {
    const cover = coverOf(group);
    const value = cover === undefined ? onPage(group, texts) : valueOf(cover, group);
    if (typeof value === "string") return value;
    values.push(mainSpelling(oneValues, asMerged(group, { type: value.type, key: value.key, text: value.text })));
  }
  return values;
}

/** A stretch, and the key of its own text, which a merge gives it another of. */
interface Written {
  readonly stretch: Stretch;
  readonly keys: readonly string[];
}

/**
 * `stretches`, in page order, with different values of one merge that stand side by side as one
 * stretch over them all: nothing but spaces and signs stands between them, so one stand-in is written for them.
 */
function sideBySide(stretches: readonly Written[], texts: Texts): Stretch[] {
  const joined: Written[] = [];
  for (const now of stretches) {
    const { stretch } = now;
    const [own = ""] = now.keys;
    const last = joined.at(-1);
    const [from, to] = [last?.stretch.ranges.at(-1), stretch.ranges[0]];
    const isNext = last !== undefined && last.stretch.key === stretch.key && last.stretch.type === stretch.type && stretch.key !== own && !last.keys.includes(own);
    if (last === undefined || from === undefined || !isNext || from.page !== to.page || (texts.get(from.page)?.chars.slice(from.end, to.start) ?? []).some(({ c }) => kept(c))) {
      joined.push(now);
      continue;
    }
    const [first, ...rest] = [...last.stretch.ranges.slice(0, -1), { page: from.page, start: from.start, end: to.end }, ...stretch.ranges.slice(1)];
    joined[joined.length - 1] = { stretch: { ...last.stretch, ranges: [first ?? from, ...rest] }, keys: [...last.keys, own] };
  }
  return joined.map(({ stretch }) => stretch);
}

/**
 * The document's removals and stretches with their exact ranges (rules 1 to 5), for the document
 * being written. `texts` holds the page text of every page a stretch's mark is on. Each place of a one value merge
 * is a stretch of its own, also beside another, and reads as the main spelling.
 */
export function stretchesOf(marks: readonly Mark[], oneValues: readonly OneValue[], texts: Texts): DocumentStretches | "page-text-missing" | "mark-lost" {
  const stretches: Written[] = [];
  for (const group of groups(marks)) {
    const stretch = onPage(group, texts);
    if (typeof stretch === "string") return stretch;
    stretches.push({ stretch: asMerged(group, stretch), keys: [stretch.key] });
  }
  return { removals: marks.filter(isRemoval), stretches: sideBySide(stretches, texts).map((stretch) => mainSpelling(oneValues, stretch)) };
}
