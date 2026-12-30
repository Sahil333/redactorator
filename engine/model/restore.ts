// Restore: finding the stand-ins of the project's table in a reply, and putting back the text each
// stood for (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7).
import type { StandInRecord } from "./standIns";

/** A range of text, as offsets in UTF-16 code units: [start, end). */
interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** What restore reads of a record of the table: the stand-in, and the text it stood for. */
export type RestoreRecord = Pick<StandInRecord, "standIn" | "text">;

/** A stand-in found in a text: where it is, and its record. */
interface Found extends TextRange {
  readonly record: RestoreRecord;
}

/** A restored text, the ranges in it that hold restored values, and how many there are. */
export interface Restored {
  readonly text: string;
  readonly ranges: readonly TextRange[];
  readonly count: number;
}

const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{M}\p{N}_]/u.test(char);
const isLetter = (char: string | undefined) => char !== undefined && /[\p{L}\p{M}]/u.test(char);
const isLetterOrDigit = (char: string | undefined) => char !== undefined && /[\p{L}\p{M}\p{N}]/u.test(char);
const isCodeLetter = (char: string | undefined) => char !== undefined && /[A-Za-z]/.test(char);
const isDigit = (char: string | undefined) => char !== undefined && /[0-9]/.test(char);

/** The length of the line break at `at`: a line feed, or a carriage return and a line feed; else 0. */
const lineBreakAt = (text: string, at: number) => (text[at] === "\n" ? 1 : text[at] === "\r" && text[at + 1] === "\n" ? 2 : 0);

/**
 * Whether no word goes on past `at`, read forwards with `step` 1 and backwards with -1: what comes
 * next is the edge of the text, a character that is not a letter, a digit or an underscore, or one
 * or two underscores of markdown emphasis with no letter or digit beyond them.
 */
function bounded(text: string, at: number, step: 1 | -1): boolean {
  const next = (offset: number) => text[step === 1 ? at + offset : at - 1 - offset];
  if (!isWordChar(next(0))) return true;
  if (next(0) !== "_") return false;
  return next(1) === "_" ? !isLetterOrDigit(next(2)) : !isLetterOrDigit(next(1));
}

/**
 * Whether a stand-in may end at `at`: where it is bounded, or right before a letter, as when the user
 * hides only the start of a word: "Sharma" hidden in "Sharmaji" is written "PERSON_1ji".
 */
const mayEnd = (text: string, at: number) => isLetter(text[at]) || bounded(text, at, 1);

/**
 * Reads a stand-in's shape from `start`: letters A to Z in either case, an underscore that may have
 * a backslash before it, and digits; one line break may sit between two of its characters, but not
 * between two digits. Returns the stand-in in capitals, and where its shape ends.
 */
function shapeAt(text: string, start: number): { readonly standIn: string; readonly end: number } | undefined {
  let at = start;
  let breaks = 0;
  /** Steps over a line break at `at`, if one more is allowed there. */
  const lineBreak = () => {
    const length = lineBreakAt(text, at);
    if (length === 0 || breaks > 0) return;
    breaks += 1;
    at += length;
  };
  let code = "";
  while (isCodeLetter(text[at])) {
    code += text[at];
    at += 1;
    if (!isCodeLetter(text[at]) && text[at] !== "_" && text[at] !== "\\") lineBreak();
  }
  if (text[at] === "\\" && text[at + 1] === "_") at += 1;
  if (code === "" || text[at] !== "_") return undefined;
  at += 1;
  lineBreak();
  let digits = "";
  while (isDigit(text[at])) {
    digits += text[at];
    at += 1;
  }
  return digits === "" ? undefined : { standIn: `${code.toUpperCase()}_${digits}`, end: at };
}

/**
 * Every stand-in of `records` in `text`, in order. A stand-in matches with capitals or small
 * letters, with a backslash before its underscore, and with one line break inside it that is not
 * between two digits. Before and after it come the text's edge or a character that is not a letter,
 * a digit or an underscore, but for one or two underscores of emphasis; after it a letter may come
 * too (`mayEnd`). So `PERSON_1` is found in `PERSON_1ji`, but not in `PERSON_10` or `MY_PERSON_1`,
 * nor across a line break before a digit as `PERSON_15`. Text shaped like a stand-in that no record
 * has is no match. A shape is read whole, so the longer stand-in wins.
 */
export function findStandIns(text: string, records: readonly RestoreRecord[]): Found[] {
  const byStandIn = new Map<string, Found["record"]>(records.map((record) => [record.standIn, record]));
  const found: Found[] = [];
  for (let start = 0; start < text.length; start++) {
    if (!isCodeLetter(text[start]) || !bounded(text, start, -1)) continue;
    const shape = shapeAt(text, start);
    const record = shape && byStandIn.get(shape.standIn);
    if (shape === undefined || record === undefined || !mayEnd(text, shape.end)) continue;
    found.push({ start, end: shape.end, record });
    start = shape.end - 1;
  }
  return found;
}

/**
 * `source` with each stand-in of `records` replaced by the text its record stood for. Nothing else
 * changes, line endings included.
 */
export function restoreText(source: string, records: readonly RestoreRecord[]): Restored {
  let text = "";
  let from = 0;
  const ranges: TextRange[] = [];
  for (const { start, end, record } of findStandIns(source, records)) {
    text += source.slice(from, start);
    ranges.push({ start: text.length, end: text.length + record.text.length });
    text += record.text;
    from = end;
  }
  text += source.slice(from);
  return { text, ranges, count: ranges.length };
}
