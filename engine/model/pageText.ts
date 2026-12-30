// Pure functions over a page's text model, shared by the UI and the worker so a
// text mark is boxed the same way on screen and in the file.
import type { PageChar, PageText } from "./document";
import { isPageIndex, type Box, type PageIndex } from "./geometry";
import { keyOf, placesFinder, plainKey, type Found, type KeyPlaces } from "./match";

const min = <T extends number>(a: T, b: T): T => (a < b ? a : b);
const max = <T extends number>(a: T, b: T): T => (a > b ? a : b);

const union = (a: Box, b: Box): Box => ({
  x0: min(a.x0, b.x0),
  y0: min(a.y0, b.y0),
  x1: max(a.x1, b.x1),
  y1: max(a.y1, b.y1),
});

/** The smallest box around all of `boxes`. */
export const bounds = ([first, ...rest]: readonly [Box, ...Box[]]): Box => rest.reduce(union, first);

/** Whether two boxes overlap across: they share part of a column. */
export const sharesColumns = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1;

/**
 * Puts text blocks, or the lines in a block, in reading order. Each item goes before the
 * first item already placed that shares its columns and starts below it, or else at the
 * end. So a running header that MuPDF lists after the body moves to the top, and
 * side-by-side columns keep MuPDF's order.
 */
export function readingOrder<T extends { readonly box: Box }>(items: readonly T[]): T[] {
  const placed: T[] = [];
  for (const item of items) {
    const below = placed.findIndex((other) => sharesColumns(item.box, other.box) && item.box.y0 < other.box.y0);
    placed.splice(below === -1 ? placed.length : below, 0, item);
  }
  return placed;
}

/** One box per line for the characters in [start, end). */
export function rangeBoxes(text: PageText, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  const wraps = new Set(text.wraps?.filter((at) => start < at && at < end));
  let line: Box | undefined;
  for (const [index, char] of text.chars.slice(start, end).entries()) {
    if (line !== undefined && (char.box === undefined || wraps.has(start + index))) {
      boxes.push(line);
      line = undefined;
    }
    if (char.box !== undefined) line = line === undefined ? char.box : union(line, char.box);
  }
  if (line !== undefined) boxes.push(line);
  return boxes;
}

