// Search and mark (docs/designs/search-and-mark.md): where a search's text sits in the open
// document, by the spread's rules but inside words too, and which of those places a mark already
// covers.
import type { PageModel, PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { findAnywhere, keyOf } from "../engine/model/match";
import type { Mark } from "../engine/model/marks";

/** One place a search's text sits: [start, end) of a page's characters. */
export interface SearchMatch {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
  /** A text mark covers it whole. */
  readonly marked: boolean;
}

export interface SearchResult {
  /** In page order. */
  readonly matches: readonly SearchMatch[];
  /** Pages whose text holds no letter, such as a scan read with OCR off, or could not be read. */
  readonly withoutText: number;
  /** Pages whose text has not arrived yet. */
  readonly unread: number;
}

/** How many characters other than white space a search needs (owner, 2026-12-20). */
export const SHORTEST_SEARCH = 3;

/** Whether `query` is long enough to search for. */
export const longEnough = (query: string) => query.replace(/\s/g, "").length >= SHORTEST_SEARCH;

const covers = (mark: Mark, { page, start, end }: Omit<SearchMatch, "marked">) =>
  mark.target.kind === "text" && mark.target.pieces.some((piece) => piece.page === page && piece.start <= start && end <= piece.end);

/**
 * Where `query` sits on the pages whose text has arrived, inside words too; none for text shorter
 * than `SHORTEST_SEARCH`, or with no letter or digit. `unreadable`: the pages whose text could not be read.
 */
export function search(
  pages: readonly PageModel[],
  { texts, unreadable }: { readonly texts: ReadonlyMap<PageIndex, PageText>; readonly unreadable: ReadonlySet<PageIndex> },
  query: string,
  marks: readonly Mark[],
): SearchResult {
  const read = pages.flatMap((page) => {
    const text = texts.get(page.index);
    return text === undefined ? [] : [{ page: page.index, text }];
  });
  const key = longEnough(query) ? keyOf(query) : "";
  const found = findAnywhere(read.map(({ text }) => text.chars.map((char) => char.c)), key);
  const matches = found.flatMap(({ page: at, start, end }) => {
    const page = read[at]?.page;
    if (page === undefined) return [];
    const match = { page, start, end };
    return [{ ...match, marked: marks.some((mark) => covers(mark, match)) }];
  });
  return {
    matches,
    withoutText: read.filter(({ text }) => text.chars.every((char) => char.box === undefined)).length + unreadable.size,
    unread: pages.length - read.length - unreadable.size,
  };
}
