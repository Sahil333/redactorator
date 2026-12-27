import type { PageText } from "../engine/model/document";
import type { Box, PageIndex, Quad } from "../engine/model/geometry";
import { boxesOn, firstPage, type Mark, type MarkTarget } from "../engine/model/marks";
import { rangeBoxes, rangeText } from "../engine/model/pageText";
import type { MergeKind } from "../engine/model/merges";
import type { Selection } from "../engine/model/selection";

export type Tool = "text" | "box";

/** What the mouse does on a page: a tool marks; "read", where nothing can be marked, as on an approved document, points at and selects the marks alone. */
export type PageTool = Tool | "read";

/** The tool that marks, if `tool` does. */
export const markingTool = (tool: PageTool | undefined): Tool | undefined => (tool === "read" ? undefined : tool);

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

/** What each merge is called (owner, 27 December 2026); where the first two would give the same, it is only a merge. */
export const mergeNames: Readonly<Record<MergeKind, string>> = { between: "Fill merge", values: "Concatenate merge", one: "One value merge", plain: "Merge" };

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
  const upright = boxesOn(target, page);
  return piece === undefined || text === undefined ? { boxes: upright, quads: [] } : rangeShapes(text, piece, upright);
}

/**
 * Where [start, end) of a page's `text` is drawn: each word of our OCR layer it covers by that
 * word's own box, and its other letters by one upright box a line; by `upright` alone when it
 * covers no such word.
 */
export function rangeShapes(text: PageText, { start: rangeStart, end: rangeEnd }: { readonly start: number; readonly end: number }, upright: readonly Box[]): MarkShapes {
  // A word the range holds only part of is drawn by its letters' upright boxes.
  const words = text.ocrWords?.filter(({ start, end }) => start >= rangeStart && end <= rangeEnd) ?? [];
  if (words.length === 0) return { boxes: upright, quads: [] };
  const boxes: Box[] = [];
  let from = rangeStart;
  for (const word of [...words, { start: rangeEnd, end: rangeEnd }]) {
    // The space our layer writes between two words is no letter of the mark.
    if (rangeText(text, from, word.start) !== "") boxes.push(...rangeBoxes(text, from, word.start));
    from = Math.max(from, word.end);
  }
  return { boxes, quads: words.map(({ quad }) => quad) };
}