/** The characters in [start, end), with each line or block end and any run of whitespace read as one space. */
export const rangeText = (text: PageText, start: number, end: number): string =>
  text.chars
    .slice(start, end)
    .map((char) => (char.box === undefined ? " " : char.c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Each way the characters in [start, end) read: as `rangeText` reads them, and where one of the page's `gaps` stands among
 * them, with each such gap as a space too.
 */
export function readings(text: PageText, start: number, end: number): readonly [string, string?] {
  const own = rangeText(text, start, end);
  const inside = text.gaps?.filter((at) => start < at && at < end) ?? [];
  return inside.length === 0 ? [own] : [own, [start, ...inside].map((from, index) => rangeText(text, from, inside[index] ?? end)).join(" ")];
}

/** The characters in [start, end) in the reading that reads as the value `key`, else as `rangeText` reads them. */
export function rangeTextAs(text: PageText, start: number, end: number, key: string): string {
  const [own, spaced] = readings(text, start, end);
  return spaced !== undefined && keyOf(spaced) === plainKey(key) ? spaced : own;
}

export const contains = (box: Box, x: number, y: number) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;

/** The offset of the character under (x, y), or else the nearest one. Undefined on a page with no text. */
export function charAt(text: PageText, x: number, y: number): number | undefined {
  let nearest: number | undefined;
  let nearestDistance = Infinity;
  for (const [offset, char] of text.chars.entries()) {
    if (char.box === undefined) continue;
    if (contains(char.box, x, y)) return offset;
    const dx = Math.max(char.box.x0 - x, 0, x - char.box.x1);
    const dy = Math.max(char.box.y0 - y, 0, y - char.box.y1);
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = offset;
      nearestDistance = distance;
    }
  }
  return nearest;
}

const isWordChar = (text: PageText, offset: number): boolean => {
  const char = text.chars[offset];
  return char?.box !== undefined && char.c.trim() !== "";
};

/** The [start, end) of the word around `offset`, or undefined when it is not on a word. */
export function wordAt(text: PageText, offset: number): readonly [number, number] | undefined {
  if (!isWordChar(text, offset)) return undefined;
  let start = offset;
  let end = offset + 1;
  while (isWordChar(text, start - 1)) start--;
  while (isWordChar(text, end)) end++;
  return [start, end];
}

/** A document's page texts by page. */
export const textsByPage = (texts: readonly PageText[]): ReadonlyMap<PageIndex, PageText> =>
  new Map(texts.flatMap((text, index) => (isPageIndex(index) ? [[index, text] as const] : [])));

/**
 * A page's characters as the detection worker takes them: one per `PageText.chars` entry, in
 * order, so a hit's indexes are the page's own; "\n" where the character has no box, else its
 * `c`. The worker reads a hit's `text` with `rangeText`, which reads a boxless character as a
 * space, so it equals `rangeText` over the stored page, the test a stored hit must pass later.
 */
export const workerChars = ({ chars }: PageText): string[] => chars.map(({ c, box }) => (box === undefined ? "\n" : c));

/** A page's characters as the approval's search reads them: each character's own `c`, one per `PageText.chars` entry. */
export const searchChars = ({ chars }: PageText): string[] => chars.map(({ c }) => c);

/**
 * A page read a second time, with a space at each of its `gaps` (docs/designs/text-documents.md, section 3, "Two readings"),
 * and for each character of that reading the entry of the page it is, or for an added space the entry after it.
 */
export interface SecondReading {
  readonly text: PageText;
  readonly entries: readonly number[];
}

/** The page's second reading; undefined when it has no gaps, so that both would be the same. */
export function secondReading({ chars, gaps = [] }: PageText): SecondReading | undefined {
  if (gaps.length === 0) return undefined;
  const isGap = new Set(gaps);
  const read: PageChar[] = [];
  const entries: number[] = [];
  chars.forEach((char, entry) => {
    if (isGap.has(entry) && char.box !== undefined) {
      read.push({ c: " ", box: char.box });
      entries.push(entry);
    }
    read.push(char);
    entries.push(entry);
  });
  return { text: { chars: read }, entries };
}

/** What [start, end) of a second reading is of the page's own entries, the added spaces at its ends left out; undefined when nothing else is in it. */
export function ownEntries({ entries }: SecondReading, start: number, end: number): { readonly start: number; readonly end: number } | undefined {
  const isAdded = (index: number) => entries[index] === entries[index + 1];
  let [from, to] = [start, end];
  while (from < to && isAdded(from)) from++;
  while (to > from && isAdded(to - 1)) to--;
  const [first, last] = [entries[from], entries[to - 1]];
  return from === to || first === undefined || last === undefined ? undefined : { start: first, end: last + 1 };
}

/** A place on a page. */
type OnPage = Omit<Found, "key">;

/**
 * The places of one value that only the second reading of its page finds, as places of the page's own entries. `second`:
 * where it was found in the second readings; `first`: where the pages as they are have it.
 */
export const onlyInSecond = <T extends OnPage>(pages: readonly (SecondReading | undefined)[], first: readonly OnPage[], second: readonly T[]): T[] =>
  second.flatMap((place) => {
    const reading = pages[place.page];
    const own = reading && ownEntries(reading, place.start, place.end);
    if (own === undefined || first.some(({ page, start, end }) => page === place.page && start < own.end && own.start < end)) return [];
    return [{ ...place, ...own }];
  });

/** Where each value stands in a document, by the rules of spreading (`placesFinder`), in either reading of a page that has two. */
export function textPlaces(texts: readonly PageText[]): KeyPlaces {
  const first = placesFinder(texts, searchChars);
  const readTwice = texts.map(secondReading);
  if (!readTwice.some((page) => page !== undefined)) return first;
  const second = placesFinder(readTwice, (page) => (page === undefined ? [] : searchChars(page.text)));
  const found = new Map<string, ReturnType<KeyPlaces>>();
  return (key) => {
    const places = found.get(key) ?? [...first(key), ...onlyInSecond(readTwice, first(key), second(key))].toSorted((a, b) => a.page - b.page || a.start - b.start);
    found.set(key, places);
    return places;
  };
}
