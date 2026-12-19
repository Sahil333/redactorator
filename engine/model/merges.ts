// Which picked findings can be merged, and which of them begin and end the merge
// (docs/designs/merge-findings.md, sections 3 and 6). The app asks it why Merge is disabled, and
// the merge command asks it before it merges, so both follow one rule.
import type { FindingPlace } from "./findings";

/** The text of a merge from `start` to `end` of a page's characters, a line end or a run of spaces read as one space. */
export const stretchText = (chars: readonly string[], start: number, end: number): string => chars.slice(start, end).join("").replace(/\s+/gu, " ");

/** Why picked places can't be merged: fewer than two, on more than one page, or one of them spans all the others. */
export type Unmergeable = "few" | "pages" | "inside";

/** The picks that begin and end the merge of `picked`, from the earliest start to the latest end, or why they can't be merged. */
export function mergeEnds<T extends { readonly place: FindingPlace }>(picked: readonly T[]): { readonly first: T; readonly last: T } | Unmergeable {
  const [one] = picked;
  if (one === undefined || picked.length < 2) return "few";
  if (picked.some(({ place }) => place.page !== one.place.page)) return "pages";
  let first = one;
  let last = one;
  for (const pick of picked) {
    if (pick.place.start < first.place.start) first = pick;
    if (pick.place.end > last.place.end) last = pick;
  }
  // A pick over the whole stretch leaves nothing to join.
  return picked.some(({ place }) => place.start === first.place.start && place.end === last.place.end) ? "inside" : { first, last };
}
