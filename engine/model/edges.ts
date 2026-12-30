// The characters of a page as a value's edges move over them: where a text ends, or starts, when
// read from one edge (`rowEdges.ts`). And an earlier build's moves, stored with a findings review as
// the text each moved an edge over, as `normalise` reads it (docs/designs/auto-mode-polish.md,
// "Piece 1: the model of an edge move"): each applies where its text lies just beyond (adds) or just
// inside (removes) that edge; a place a move does not fit keeps its span.
import type { PageText } from "./document";
import type { EdgeMove, FindingPlace } from "./findings";
import { isPageIndex, type PageIndex } from "./geometry";
import { isJoiner, kept, letterOrDigit, normalise } from "./match";
import { secondReading, workerChars, type SecondReading } from "./pageText";
import type { TextView } from "./textView";

/** The page's characters, as the detection worker read them, their normalised view, and where each character's part of the view starts. */
export interface EdgePage {
  readonly chars: readonly string[];
  readonly view: TextView;
  /** For each character index, and for the end, the first position of the view that comes from it or a later character. */
  readonly at: readonly number[];
}

// A review resolves its findings again at every change, so each page is read into its view once.
const read = new WeakMap<readonly string[], EdgePage>();

export function edgePage(chars: readonly string[]): EdgePage {
  const known = read.get(chars);
  if (known !== undefined) return known;
  const view = normalise(chars);
  const at: number[] = [];
  let position = 0;
  for (let index = 0; index <= chars.length; index++) {
    while (position < view.from.length && (view.from[position] ?? 0) < index) position++;
    at.push(position);
  }
  const page = { chars, view, at };
  read.set(chars, page);
  return page;
}

/** Where the view starts at character `index`. */
const viewAt = ({ at, view }: EdgePage, index: number): number => at[index] ?? view.text.length;

/** The character that starts at view position `position`; undefined when the position falls inside a character's units. */
function charStarting(page: EdgePage, position: number): number | undefined {
  const index = page.view.from[position];
  return index !== undefined && viewAt(page, index) === position ? index : undefined;
}

/** The end of the character that ends at view position `position`; undefined when the position falls inside a character's units. */
function charEnding(page: EdgePage, position: number): number | undefined {
  const last = page.view.from[position - 1];
  return last !== undefined && viewAt(page, last + 1) === position ? last + 1 : undefined;
}

const blank = ({ chars }: EdgePage, index: number): boolean => isJoiner(chars[index] ?? "");

/** Whether the view from `start` to `end` holds a letter or a digit, so the span still has a key. */
const keeps = ({ view }: EdgePage, start: number, end: number): boolean => letterOrDigit.test(view.text.slice(start, end));

/** The span with its start moved out over `text`, where `text` ends just where the span starts. */
function addedAtStart(page: EdgePage, span: FindingPlace, text: string): FindingPlace | undefined {
  const from = viewAt(page, span.start);
  const position = from - text.length;
  const start = position >= 0 && page.view.text.slice(position, from) === text ? charStarting(page, position) : undefined;
  return start === undefined ? undefined : { ...span, start };
}

/** The span with its end moved out over `text`, where `text` starts just where the span ends. */
function addedAtEnd(page: EdgePage, span: FindingPlace, text: string): FindingPlace | undefined {
  const to = viewAt(page, span.end);
  const position = to + text.length;
  const end = page.view.text.slice(to, position) === text ? charEnding(page, position) : undefined;
  return end === undefined ? undefined : { ...span, end };
}

/** The span without `text` at its start, its start then on a letter or digit; undefined where it does not start with `text` or nothing would be left. */
function removedAtStart(page: EdgePage, span: FindingPlace, text: string): FindingPlace | undefined {
  const from = viewAt(page, span.start);
  const to = viewAt(page, span.end);
  const position = from + text.length;
  let start = position < to && page.view.text.slice(from, position) === text ? charStarting(page, position) : undefined;
  if (start === undefined) return undefined;
  while (start < span.end && blank(page, start)) start++;
  return keeps(page, viewAt(page, start), to) ? { ...span, start } : undefined;
}

