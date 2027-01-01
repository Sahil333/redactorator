// The sheet a text document is laid out on (docs/designs/text-documents.md, sections 3 and 4).
import { isPageIndex, type PageIndex } from "./geometry";

/** The sheet's measures, in points: its width, the margin around it, the height of a line, the size of its letters, and the distance between tab stops; and the most letters of a word measured, and drawn, at once. */
export const textSheet = { width: 720, margin: 24, line: 18, fontSize: 13, tab: 40, piece: 32 } as const;

/** The most characters a text document can have (docs/designs/text-documents.md, section 5). */
export const mostCharacters = 300_000;

/** How many characters `text` has, counted as code points. */
export function charactersIn(text: string): number {
  let characters = 0;
  for (const _ of text) characters++;
  return characters;
}

/** The width in points of a piece of text, in the app's font at `textSheet.fontSize`. */
export type TextRuler = (text: string) => number;

function firstPage(): PageIndex {
  const index: unknown = 0;
  if (!isPageIndex(index)) throw new Error("Not a page");
  return index;
}

/** The page the sheet is: a text document has no other. */
export const sheetPage: PageIndex = firstPage();
