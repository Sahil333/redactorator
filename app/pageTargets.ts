// What lies under a point of a page: the crosses, marks and found values, in the order of
// docs/designs/mark-during-review.md, section 4. An edge handle is none of them: it takes the
// pointer itself.
import type { PageModel, PageText } from "../engine/model/document";
import type { Finding, FindingPlace } from "../engine/model/findings";
import type { Box, PageIndex } from "../engine/model/geometry";
import { boxesOn, type Mark } from "../engine/model/marks";
import { contains, rangeBoxes } from "../engine/model/pageText";
import { numberedPlaces } from "./foundPlaces";
import { onCross } from "./PlaceCross";

/** One place of a found value on a page, one of its more places too, and its boxes there. */
export interface FoundPlace {
  readonly kind: "found";
  readonly finding: Finding;
  /** Its number among the finding's places (foundPlaces.ts). */
  readonly place: number;
  /** That place, as the engine names it. */
  readonly at: FindingPlace;
  readonly ticked: boolean;
  readonly boxes: readonly Box[];
}

export type PageTarget = { readonly kind: "mark"; readonly mark: Mark } | FoundPlace;

/** A mark or found value, pressed at its cross or on itself. */
export interface Under {
  readonly target: PageTarget;
  readonly cross: boolean;
}

/** Names the crosses of a mark, by its id, or of a found value, by its finding's key. */
export type CrossId = Mark["id"] | Finding["key"];

export const crossOf = (target: PageTarget): CrossId => (target.kind === "mark" ? target.mark.id : target.finding.key);

/** What a page shows: its marks and found values, each in the order drawn, and those of them whose cross shows. */
export interface PageTargets {
  readonly marks: readonly Mark[];
  readonly found: readonly FoundPlace[];
  readonly crosses: ReadonlySet<CrossId>;
}

/** The places of `findings` on `page`, whose text is `text`, ticked and unticked. */
export function foundOn(page: PageIndex, text: PageText, findings: readonly Finding[]): FoundPlace[] {
  return findings.flatMap((finding) =>
    numberedPlaces(finding).flatMap(({ number, place, span, ticked }) => {
      const boxes = span.page === page ? rangeBoxes(text, span.start, span.end) : [];
      return boxes.length === 0 ? [] : [{ kind: "found" as const, finding, place: number, at: place, ticked, boxes }];
    }),
  );
}

const areaOf = ({ x0, y0, x1, y1 }: Box) => (x1 - x0) * (y1 - y0);

/** What is under the point (x, y) of `page`, in points, shown at `scale` CSS pixels a point; undefined where there is nothing. */
export function targetUnder(page: PageModel, { marks, found, crosses }: PageTargets, scale: number, x: number, y: number): Under | undefined {
  const crossed = ([first]: readonly Box[]) => first !== undefined && onCross(page, first, scale, x * scale, y * scale);
  // Of crosses at one spot, the last is drawn on top.
  const crossedMark = marks.findLast((mark) => crosses.has(mark.id) && crossed(boxesOn(mark.target, page.index)));
  if (crossedMark !== undefined) return { target: { kind: "mark", mark: crossedMark }, cross: true };
  const crossedFound = found.findLast(({ finding, boxes }) => crosses.has(finding.key) && crossed(boxes));
  if (crossedFound !== undefined) return { target: crossedFound, cross: true };

  let smallest: { readonly target: PageTarget; readonly area: number } | undefined;
  const consider = (target: PageTarget, boxes: readonly Box[]) => {
    const box = boxes.find((each) => contains(each, x, y));
    if (box !== undefined && (smallest === undefined || areaOf(box) < smallest.area)) smallest = { target, area: areaOf(box) };
  };
  // Of the same size, the first considered counts: a mark, then the found value drawn last.
  for (const mark of marks) consider({ kind: "mark", mark }, boxesOn(mark.target, page.index));
  for (const each of found.toReversed()) consider(each, each.boxes);
  return smallest && { target: smallest.target, cross: false };
}
