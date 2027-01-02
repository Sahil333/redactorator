// A text document's cleaned text (docs/designs/text-documents.md, section 3, "Write"). It is built
// from what stands in the source outside the hidden ranges, and nothing else of the source is read.
import { markTypeLabel, REDACTED, type MarkType } from "../model/markTypes";
import type { PageIndex } from "../model/geometry";
import type { Mark } from "../model/marks";
import { kept } from "../model/match";
import type { StandIn } from "../model/standIns";
import { typeIn, type DocumentStretches, type PageRange, type Stretch } from "../model/stretches";
import type { ReadText } from "./source";

/** A range of entries, [start, end), and what is written in its place: a stand-in, a label, or nothing beside one of these. */
interface Put {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly isStandIn?: true;
  /** It goes on where the put before it ends, inside one value: an invisible character between the two goes too. */
  readonly goesOn?: true;
}

/** A hidden range of the source, [from, to) in UTF-16 units, and all that is written there, the spaces around a stand-in included. */
export interface SourceCut {
  readonly from: number;
  readonly to: number;
  readonly put: string;
}

/** Where a mark hides text, and its type. */
interface Piece extends PageRange {
  readonly type: MarkType;
}

const piecesOf = (marks: readonly Mark[]): Piece[] =>
  marks.flatMap((mark) => (mark.target.kind === "text" ? mark.target.pieces.map(({ page, start, end }) => ({ page, start, end, type: mark.type })) : [])).sort((a, b) => a.start - b.start);

/**
 * What a redacted text hides: the ranges as they are marked, signs included, those that share a character as one. Each is
 * written as `[REDACTED]`, or with `label` as the type with the most characters in it, by the rule of a stretch.
 */
export function redactedPuts(marks: readonly Mark[], label: boolean): Put[] {
  const joined: { readonly page: PageIndex; readonly start: number; end: number; readonly pieces: Piece[] }[] = [];
  for (const piece of piecesOf(marks)) {
    const last = joined.at(-1);
    if (last !== undefined && piece.start < last.end) {
      last.end = Math.max(last.end, piece.end);
      last.pieces.push(piece);
    } else joined.push({ page: piece.page, start: piece.start, end: piece.end, pieces: [piece] });
  }
  return joined.map(({ pieces, ...range }) => {
    const type = label ? typeIn(pieces.map((piece) => ({ type: piece.type, pieces: [piece] })), [range]) : REDACTED;
    return { start: range.start, end: range.end, text: `[${markTypeLabel(type).toUpperCase()}]` };
  });
}

/** What is left of [start, end) outside `taken`, which is in order and apart. */
function outside({ start, end }: Pick<Put, "start" | "end">, taken: readonly Put[]): Pick<Put, "start" | "end">[] {
  const left: Pick<Put, "start" | "end">[] = [];
  let at = start;
  for (const each of taken) {
    if (each.end <= at || each.start >= end) continue;
    if (each.start > at) left.push({ start: at, end: each.start });
    at = each.end;
  }
  return at < end ? [...left, { start: at, end }] : left;
}

/**
 * What a pseudonymised text hides: the removals as a redacted text does, and of each stretch what no removal covers, with
 * its stand-in once, at the first part with a letter or a digit. A stretch that removals cover whole has none.
 * `standInOf`: what a stretch is written with; undefined for one with no stand-in, which fails the whole text.
 */
export function pseudonymisedPuts({ entries }: ReadText, { removals, stretches }: DocumentStretches, standInOf: (stretch: Stretch) => StandIn | undefined, label: boolean): Put[] | undefined {
  const removed = redactedPuts(removals, label);
  const puts: Put[] = [...removed];
  for (const stretch of stretches) {
    const standIn = standInOf(stretch);
    if (standIn === undefined) return undefined;
    const parts = stretch.ranges.flatMap((range) => outside(range, removed));
    const first = parts.findIndex(({ start, end }) => entries.slice(start, end).some(({ c }) => kept(c)));
    puts.push(...parts.map((part, index): Put => (index === first ? { ...part, text: standIn, isStandIn: true } : { ...part, text: "" })));
  }
  const goesOn = ({ start }: Put) => stretches.some(({ ranges }) => ranges.some((range) => range.start < start && start < range.end));
  return removed.length === 0 ? puts : puts.map((put) => (goesOn(put) ? { ...put, goesOn: true } : put));
}

// What Restore can't read a stand-in past (`restore.ts`): these before it, and these after it. A letter after it is read past.
const JOINS_BEFORE = /[\p{L}\p{M}\p{N}_]$/u;
const JOINS_AFTER = /^[\p{N}_]/u;

/** `puts` as cuts of the source, in its order, with one space between a stand-in and a character beside it that Restore can't read past. */
export function cutsOf({ source, entries }: ReadText, puts: readonly Put[]): SourceCut[] {
  const cuts: { readonly from: number; readonly to: number; put: string }[] = [];
  let at = 0;
  let written = "";
  let standIn: (typeof cuts)[number] | undefined;
  /** Follows what is written so far with `text`. */
  const follow = (text: string) => {
    if (text === "") return;
    if (standIn !== undefined && JOINS_AFTER.test(text)) standIn.put += " ";
    standIn = undefined;
    // The end of it is enough to see what stands before a stand-in: one character, of at most two units.
    written = text.slice(-2);
  };
  for (const { start, end, text, isStandIn, goesOn } of puts.toSorted((a, b) => a.start - b.start)) {
    const [first, last] = [entries[start], entries[end - 1]];
    if (first === undefined || last === undefined || first.from < at) throw new Error("The hidden ranges don't fit the text");
    const from = goesOn === true ? at : first.from;
    follow(source.slice(at, from));
    const cut = { from, to: last.to, put: isStandIn === true && JOINS_BEFORE.test(written) ? ` ${text}` : text };
    follow(text);
    if (isStandIn === true) standIn = cut;
    cuts.push(cut);
    at = last.to;
  }
  follow(source.slice(at));
  return cuts;
}

/** The cleaned text: what stands outside `cuts` in the source, with what each cut puts between. */
export function writeText({ source }: Pick<ReadText, "source">, cuts: readonly SourceCut[]): string {
  let written = "";
  let at = 0;
  for (const { from, to, put } of cuts) {
    written += source.slice(at, from) + put;
    at = to;
  }
  return written + source.slice(at);
}
