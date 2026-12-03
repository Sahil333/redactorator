// Stand-ins on a page of an AI's PDF, one line at a time (docs/designs/pseudonyms-and-restore.md,
// Technical Plan, section 7, "A PDF").
import type { PageText } from "../../model/document";
import { findStandIns, type RestoreRecord } from "../../model/restore";

/** A stand-in found whole on one line: its characters' offsets in the page's text, and the text it restores to. */
export interface FoundStandIn {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The offsets of each line's characters in the page's text, in reading order; empty lines left out. */
function linesOf(text: PageText): { readonly start: number; readonly end: number }[] {
  const lines: { start: number; end: number }[] = [];
  let start = 0;
  text.chars.forEach((char, offset) => {
    if (char.box !== undefined) return;
    if (offset > start) lines.push({ start, end: offset });
    start = offset + 1;
  });
  if (text.chars.length > start) lines.push({ start, end: text.chars.length });
  return lines;
}

/**
 * Every stand-in of `records` whole on one line of the page. A stand-in split over two lines is
 * never read, as each line is matched alone. One that ends its line, with only white space after it,
 * is left when the next line starts with a digit: the PDF may have broken a longer stand-in there.
 */
export function standInsOn(text: PageText, records: readonly RestoreRecord[]): FoundStandIn[] {
  const lines = linesOf(text);
  const lineText = ({ start, end }: { start: number; end: number }) => text.chars.slice(start, end).map(({ c }) => c).join("");
  return lines.flatMap((line, index) => {
    const own = lineText(line);
    // Where each character starts in the line's text, which counts UTF-16 units: a character can be two.
    const starts = new Map<number, number>();
    let units = 0;
    text.chars.slice(line.start, line.end).forEach((char, at) => {
      starts.set(units, line.start + at);
      units += char.c.length;
    });
    starts.set(units, line.end);
    const next = lines[index + 1];
    const nextStartsWithDigit = next !== undefined && /^\s*\p{Nd}/u.test(lineText(next));
    return findStandIns(own, records).flatMap(({ start, end, record }) => {
      const [first, after] = [starts.get(start), starts.get(end)];
      if (first === undefined || after === undefined || (nextStartsWithDigit && own.slice(end).trim() === "")) return [];
      return [{ start: first, end: after, text: record.text }];
    });
  });
}
