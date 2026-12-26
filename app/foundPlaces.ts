// A finding's places as the app numbers them: the places Auto found first, by their index in
// `places`, then its more places (docs/designs/phased-workbench.md, section 3). The rows, the pages
// and the selection all name a place by this number.
import { everyPlace, type Finding, type FindingPlace, type TickedPlace } from "../engine/model/findings";
import type { Mark } from "../engine/model/marks";

export interface NumberedPlace extends TickedPlace {
  readonly number: number;
}

/** Every place of `finding`, in the order of their numbers. */
export const numberedPlaces = (finding: Finding): NumberedPlace[] => everyPlace(finding).map((each, number) => ({ number, ...each }));

/** What the list and the pages call the place of a value Auto found, and that of a mark or a place left visible. */
export const foundPlaceId = ({ page, start, end }: FindingPlace): string => `${page}-${start}-${end}`;
export const markPlaceId = (mark: Mark["id"]): string => `mark-${mark}`;
