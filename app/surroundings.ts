// The words around a place, so a list of places of one value can tell them apart.
import type { PageText } from "../engine/model/document";
import type { TextPieceRange } from "../engine/model/selection";

const BEFORE = 4;
const AFTER = 8;
// More characters than those words take, so a page's whole text is not read for each place.
const REACH = 80;

/** The words before a text place and after it, from its first and its last page's text; undefined while either is not here. */
export function surroundings(pieces: readonly [TextPieceRange, ...TextPieceRange[]], texts: ReadonlyMap<number, PageText>): { readonly before: string; readonly after: string } | undefined {
  const [first, last] = [pieces[0], pieces.at(-1) ?? pieces[0]];
  const [start, end] = [texts.get(first.page), texts.get(last.page)];
  if (start === undefined || end === undefined) return undefined;
  const read = (text: PageText, from: number, to: number) =>
    text.chars
      .slice(Math.max(0, from), to)
      .map(({ c }) => c)
      .join("")
      .replace(/\s+/g, " ");
  const before = read(start, first.start - REACH, first.start).trimStart().split(" ");
  const after = read(end, last.end, last.end + REACH).trimEnd().split(" ");
  const cut = before.length > BEFORE;
  return { before: `${cut ? "…" : ""}${before.slice(-BEFORE).join(" ")}`, after: after.slice(0, AFTER + 1).join(" ") };
}
