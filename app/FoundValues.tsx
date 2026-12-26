import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { PageModel, PageText } from "../engine/model/document";
import { boxStyle, findingPlaceId, findingRowId, findingTickId, showRowAtTop } from "./pageGeometry";
import { numberedPlaces } from "./foundPlaces";
import { foundOn, type CrossId, type FoundPlace } from "./pageTargets";
import { PlaceCross, useLinger } from "./PlaceCross";
import type { OpenReview } from "./useFindings";

/** The open findings review as a page shows it. */
export interface ReviewOnPage {
  readonly review: OpenReview;
  /** Whether an edge of the selected finding is being moved, which hides its cross until it settles (useEdgeMoving). */
  readonly moving: boolean;
  /** Brings the findings to the front of the side panel, before a finding is selected or picked there. */
  readonly onShown: () => void;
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

/** Selects a found value at one of its places with its row drawn, whichever panel was in front and whether its group was folded. */
function selectDrawn({ review, onShown }: ReviewOnPage, { finding, place }: FoundPlace) {
  // Let go first, as a folded group opens only when the selected type changes to its own.
  flushSync(review.deselect);
  flushSync(() => {
    onShown();
    review.show(finding.key, place);
  });
}

/**
 * Presses the cross of a found value, which unticks every place of it and lets go of it, so that no
 * edge handles are left; or the tick of an unticked place, which ticks them all while none is
 * ticked, else that place alone, as on the marks (useMarks.ts, `toggle`).
 */
function toggle({ review }: ReviewOnPage, { finding, place, ticked }: FoundPlace) {
  if (!ticked && finding.ticked) {
    const at = numberedPlaces(finding)[place];
    if (at !== undefined) review.setPlaces(finding.key, [at.place], true);
    return;
  }
  review.setTicked(finding.key, !ticked);
  if (ticked) review.deselect();
}

/** What a press on a found value does: on its cross or its tick, presses it; with Cmd or Ctrl (`picks`), picks it to merge at that place, or takes it out; otherwise selects it there, with its row at the top of the findings panel. */
export function pressFound(shown: ReviewOnPage, value: FoundPlace, { cross, picks }: { readonly cross: boolean; readonly picks: boolean }) {
  const { review, onShown } = shown;
  const { key } = value.finding;
  if (cross) toggle(shown, value);
  else if (picks) {
    // Drawn first, so that its live region is there to say the pick.
    flushSync(onShown);
    review.pick(key, value.place);
  } else {
    review.clearPicks();
    selectDrawn(shown, value);
    showRowAtTop(findingRowId(key));
  }
}

interface FoundValueProps {
  readonly page: PageModel;
  readonly value: FoundPlace;
  readonly shown: ReviewOnPage;
  /** Whether its cross shows. */
  readonly crossed: boolean;
}

/**
 * One place of a found value: its boxes, and its cross. Once it is the place gone to last, it is
 * kept in view, also when its page's text arrives only after a step through the places took the
 * pages there.
 */
function FoundValue({ page, value, shown, crossed }: FoundValueProps) {
  const { review, onShown } = shown;
  const { finding, place, ticked, boxes } = value;
  const firstRef = useRef<HTMLDivElement>(null);
  const current = review.selected?.key === finding.key && review.selectedPlace === place;
  const isGoneTo = current && review.isAtPlace;
  useEffect(() => {
    if (isGoneTo) firstRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isGoneTo]);
  const [first] = boxes;
  if (first === undefined) return null;
  const picked = review.picks.some((pick) => pick.key === finding.key && pick.place === place);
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
        />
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
            document.getElementById(findingTickId(finding.key))?.focus();
          }
          toggle(shown, value);
        }}
        onFocus={() => {
          onShown();
          review.show(finding.key, place);
        }}
      />
    </>
  );
}

interface FoundValuesProps {
  readonly page: PageModel;
  readonly found: readonly FoundPlace[];
  readonly shown: ReviewOnPage;
  /** The marks and found values whose cross shows. */
  readonly crosses: ReadonlySet<CrossId>;
}

/**
 * The open findings review's values on one page, drawn apart from the marks: the ticked places are
 * removed only once accepted. Those are outlined in dashes, the unticked ones thinly, and the place
 * last gone to is filled. They only draw: the page's surface takes the pointer for them
 * (usePointerMarking), and the keyboard reaches each cross by Tab.
 */
export function FoundValues({ page, found, shown, crosses }: FoundValuesProps) {
  // Keyed by the place as found, whose number changes as other places leave the finding or come back.
  return found.map((value) => {
    const { finding, place } = value;
    const at = numberedPlaces(finding)[place]?.place;
    return <FoundValue key={`${finding.key}-${at?.start}-${at?.end}`} page={page} value={value} shown={shown} crossed={crosses.has(finding.key)} />;
  });
}
