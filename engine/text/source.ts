// A text document's source read into the entries the engine searches and marks
// (docs/designs/text-documents.md, section 3). The source stays the document: every entry knows
// where it stands in it, and nothing here changes it.
import type { EntryLook, PageText } from "../model/document";

/** One entry: what is searched and marked, and its range of the source, [from, to), in UTF-16 units. */
export interface Entry {
  readonly c: string;
  readonly from: number;
  readonly to: number;
}

/** A source as read: its entries, the `>` marks before some of them, the entries only an invisible character sets apart from the one before, and those drawn with more than their character. */
export interface ReadText {
  readonly source: string;
  readonly entries: readonly Entry[];
  readonly quotes: readonly { readonly start: number; readonly text: string }[];
  readonly gaps: readonly number[];
  readonly looks: readonly EntryLook[];
}

const LINE_END = /\r\n|[\n\r\u2028\u2029]/y;
// An invisible character may stand among the marks, as a byte-order mark does before those of the first line.
const QUOTE = /[> \p{Default_Ignorable_Code_Point}]*> ?/uy;
// Some of what Unicode counts among the accents is none to a reader, and is read as invisible: what picks an emoji's look,
// and what is drawn around a sign, as a keycap is. Kept in an entry, either would hide the value it is in or stands before.
const ACCENTS = /(?:(?![\p{Default_Ignorable_Code_Point}\p{Me}])\p{M})+/uy;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Me}]+/uy;
// Of the invisible, what shapes the letter or emoji before it when both are drawn. No other is drawn: one that turns the
// direction of a text would draw letters away from their boxes.
const SHAPES = /[\u200c\u200d\p{Variation_Selector}\p{Me}\u{e0020}-\u{e007f}]/gu;

/** What `pattern`, which is sticky, matches in `source` at `at`; "" when nothing does. */
function takenAt(pattern: RegExp, source: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(source)?.[0] ?? "";
}

export const isSpace = (c: string | undefined) => c === undefined || c.trim() === "";

/** What is drawn for each entry that the invisible characters after it shape. */
const looksOf = (source: string, entries: readonly Entry[]): EntryLook[] =>
  entries.flatMap(({ c, to }, at) => {
    const shapes = isSpace(c) ? null : source.slice(to, entries[at + 1]?.from).match(SHAPES);
    return shapes === null ? [] : [{ at, text: c + shapes.join("") }];
  });

/**
 * `source` read into entries: a line end is one "\n", with the `>` marks of the line it starts; a character with the
 * accents after it is one, composed; an invisible character is none, and stays in the source; anything else is one a
 * character. The marks of the first line stand before every entry. What an invisible character makes of the entry before
 * it, as it makes ❤ red, is noted among the looks.
 */
export function readSource(source: string): ReadText {
  const entries: { c: string; readonly from: number; to: number }[] = [];
  const quotes: { readonly start: number; readonly text: string }[] = [];
  const gaps: number[] = [];
  let at = 0;
  let afterInvisible = false;
  const put = (c: string, length: number) => {
    entries.push({ c, from: at, to: at + length });
    at += length;
    afterInvisible = false;
  };
  /** Gives the last entry `taken`, which stands next, as a part of its range. */
  const extend = (taken: string) => {
    at += taken.length;
    const last = entries.at(-1);
    if (last !== undefined) last.to = at;
    afterInvisible = false;
  };
  /** The `>` marks at `at`, where a line starts, which go with the line end before them. */
  const takeQuote = () => {
    const text = takenAt(QUOTE, source, at);
    if (text !== "") quotes.push({ start: entries.length, text });
    extend(text);
  };
  takeQuote();
  while (at < source.length) {
    const last = entries.at(-1);
    const lineEnd = takenAt(LINE_END, source, at);
    if (lineEnd !== "") {
      put("\n", lineEnd.length);
      takeQuote();
      continue;
    }
    const accents = last === undefined || isSpace(last.c) ? "" : takenAt(ACCENTS, source, at);
    if (last !== undefined && accents !== "") {
      last.c += accents;
      extend(accents);
      continue;
    }
    const invisible = takenAt(INVISIBLE, source, at);
    if (invisible !== "") {
      at += invisible.length;
      afterInvisible = true;
      continue;
    }
    const c = String.fromCodePoint(source.codePointAt(at) ?? 0);
    if (afterInvisible && !isSpace(last?.c) && !isSpace(c)) gaps.push(entries.length);
    put(c, c.length);
  }
  const composed = entries.map((entry) => (entry.c.length > 1 ? { ...entry, c: entry.c.normalize("NFC") } : entry));
  return { source, entries: composed, quotes, gaps, looks: looksOf(source, composed) };
}

/**
 * The source of `bytes`, with its byte-order mark; undefined when they are no plain text: not UTF-8, or with a NUL, as a
 * UTF-16 file without its mark reads, in which nothing would be found.
 */
export function decodeSource(bytes: Uint8Array): string | undefined {
  try {
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return source.includes("\0") ? undefined : source;
  } catch {
    return undefined;
  }
}

/** Whether `text`, a stored page text, is still what `read` was read into, so that its offsets are entries of it. */
export const isReadAs = ({ entries }: ReadText, { chars }: PageText): boolean => entries.length === chars.length && entries.every(({ c }, index) => c === chars[index]?.c);
