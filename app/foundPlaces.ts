// A finding's places as the app numbers them: the places Auto found first, by their index in
// `places`, then its more places (docs/designs/phased-workbench.md, section 3). The rows, the pages
// and the selection all name a place by this number.
import type { Finding, FindingPlace } from "../engine/model/findings";

export interface NumberedPlace {
  readonly number: number;
  /** The place as the engine names it: a found one as found. */
  readonly place: FindingPlace;
  /** What is hidden there while it is ticked: a found place with the row's moved edges. */
  readonly span: FindingPlace;
  readonly ticked: boolean;
}

/** Every place of `finding`, in the order of their numbers. */
export function numberedPlaces({ places, spans, ticks, more, moreTicks }: Finding): NumberedPlace[] {
  return [
    ...places.map((place, at) => ({ number: at, place, span: spans[at] ?? place, ticked: ticks[at] === true })),
    ...more.map((place, at) => ({ number: places.length + at, place, span: place, ticked: moreTicks[at] === true })),
  ];
}

/** Every place of `finding`, in page order. */
export const placesInOrder = (finding: Finding): NumberedPlace[] => numberedPlaces(finding).sort((a, b) => a.span.page - b.span.page || a.span.start - b.span.start);

/** Whether every place of `finding` is ticked. */
export const isAllTicked = ({ ticks, moreTicks }: Finding): boolean => ticks.every(Boolean) && moreTicks.every(Boolean);