/** The span without `text` at its end, its end then after a letter or digit; undefined where it does not end with `text` or nothing would be left. */
function removedAtEnd(page: EdgePage, span: FindingPlace, text: string): FindingPlace | undefined {
  const from = viewAt(page, span.start);
  const to = viewAt(page, span.end);
  const position = to - text.length;
  let end = position > from && page.view.text.slice(position, to) === text ? charEnding(page, position) : undefined;
  if (end === undefined) return undefined;
  while (end > span.start && blank(page, end - 1)) end--;
  return keeps(page, from, viewAt(page, end)) ? { ...span, end } : undefined;
}

/** `span` with `move` applied, or undefined where its text is not next to that edge of the span. */
function applied(page: EdgePage, span: FindingPlace, move: EdgeMove): FindingPlace | undefined {
  if ("adds" in move) return move.edge === "start" ? addedAtStart(page, span, move.adds) : addedAtEnd(page, span, move.adds);
  return move.edge === "start" ? removedAtStart(page, span, move.removes) : removedAtEnd(page, span, move.removes);
}

/** What a place marks: the place as found with `moves` applied in order, each where it fits. */
export const spanOf = (page: EdgePage, place: FindingPlace, moves: readonly EdgeMove[]): FindingPlace =>
  moves.reduce((span, move) => applied(page, span, move) ?? span, place);

/**
 * The range [start, end) of the page without the spaces at its ends; undefined when it runs out of the page or
 * holds no letter or digit.
 */
export function trimmedRange({ chars }: EdgePage, start: number, end: number): { readonly start: number; readonly end: number } | undefined {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > chars.length) return undefined;
  const isSpace = (index: number) => (chars[index] ?? "").trim() === "";
  let [from, to] = [start, end];
  while (from < to && isSpace(from)) from++;
  while (to > from && isSpace(to - 1)) to--;
  return chars.slice(from, to).some(kept) ? { start: from, end: to } : undefined;
}

/** Where the text `key`, in the normalised form, ends when it starts at character `start` of the page; undefined where it does not stand there. */
export function endReading(page: EdgePage, start: number, key: string): number | undefined {
  const from = viewAt(page, start);
  const position = from + key.length;
  return page.view.text.slice(from, position) === key ? charEnding(page, position) : undefined;
}

/** Where the text `key`, in the normalised form, starts when it ends before character `end` of the page; undefined where it does not stand there. */
export function startReading(page: EdgePage, end: number, key: string): number | undefined {
  const to = viewAt(page, end);
  const position = to - key.length;
  return position >= 0 && page.view.text.slice(position, to) === key ? charStarting(page, position) : undefined;
}

/** A document's pages as the detection worker read them, one page each, and the second reading of each that has one. */
export const searchedPages = (texts: readonly PageText[]): { readonly index: PageIndex; readonly chars: readonly string[]; readonly second?: SecondReading }[] =>
  texts.flatMap((text, index) => {
    const second = secondReading(text);
    return isPageIndex(index) ? [{ index, chars: workerChars(text), ...(second && { second }) }] : [];
  });

/** The characters of a document's pages, by page, where moved edges and merges are worked out. */
export type PageChars = Pick<ReadonlyMap<PageIndex, readonly string[]>, "get">;

const charsOf = new WeakMap<readonly PageText[], PageChars>();

/** The pages of `texts` as the detection worker read them, each made once, as it is first asked for. */
export function pageChars(texts: readonly PageText[]): PageChars {
  const known = charsOf.get(texts);
  if (known !== undefined) return known;
  const made = new Map<PageIndex, readonly string[]>();
  const pages: PageChars = {
    get(page) {
      const text = texts[page];
      const chars = made.get(page) ?? (text && workerChars(text));
      if (chars !== undefined) made.set(page, chars);
      return chars;
    },
  };
  charsOf.set(texts, pages);
  return pages;
}
