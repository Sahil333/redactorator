import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { PageModel, PageText } from "../engine/model/document";
import type { Finding, FindingPlace } from "../engine/model/findings";
import { rangeBoxes } from "../engine/model/pageText";
import { asksToPick } from "./FindingRow";
import { boxStyle, findingPlaceId, findingRowId, findingTickId, showRowAtTop } from "./pageGeometry";
import { PlaceCross, useLinger } from "./PlaceCross";
import type { OpenReview } from "./useFindings";

// A found value is outlined red, or blue while picked to merge; its cross takes the same colour.
const colours = {
  found: { outline: "outline-[1.5px] outline-mark outline-dashed", solid: "bg-mark" },
  picked: { outline: "bg-accent/15 outline-2 outline-accent", solid: "bg-accent" },
} as const;

interface FoundPlaceProps {
  readonly page: PageModel;
  readonly text: PageText;
  readonly finding: Finding;
  readonly place: number;
  readonly span: FindingPlace;
  readonly review: OpenReview;
  /** Whether its cross shows: its finding is pointed at or selected. */
  readonly shown: boolean;
  /** Whether it is picked to merge. */
  readonly picked: boolean;
  /** Brings the findings to the front of the side panel, before the finding is selected or picked there. */
  readonly onShown: () => void;
  readonly onHover: (on: boolean) => void;
}

/**
 * One place of a found value: its boxes, and its cross. Once it is the place gone to last, it is
 * kept in view, also when its page's text arrives only after a step through the places took the
 * pages there.
 */
function FoundPlace({ page, text, finding, place, span, review, shown, picked, onShown, onHover }: FoundPlaceProps) {
  const firstRef = useRef<HTMLDivElement>(null);
  const current = review.selected?.key === finding.key && review.selectedPlace === place;
  useEffect(() => {
    if (current) firstRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  const boxes = rangeBoxes(text, span.start, span.end);
  const [first] = boxes;
  if (first === undefined) return null;
  /** Selects the finding here with its row drawn, whichever panel was in front and whether its group was folded. */
  const showDrawn = () => {
    // Let go first, as a folded group opens only when the selected type changes to its own.
    flushSync(review.deselect);
    flushSync(() => {
      onShown();
      review.show(finding.key, place);
    });
  };
  return (
    <>
      {boxes.map((box, index) => (
        <div
          key={index}
          {...(index === 0 && { id: findingPlaceId(finding.key, place), ref: firstRef })}
          aria-hidden="true"
          data-finding=""
          onClick={(event) => {
            if (asksToPick(event)) {
              // Drawn first, so that its live region is there to say the pick.
              flushSync(onShown);
              review.pick(finding.key, place);
            } else {
              review.clearPicks();
              showDrawn();
              showRowAtTop(findingRowId(finding.key));
            }
          }}
          {...(picked && { "data-picked": "" })}
          onPointerEnter={() => onHover(true)}
          onPointerLeave={() => onHover(false)}
          className={`absolute cursor-pointer rounded-[1px] ${colours[picked ? "picked" : "found"].outline} ${current && !picked ? "bg-mark-wash" : ""}`}
          style={boxStyle(page, box)}
        />
      ))}
      <PlaceCross
        page={page}
        box={first}
        label={`Untick ${finding.text}`}
        where={`place ${place + 1} of ${finding.places.length}, page ${page.index + 1}`}
        colour={colours[picked ? "picked" : "found"].solid}
        shown={shown}
        onPress={(byKeyboard) => {
          if (byKeyboard) {
            showDrawn();
            document.getElementById(findingTickId(finding.key))?.focus();
          }
          review.setTicked(finding.key, false);
          review.deselect();
        }}
        onFocus={() => {
          onShown();
          review.show(finding.key, place);
        }}
        pointer="own"
        onHover={onHover}
      />
    </>
  );
}

/**
 * The open findings review's ticked values on one page, drawn apart from the marks: they are removed
 * only once accepted. Each place is outlined in dashes, and filled while it is the place last gone
 * to. A click on it selects its finding at that place, and its cross unticks the finding, every
 * place of it. An unticked value is not drawn: it is ticked again from its row, or by Undo.
 */
/** The ticked value pointed at, kept a moment after the pointer leaves it (useLinger), and what points at one or at none. */
function usePointed(ticked: readonly Finding[]) {
  const [hovered, setHovered] = useState<string>();
  // An unticked value leaves the page under the pointer, which then never leaves it.
  if (hovered !== undefined && !ticked.some(({ key }) => key === hovered)) setHovered(undefined);
  return { pointed: useLinger(hovered), point: setHovered };
}

/** Whether the cross of the value `key` shows: it is pointed at or selected, but not while an edge of the selected one moves. */
const crossShows = (pointed: string | undefined, selected: string | undefined, moving: boolean) => (key: string) =>
  !(moving && key === selected) && (key === pointed || key === selected);

interface FoundValuesProps {
  readonly page: PageModel;
  readonly text: PageText | undefined;
  readonly review: OpenReview;
  /** Whether an edge of the selected finding is being moved, which hides its cross until it settles (useEdgeMoving). */
  readonly moving: boolean;
  readonly onShown: () => void;
}

export function FoundValues({ page, text, review, moving, onShown }: FoundValuesProps) {
  const ticked = review.findings.filter((finding) => finding.ticked);
  const { pointed, point } = usePointed(ticked);
  if (text === undefined) return null;
  const picked = new Set(review.picks.map(({ key, place }) => `${place}-${key}`));
  const shows = crossShows(pointed, review.selected?.key, moving);
  return ticked.flatMap((finding) =>
    finding.spans.flatMap((span, place) =>
      span.page === page.index
        ? [
            <FoundPlace
              key={`${finding.key}-${place}`}
              page={page}
              text={text}
              finding={finding}
              place={place}
              span={span}
              review={review}
              picked={picked.has(`${place}-${finding.key}`)}
              shown={shows(finding.key)}
              onShown={onShown}
              onHover={(on) => point(on ? finding.key : undefined)}
            />,
          ]
        : [],
    ),
  );
}
