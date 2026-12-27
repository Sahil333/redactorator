import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { PageModel, PageText } from "../engine/model/document";
import { boxStyle, findingPlaceId, rowId, rowTickId, showIfOutOfView, showRowAtTop } from "./pageGeometry";
import { foundPlaceId } from "./foundPlaces";
import { foundOn, type CrossId, type FoundPlace } from "./pageTargets";
import { PlaceCross, useLinger } from "./PlaceCross";
import { TypeTag } from "./TypeTag";
import type { OpenReview } from "./useFindings";
import type { PageFocus, Review } from "./useReview";

/** The open findings review as a page shows it. */
export interface ReviewOnPage {
  readonly review: OpenReview;
  /** Whether an edge of the selected finding is being moved, or values are picked to merge, which hides its cross. */
  readonly moving: boolean;
  /** The places picked to merge. */
  readonly picked: PageFocus["merging"]["picked"];
}

// A found value is outlined red in dashes, or blue while picked to merge; a place of it left
// unticked thinly, as a mark's is. Its cross takes the same colour.
const colours = {
  found: { outline: "outline-[1.5px] outline-mark outline-dashed", solid: "bg-mark" },
  unticked: { outline: "outline-1 outline-field", solid: "bg-ink-muted" },
  picked: { outline: "bg-accent/15 outline-2 outline-accent", solid: "bg-accent" },
} as const;

/** The review's found values on `page`, once its `text` is there; the keys of those whose cross shows, being pointed at or selected; and what points at one, or at none. */
export function useFound(page: PageModel, text: PageText | undefined, shown: ReviewOnPage | undefined) {
  const found = shown === undefined || text === undefined ? [] : foundOn(page.index, text, shown.review.findings);
  const [hovered, setHovered] = useState<string>();
  // A value a mark takes over leaves the page under the pointer, and comes back pointed at by nothing.
  if (hovered !== undefined && !found.some(({ finding }) => finding.key === hovered)) setHovered(undefined);
  const pointed = useLinger(hovered);
  const selected = shown?.review.selected?.key;
  const crosses = found.flatMap(({ finding: { key } }) => (key === selected ? !shown?.moving : key === pointed) ? [key] : []);
  return { found, crosses, point: setHovered };
}

/** Selects a found value at one of its places with its row drawn, whether its group was folded. */
function selectDrawn({ review }: ReviewOnPage, { finding, place }: FoundPlace) {
  // Let go first, as a folded group opens only when the selected type changes to its own.
  flushSync(review.deselect);
  flushSync(() => review.show(finding.key, place));
}

/** Presses the cross of a found value's place, which lets go of the value, so that no edge handles are left; or the tick of an unticked one. */
function toggle({ review }: ReviewOnPage, { at, ticked }: FoundPlace, onToggle: Review["toggle"]) {
  onToggle(foundPlaceId(at));
  if (ticked) review.deselect();
}

/** What a press on a found value does: on its cross or its tick, presses it; otherwise selects it there, with its row at the top of the list. */
export function pressFound(shown: ReviewOnPage, value: FoundPlace, cross: boolean, onToggle: Review["toggle"]) {
  if (cross) {
    toggle(shown, value, onToggle);
    return;
  }
  selectDrawn(shown, value);
  showRowAtTop(rowId(value.finding.key));
}

interface FoundValueProps {
  readonly page: PageModel;
  readonly value: FoundPlace;
  readonly shown: ReviewOnPage;
  /** Whether its cross shows. */
  readonly crossed: boolean;
  readonly onToggle: Review["toggle"];
}

/**
 * One place of a found value: its boxes, and its cross. Once it is the place gone to last, it is
 * kept in view, also when its page's text arrives only after a step through the places took the
 * pages there. So is one picked to merge.
 */
function FoundValue({ page, value, shown, crossed, onToggle }: FoundValueProps) {
  const { review } = shown;
  const { finding, place, ticked, boxes } = value;
  const firstRef = useRef<HTMLDivElement>(null);
  const current = review.selected?.key === finding.key && review.selectedPlace === place;
  const isGoneTo = current && review.isAtPlace;
  useEffect(() => {
    if (isGoneTo) firstRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isGoneTo]);
  const picked = shown.picked.has(foundPlaceId(value.at));
  // Picked to merge in the list before its page's text was read, which draws it.
  const [wasPicked] = useState(picked);
  useEffect(() => {
    if (wasPicked) showIfOutOfView(firstRef.current);
  }, [wasPicked]);
  const [first] = boxes;
  if (first === undefined) return null;
  const colour = colours[picked ? "picked" : ticked ? "found" : "unticked"];
  return (
    <>
      {boxes.map((box, index) => (
        <div
          key={index}
          {...(index === 0 && { id: findingPlaceId(finding.key, place), ref: firstRef })}
          aria-hidden="true"
          {...{ [ticked ? "data-finding" : "data-unticked"]: "" }}
          {...(picked && { "data-picked": "" })}
          className={`pointer-events-none absolute rounded-[1px] ${colour.outline} ${current && !picked ? "bg-mark-wash" : ""}`}
          style={boxStyle(page, box)}
        >
          {index === 0 && crossed && <TypeTag page={page} box={box} type={finding.type} colour={colour.solid} />}
        </div>
      ))}
      <PlaceCross
        page={page}
        box={first}
        label={`${ticked ? "Untick" : "Tick"} ${finding.text}`}
        icon={ticked ? "cross" : "tick"}
        where={`place ${place + 1} of ${finding.places.length + finding.more.length}, page ${page.index + 1}`}
        colour={colour.solid}
        shown={crossed}
        onPress={(byKeyboard) => {
          if (byKeyboard) {
            selectDrawn(shown, value);
            document.getElementById(rowTickId(finding.key))?.focus();
          }
          toggle(shown, value, onToggle);
        }}
        onFocus={() => review.show(finding.key, place)}
      />
    </>
  );
}

interface FoundValuesProps {
  readonly page: PageModel;
  readonly found: readonly FoundPlace[];
  readonly shown: ReviewOnPage | undefined;
  /** The marks and found values whose cross shows. */
  readonly crosses: ReadonlySet<CrossId>;
  readonly onToggle: Review["toggle"];
}

/**
 * The open findings review's values on one page, drawn apart from the marks: the ticked places are
 * hidden in the preview and once approved. Those are outlined in dashes, the unticked ones thinly, and the place
 * last gone to is filled. They only draw: the page's surface takes the pointer for them
 * (usePointerMarking), and the keyboard reaches each cross by Tab.
 */
export function FoundValues({ page, found, shown, crosses, onToggle }: FoundValuesProps) {
  if (shown === undefined) return null;
  // Keyed by the place as found, whose number changes as other places leave the finding or come back.
  return found.map((value) => {
    const { finding, at } = value;
    return <FoundValue key={`${finding.key}-${at.start}-${at.end}`} page={page} value={value} shown={shown} crossed={crosses.has(finding.key)} onToggle={onToggle} />;
  });
}
