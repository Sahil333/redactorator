// How a hidden value is found again in other text. Two spellings match when they differ only
// in case, in spaces and line ends, or in the spaces, dashes and dots inside a number. A match
// sits on word boundaries, so "Roe" never matches inside "Monroe", and never crosses pages; but a
// value selected by hand from inside a word matches inside words at the end cut there.
import { charRange, mapText, type TextView } from "./textView";

const isSpace = (c: string) => c.trim() === "";
// What can sit between the groups of a number written as 1234 5678, 1234-5678 or 12.34.56.
const joinerMarks = "\\-.\\u2010-\\u2015\\u2212";
const isJoinerMark = new RegExp(`^[${joinerMarks}]$`);
/** Whether `c` is a joiner: white space, line ends included, or one of the marks above. */
export const isJoiner = (c: string) => isSpace(c) || isJoinerMark.test(c);

/** The joiners as a regular expression's character class: white space and the marks above. */
export const joinerClass = `[\\s${joinerMarks}]`;

const isDigit = (c: string | undefined) => c !== undefined && /^\p{Nd}$/u.test(c);
/** Whether `c` is a character of a word: a letter or digit, with the vowel signs or accents a text document's entry has after it, or a sign alone. */
const isWordUnit = (c: string | undefined) => c !== undefined && /^(?:[\p{L}\p{N}]\p{M}*|\p{M})$/u.test(c);

/** Where the run of joiners starting at `start` ends; `start` itself when there is none there. */
function runEnd(chars: readonly string[], start: number): number {
  let end = start;
  while (end < chars.length && isJoiner(chars[end] ?? "")) end++;
  return end;
}

/**
 * What the joiners in [start, end) read as, each with the index it came from: nothing between
 * two digits on one line, so every way of grouping a number reads the same; else their dashes
 * and dots, with each run of spaces as one space. A line end keeps numbers apart, as in a
 * column of figures.
 */
function joinerUnits(chars: readonly string[], start: number, end: number): [string, number][] {
  const inNumber = isDigit(chars[start - 1]) && isDigit(chars[end]) && !chars.slice(start, end).includes("\n");
  if (inNumber) return [];
  const units: [string, number][] = [];
  for (let at = start; at < end; at++) {
    const c = chars[at] ?? "";
    if (!isSpace(c)) units.push([c, at]);
    else if (units.at(-1)?.[0] !== " ") units.push([" ", at]);
  }
  return units;
}

/** Folds case and compatibility forms (a ligature reads as its letters), and collapses spacing. */
export const normalise = (chars: readonly string[]): TextView =>
  mapText((put) => {
    let index = 0;
    while (index < chars.length) {
      const end = runEnd(chars, index);
      if (end === index) {
        put((chars[index] ?? "").normalize("NFKC").toLowerCase(), index);
        index++;
      } else {
        for (const [unit, at] of joinerUnits(chars, index, end)) put(unit, at);
        index = end;
      }
    }
  });

const lettersAndDigits = "\\p{L}\\p{N}";
/** A letter or a digit, of any script: what a key keeps at its two ends. */
export const letterOrDigit = new RegExp(`[${lettersAndDigits}]`, "u");

// Round, square and curly brackets, each opener with its closer, read after NFKC so the full-width
// and small forms count too (decision 56 of docs/designs/pseudonyms-and-restore.md).
const closerOf = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
]);
const isCloser = new Set(closerOf.values());

/**
 * Which bracket of `chars` pairs with which, both ways, as written text nests them: a closer pairs
 * with the innermost opener still open, when that opener is of its kind. Any other bracket has no
 * partner.
 */
