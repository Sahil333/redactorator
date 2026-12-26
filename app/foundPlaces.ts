// A finding's places as the app numbers them: the places Auto found first, by their index in
// `places`, then its more places (docs/designs/phased-workbench.md, section 3). The rows, the pages
// and the selection all name a place by this number.
import { everyPlace, type Finding, type TickedPlace } from "../engine/model/findings";

export interface NumberedPlace extends TickedPlace {
  readonly number: number;
}

/** Every place of `finding`, in the order of their numbers. */
export const numberedPlaces = (finding: Finding): NumberedPlace[] => everyPlace(finding).map((each, number) => ({ number, ...each }));

/** Every place of `finding`, in page order. */
export const placesInOrder = (finding: Finding): NumberedPlace[] => numberedPlaces(finding).sort((a, b) => a.span.page - b.span.page || a.span.start - b.span.start);
