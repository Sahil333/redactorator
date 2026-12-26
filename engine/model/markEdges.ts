// Moving the edges of a mark, as a found value's are moved (docs/designs/phased-workbench.md,
// section 3): the mark stands over the new range at once, and its spread then moves the row's
// other places that can read as the new value (`spread.ts:spreadHere`).
import { edgePage, movesAt, spanOf } from "./edges";
import type { FindingPlace } from "./findings";
import { itemKey, type Mark, type TextTarget } from "./marks";
import { workerChars } from "./pageText";
import type { Places } from "./places";
import { selectedTarget, textTarget, type Texts } from "./selection";

/** The range `piece` of a mark covers once its edges are at `start` and `end` of its page, by the rules of a found value's edges; undefined when it can't. */
function movedPiece(texts: Texts, { page, start: from, end: to }: FindingPlace, start: number, end: number): FindingPlace | undefined {
  const piece: FindingPlace = { page, start: from, end: to };
  const text = texts.get(page);
  if (text === undefined) return undefined;
  if (start === from && end === to) return piece;
  const chars = edgePage(workerChars(text));
  const moves = movesAt(chars, piece, piece, start, end);
  return moves && spanOf(chars, piece, moves);
}

/**
 * The target of the text mark `mark` with its start at `start` on its first page and its end at
 * `end` on its last; undefined when the range fits no page, changes nothing, or leaves nothing. A
 * mark made by hand is as if the new range had been selected: an end inside a word is found inside words.
 */
export function movedTarget(texts: Texts, { target, source }: Pick<Mark, "target" | "source">, start: number, end: number): TextTarget | undefined {
  if (target.kind !== "text") return undefined;
  const [first, ...rest] = target.pieces;
  const last = rest.at(-1);
  const pieces =
    last === undefined ? [movedPiece(texts, first, start, end)] : [movedPiece(texts, first, start, first.end), ...rest.slice(0, -1), movedPiece(texts, last, last.start, end)];
  const ranges = pieces.flatMap((piece) => (piece === undefined ? [] : [{ page: piece.page, start: piece.start, end: piece.end }]));
  if (ranges.length !== pieces.length || ranges.every((range, at) => range.start === target.pieces[at]?.start && range.end === target.pieces[at]?.end)) return undefined;
  const made = (source === "pattern" || source === "model" ? textTarget : selectedTarget)(texts, ranges);
  return typeof made === "string" ? undefined : made;
}

/** Whether every piece of `inner` lies inside one of `outer`. */
const isWithin = (inner: Mark["target"], outer: TextTarget): boolean =>
  inner.kind === "text" && inner.pieces.every((one) => outer.pieces.some((piece) => piece.page === one.page && piece.start <= one.start && one.end <= piece.end));

/**
 * `places` with the hidden mark `id` standing over `target`. In a row its new value has already, of
 * marks or of an open finding (`found`), it takes that row's type, since a value has one, and what
 * found it, which keeps the row in its section; and it stands for a place of the row that lies there.
 */
export function withMovedMark({ marks, visible }: Places, id: Mark["id"], target: TextTarget, found: Pick<Mark, "type" | "source"> | undefined): Places {
  const key = itemKey({ id, target, type: "", linkId: "", isNew: false });
  const row = [...marks, ...visible].filter((mark) => mark.id !== id && itemKey(mark) === key);
  const joined = found ?? row[0];
  const source = joined?.source;
  const under = new Set(row.filter((mark) => isWithin(mark.target, target)).map((mark) => mark.id));
  const moved = (mark: Mark): Mark => ({ ...mark, target, type: row[0]?.type ?? found?.type ?? mark.type, ...(source !== undefined && { source }) });
  const left = (list: readonly Mark[]) => list.filter((mark) => !under.has(mark.id));
  return { marks: left(marks).map((mark) => (mark.id === id ? moved(mark) : mark)), visible: left(visible) };
}