function partners(chars: readonly string[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  chars.forEach((c, at) => {
    const form = c.normalize("NFKC");
    if (closerOf.has(form)) open.push(at);
    if (!isCloser.has(form)) return;
    const opener = open.at(-1);
    if (opener === undefined || closerOf.get(chars[opener]?.normalize("NFKC") ?? "") !== form) return;
    open.pop();
    pairs.set(opener, at).set(at, opener);
  });
  return pairs;
}

/**
 * [start, end) of `chars` grown until no bracket inside it has its partner outside it. So a bracket
 * at an end stays when its partner is inside the value, as in "(555) 123-4567", and a pair around
 * the whole value stays outside it, as in "(Jane Roe)".
 */
function withPartners(chars: readonly string[], start: number, end: number): { readonly start: number; readonly end: number } {
  const pairs = partners(chars);
  let span = { start, end };
  for (;;) {
    const inside = [...pairs].filter(([at]) => span.start <= at && at < span.end).map(([, partner]) => partner);
    const grown = { start: Math.min(span.start, ...inside), end: Math.max(span.end, ...inside.map((at) => at + 1)) };
    if (grown.start === span.start && grown.end === span.end) return span;
    span = grown;
  }
}

const isKeyEnd = (c: string) => letterOrDigit.test(c);

/**
 * The form of a value that every spelling of it shares, without punctuation at either end, so
 * "Jane Roe," finds "Jane Roe"; but a bracket at an end stays when its partner is inside
 * (`withPartners`). Empty when the value has no letters or digits.
 */
export function keyOf(value: string): string {
  const points = [...normalise([...value]).text];
  const start = points.findIndex(isKeyEnd);
  if (start === -1) return "";
  const kept = withPartners(points, start, points.findLastIndex(isKeyEnd) + 1);
  return points.slice(kept.start, kept.end).join("");
}

/** Which ends of a value lie inside a word, as when "Kulkar" is selected in "Kulkarni". */
export const cuts = ["start", "end", "both"] as const;
export type Cut = (typeof cuts)[number];

// What a cut end is written as in a key. No key has it at an end otherwise: `keyOf` drops it.
const CUT = "*";

/** `key` with its cut ends written in it: "kulkar*". It finds its value inside words there, and is another value than the whole word's. */
export const cutKey = (key: string, cut: Cut | undefined): string => (key === "" || cut === undefined ? key : `${cut === "end" ? "" : CUT}${key}${cut === "start" ? "" : CUT}`);

/** The cut ends written in `key`, if it has any (`cutKey`). */
export function cutOf(key: string): Cut | undefined {
  if (key.startsWith(CUT)) return key.endsWith(CUT) ? "both" : "start";
  return key.endsWith(CUT) ? "end" : undefined;
}

/** `key` without the cut ends written in it. */
export function plainKey(key: string): string {
  const cut = cutOf(key);
  return key.slice(cut === "start" || cut === "both" ? CUT.length : 0, cut === "end" || cut === "both" ? -CUT.length : undefined);
}

/** Which ends of the value from `start` on one page's characters to `end` on the same page's or another's lie inside a word. */
export function cutAt(first: readonly string[], start: number, last: readonly string[], end: number): Cut | undefined {
  const from = first[start];
  const to = last[end - 1];
  const isStart = isWordUnit(from) && isWordUnit(first[start - 1]);
  const isEnd = isWordUnit(to) && isWordUnit(last[end]);
  if (isStart && isEnd) return "both";
  return isStart ? "start" : isEnd ? "end" : undefined;
}

/** Whether `c` is a character a key keeps: one whose NFKC form holds a letter or a digit, as `keyOf` reads it. */
export const kept = (c: string) => letterOrDigit.test(c.normalize("NFKC"));
const isCombining = (c: string) => /^\p{M}$/u.test(c);

/**
 * The part [start, end) of `chars`, one character each, that a key is made from: without the
 * characters at its two ends that `keyOf` drops. A combining mark right after a kept character
 * belongs to it, so a name that ends in "e" and U+0301 keeps its accent. Empty when none is kept.
 */
export function keptSpan(chars: readonly string[]): { readonly start: number; readonly end: number } {
  const start = chars.findIndex(kept);
  if (start === -1) return { start: 0, end: 0 };
  const after = chars.slice(chars.findLastIndex(kept) + 1);
  const marks = after.findIndex((c) => !isCombining(c));
  return withPartners(chars, start, chars.length - after.length + (marks === -1 ? after.length : marks));
}

/** Where a key was found on a page: [start, end) of the page's characters. */
export interface Found {
  /** The key's index in the keys searched for. */
  readonly key: number;
  readonly page: number;
  readonly start: number;
  readonly end: number;
}

type Span = { readonly start: number; readonly end: number };

/** Where `cuttable` sits in a page's normalised text, in order and apart: on word boundaries when `wholeWords`, but at an end the key says is cut, else anywhere. */
function placesOf(view: TextView, cuttable: string, wholeWords: boolean): Span[] {
  const { text } = view;
  const places: Span[] = [];
  const cut = cutOf(cuttable);
  const key = plainKey(cuttable);
  // A key's end that is a bracket is no part of a word, so nothing next to it can make the match one.
  const startsWord = wholeWords && cut !== "start" && cut !== "both" && isWordUnit([...key][0]);
  const endsWord = wholeWords && cut !== "end" && cut !== "both" && isWordUnit([...key].at(-1));
  let at = text.indexOf(key);
  while (at !== -1) {
    const end = at + key.length;
    const range = charRange(view, at, end);
    const onBoundaries = !(startsWord && isWordUnit(text[at - 1])) && !(endsWord && isWordUnit(text[end]));
    if (onBoundaries && range !== undefined) places.push(range);
    at = text.indexOf(key, onBoundaries ? end : at + 1);
  }
  return places;
}

/** Every place each key sits on word boundaries in a document, given as each page's characters. */
export function findAll(pages: readonly (readonly string[])[], keys: readonly string[]): Found[] {
  return pages.flatMap((chars, page) => {
    const view = normalise(chars);
    return keys.flatMap((key, index) => (key === "" ? [] : placesOf(view, key, true).map((range) => ({ key: index, page, ...range }))));
  });
}

/** Where one key sits in a document, by `findAll`'s rules: each place's page, and [start, end) of its characters. */
export type KeyPlaces = (key: string) => readonly Omit<Found, "key">[];

/**
 * `findAll` for one key at a time over a document that stays the same: `charsOf` a page is read
 * into its normalised form once, when first searched, and each key is searched for once
 * (docs/designs/phased-workbench.md, section 3, "The places Auto did not find").
 */
export function placesFinder<T>(pages: readonly T[], charsOf: (page: T) => readonly string[]): KeyPlaces {
  let views: readonly TextView[] | undefined;
  const found = new Map<string, readonly Omit<Found, "key">[]>();
  return (key) => {
    const known = found.get(key);
    if (known !== undefined || key === "") return known ?? [];
    views ??= pages.map((page) => normalise(charsOf(page)));
    const places = views.flatMap((view, page) => placesOf(view, key, true).map((range) => ({ page, ...range })));
    found.set(key, places);
    return places;
  };
}

/**
 * Every place `key` sits in a document, inside words too, by the same rules otherwise: what a
 * search finds (docs/designs/search-and-mark.md). Spreading keeps to whole words (`findAll`).
 */
export function findAnywhere(pages: readonly (readonly string[])[], key: string): Omit<Found, "key">[] {
  if (key === "") return [];
  return pages.flatMap((chars, page) => placesOf(normalise(chars), key, false).map((range) => ({ page, ...range })));
}
