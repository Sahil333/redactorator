// From a document's marks to what a pseudonymised file does with them: removals, deleted and
// boxed as in Redact, and stretches, each written as one stand-in
// (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 5, and D3).
import type { PageChar } from "./document";
import type { PageIndex } from "./geometry";
import type { Mark, TextPiece, TextTarget } from "./marks";
import { keyOf, letterOrDigit } from "./match";
import { typeOrder, type MarkType } from "./markTypes";
import { rangeText } from "./pageText";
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
 * per page and in page order, without the characters at the two ends that are neither a letter
 * nor a digit. `text` is the page's text over those ranges, the parts on two pages joined by one
 * space; `type` that of the mark with the most characters in them.
 */
export interface Stretch {
  readonly ranges: readonly [PageRange, ...PageRange[]];
  readonly type: MarkType;
  readonly key: string;
  readonly text: string;
}

export interface DocumentStretches {
  /** Drawn boxes, text marks of the type Redacted, and text marks with no letter and no digit, in the order of the marks. */
  readonly removals: readonly Mark[];
  /** In the order stand-ins are given in: by the page, then the start, of each one's first range (D1). */
  readonly stretches: readonly Stretch[];
}

const REDACTED: MarkType = "other";

type TextMark = Mark & { readonly target: TextTarget };

const isStretchMark = (mark: Mark): mark is TextMark => mark.target.kind === "text" && mark.type !== REDACTED && keyOf(mark.target.text) !== "";

/**
 * Whether working out the document's stretches needs its page text. A mark's text drops each run
 * of white space and every line end to one space, and drops white space at its two ends, so the
 * characters its range loses at an end can't be counted from its text: every stretch needs it.
 */
export const needsPageText = (marks: readonly Mark[]): boolean => marks.some(isStretchMark);

const shareCharacter = (a: TextPiece, b: TextPiece) => a.page === b.page && a.start < b.end && b.start < a.end;
const touches = (a: TextMark, b: TextMark) => a.target.pieces.some((piece) => b.target.pieces.some((other) => shareCharacter(piece, other)));

/** The marks in groups whose ranges on a page share a character, chains included (rule 2). */
function groups(marks: readonly TextMark[]): TextMark[][] {
  const root = marks.map((_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (root[at] !== at) at = root[at] ?? at;
    return at;
  };
  marks.forEach((mark, index) =>
    marks.slice(0, index).forEach((earlier, at) => {
      if (touches(mark, earlier)) root[find(index)] = find(at);
    }),
  );
  const byRoot = new Map<number, TextMark[]>();
  marks.forEach((mark, index) => byRoot.set(find(index), [...(byRoot.get(find(index)) ?? []), mark]));
  return [...byRoot.values()];
}

/** The pieces' ranges, joined where they share a character, by page and then start. */
function joined(pieces: readonly TextPiece[]): PageRange[] {
  const sorted = [...pieces].sort((a, b) => a.page - b.page || a.start - b.start);
  const ranges: PageRange[] = [];
  for (const { page, start, end } of sorted) {
    const last = ranges.at(-1);
    if (last?.page === page && start < last.end) ranges[ranges.length - 1] = { ...last, end: Math.max(last.end, end) };
    else ranges.push({ page, start, end });
  }
  return ranges;
}

// The test `keyOf` trims a value's ends with (D3).
const isLetterOrDigit = (char: PageChar | undefined) => char !== undefined && letterOrDigit.test(char.c);

/** `ranges` without the characters at their two ends that are neither a letter nor a digit; a range left empty goes. */
function trimmed(ranges: readonly PageRange[], chars: (page: PageIndex) => readonly PageChar[]): PageRange[] {
  const firstKept = ({ page, start, end }: PageRange) => {
    let at = start;
    while (at < end && !isLetterOrDigit(chars(page)[at])) at++;
    return at;
  };
  const lastKept = ({ page, start, end }: PageRange) => {
    let at = end;
    while (at > start && !isLetterOrDigit(chars(page)[at - 1])) at--;
    return at;
  };
  const from = ranges.findIndex((range) => firstKept(range) < range.end);
  const to = ranges.findLastIndex((range) => lastKept(range) > range.start);
  if (from === -1) return [];
  const kept = ranges.slice(from, to + 1);
  return kept.map((range, at) => ({ ...range, start: at === 0 ? firstKept(range) : range.start, end: at === kept.length - 1 ? lastKept(range) : range.end }));
}

const overlap = (piece: TextPiece, range: PageRange) => (piece.page === range.page ? Math.max(0, Math.min(piece.end, range.end) - Math.max(piece.start, range.start)) : 0);

/** The type of the mark with the most characters in `ranges`; on a tie, the type that comes first (rule 4, D4). */
function typeIn(marks: readonly TextMark[], ranges: readonly PageRange[]): MarkType {
  const counted = marks.map((mark) => ({ type: mark.type, count: mark.target.pieces.reduce((sum, piece) => sum + ranges.reduce((inside, range) => inside + overlap(piece, range), 0), 0) }));
  counted.sort((a, b) => b.count - a.count || typeOrder(a.type, b.type));
  return counted[0]?.type ?? REDACTED;
}

/**
 * The document's removals and stretches (rules 1 to 5). `texts` holds the page text of every page
 * a stretch's mark is on. A mark whose letters are not at its offsets would make a stretch of
 * other text, so it fails the whole document.
 */
export function stretchesOf(marks: readonly Mark[], texts: Texts): DocumentStretches | "page-text-missing" | "mark-lost" {
  const removals = marks.filter((mark) => !isStretchMark(mark));
  const kept = marks.filter(isStretchMark);
  const pieces = kept.flatMap((mark) => mark.target.pieces);
  if (pieces.some(({ page }) => !texts.has(page))) return "page-text-missing";
  if (!pieces.every((piece) => readsAt(texts, piece))) return "mark-lost";
  const chars = (page: PageIndex) => texts.get(page)?.chars ?? [];
  const stretches: Stretch[] = [];
  for (const group of groups(kept)) {
    // A mark that reads at its offsets and has a letter or a digit keeps one, so no range is left empty.
    const [first, ...rest] = trimmed(joined(group.flatMap((mark) => mark.target.pieces)), chars);
    if (first === undefined) return "mark-lost";
    const ranges: [PageRange, ...PageRange[]] = [first, ...rest];
    const text = ranges.map(({ page, start, end }) => rangeText({ chars: chars(page) }, start, end)).join(" ");
    stretches.push({ ranges, type: typeIn(group, ranges), key: keyOf(text), text });
  }
  stretches.sort((a, b) => a.ranges[0].page - b.ranges[0].page || a.ranges[0].start - b.ranges[0].start);
  return { removals, stretches };
}
