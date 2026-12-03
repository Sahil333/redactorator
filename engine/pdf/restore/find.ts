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
 * Every stand-in of `records` whole on one line of the page, whatever the next line starts with
 * (decision 58). A stand-in split over two lines is never read, as each line is matched alone.
 */
export function standInsOn(text: PageText, records: readonly RestoreRecord[]): FoundStandIn[] {
  return linesOf(text).flatMap((line) => {
    const chars = text.chars.slice(line.start, line.end);
    const own = chars.map(({ c }) => c).join("");
    // Where each character starts in the line's text, which counts UTF-16 units: a character can be two.
    const starts = new Map<number, number>();
    let units = 0;
    chars.forEach((char, at) => {
      starts.set(units, line.start + at);
      units += char.c.length;
    });
    starts.set(units, line.end);
    return findStandIns(own, records).flatMap(({ start, end, record }) => {
      const [first, after] = [starts.get(start), starts.get(end)];
      if (first === undefined || after === undefined) return [];
      return [{ start: first, end: after, text: record.text }];
    });
  });
}
