import type { PageText } from "../engine/model/document";
import type { Box, PageIndex, Quad } from "../engine/model/geometry";
import { boxesOn, firstPage, type Mark, type MarkTarget } from "../engine/model/marks";
import { rangeBoxes, rangeText } from "../engine/model/pageText";
import type { Selection } from "../engine/model/selection";

export type Tool = "text" | "box";

// A box smaller than this on either side is taken as a stray click, and the keyboard
// cannot shrink one below it.
export const MIN_BOX_POINTS = 3;

/** A mark the user has drawn but not yet given a type, and for text the selection it came from. */
export interface Pending {
  readonly target: MarkTarget;
  readonly selection: Selection | undefined;
}

/** "page 2", or "pages 2–3" for text that runs across pages. */
export function pagesLabel(target: MarkTarget): string {
  const first = firstPage(target) + 1;
  const last = target.kind === "text" ? (target.pieces.at(-1)?.page ?? 0) + 1 : first;
  return last === first ? `page ${first}` : `pages ${first}–${last}`;
}

/** Page order: by first page, and on one page text by where it starts. */
export const byPlace = (a: Mark, b: Mark) =>
  firstPage(a.target) - firstPage(b.target) || (a.target.kind === "text" && b.target.kind === "text" ? a.target.pieces[0].start - b.target.pieces[0].start : 0);

export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** "page 4", or "pages 1, 2 and 4", for page numbers in order. */
export function pagesList(pages: readonly number[]): string {
  const last = pages.at(-1);
  return pages.length < 2 ? `page ${last}` : `pages ${pages.slice(0, -1).join(", ")} and ${last}`;
}

/** Where a mark is drawn on a page: upright boxes, and boxes that lean with the words of our OCR layer it covers. */
interface MarkShapes {
  readonly boxes: readonly Box[];
  readonly quads: readonly Quad[];
}

/**
 * Where a mark is drawn on `page`, whose text is `text` when it has arrived: each word of our OCR
 * layer it covers by that word's own box, which leans with its line, and its other letters by one
 * upright box a line (docs/designs/ocr-and-images.md, T25).
 */
export function markShapes(target: MarkTarget, page: PageIndex, text: PageText | undefined): MarkShapes {
  const piece = target.kind === "text" ? target.pieces.find((each) => each.page === page) : undefined;
  // A word the mark holds only part of is drawn by its marked letters' upright boxes.
  const words = (piece && text?.ocrWords?.filter(({ start, end }) => start >= piece.start && end <= piece.end)) ?? [];
  if (piece === undefined || text === undefined || words.length === 0) return { boxes: boxesOn(target, page), quads: [] };
  const boxes: Box[] = [];
  let from = piece.start;
  for (const word of [...words, { start: piece.end, end: piece.end }]) {
    // The space our layer writes between two words is no letter of the mark.
    if (rangeText(text, from, word.start) !== "") boxes.push(...rangeBoxes(text, from, word.start));
    from = Math.max(from, word.end);
  }
  return { boxes, quads: words.map(({ quad }) => quad) };
}
