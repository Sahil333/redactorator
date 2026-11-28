// Moving a found value's edges (docs/designs/auto-mode.md, Technical Plan, section 4, "Edge
// editing"). A move is kept as the normalised text of the new span, since two places of one value
// can be written with different separators; each place then marks the span that reads as that text
// where one overlaps it, and its value as found elsewhere.
import type { FindingPlace } from "./findings";
import { normalise } from "./match";
import { charRange, type TextView } from "./textView";

/** The page's characters, as the detection worker read them, and their normalised view, made once. */
export interface EdgePage {
  readonly chars: readonly string[];
  readonly view: TextView;
}

export const edgePage = (chars: readonly string[]): EdgePage => ({ chars, view: normalise(chars) });

/** The normalised text of the characters [start, end): the part of the page's view they make, so a search of that view finds it again. */
export function edgeText({ view }: EdgePage, start: number, end: number): string {
  const first = view.from.findIndex((index) => index >= start);
  const after = view.from.findIndex((index) => index >= end);
  return first === -1 ? "" : view.text.slice(first, after === -1 ? view.text.length : after);
}

/** The span at `place` whose normalised text is `edge`: the first that overlaps the place, or undefined where there is none. */
export function edgeSpan({ view }: EdgePage, place: FindingPlace, edge: string): FindingPlace | undefined {
  if (edge === "") return undefined;
  for (let at = view.text.indexOf(edge); at !== -1; at = view.text.indexOf(edge, at + 1)) {
    const range = charRange(view, at, at + edge.length);
    if (range !== undefined && range.start < place.end && place.start < range.end) return { page: place.page, ...range };
  }
  return undefined;
}

/** The characters [start, end) as a mark's text reads: each run of white space, line ends included, as one space. */
export const spanText = ({ chars }: EdgePage, start: number, end: number): string => chars.slice(start, end).join("").replace(/\s+/g, " ").trim();
