import { useEffect, useRef, useState } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { Finding, FindingPlace } from "../engine/model/findings";
import { rangeBoxes } from "../engine/model/pageText";
import { asksToPick } from "./FindingRow";
import { boxStyle, findingPlaceId } from "./pageGeometry";
import { PlaceCross, useLinger } from "./PlaceCross";
import type { OpenReview } from "./useFindings";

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
  readonly onHover: (on: boolean) => void;
}

/**
 * One place of a found value: its boxes, and its cross. Once it is the place gone to last, it is
 * kept in view, also when its page's text arrives only after a step through the places took the
 * pages there.
 */
function FoundPlace({ page, text, finding, place, span, review, shown, picked, onHover }: FoundPlaceProps) {
  const firstRef = useRef<HTMLDivElement>(null);
  const current = review.selected?.key === finding.key && review.selectedPlace === place;
  useEffect(() => {
    if (current) firstRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  const boxes = rangeBoxes(text, span.start, span.end);
  const [first] = boxes;
  if (first === undefined) return null;
  return (
    <>
      {boxes.map((box, index) => (
        <div
          key={index}
          {...(index === 0 && { id: findingPlaceId(finding.key, place), ref: firstRef })}
          aria-hidden="true"
          data-finding=""
          {...(!finding.ticked && { "data-unticked": "" })}
          onClick={(event) => {
            if (asksToPick(event)) review.pick(finding.key, place);
            else {
              review.clearPicks();
              review.show(finding.key, place);
            }
          }}
          {...(picked && { "data-picked": "" })}
          onPointerEnter={() => onHover(true)}
          onPointerLeave={() => onHover(false)}
          className={`absolute cursor-pointer rounded-[1px] ${picked ? "bg-accent/15 outline-2 outline-accent" : `outline-[1.5px] ${finding.ticked ? "outline-mark outline-dashed" : "outline-ink-muted outline-dotted"}`} ${current && !picked ? "bg-mark-wash" : ""}`}
          style={boxStyle(page, box)}
        />
      ))}
      <PlaceCross
        page={page}
        box={first}
        label={finding.ticked ? `Untick ${finding.text}` : `Tick ${finding.text}`}
        where={`place ${place + 1} of ${finding.places.length}, page ${page.index + 1}`}
        icon={finding.ticked ? "cross" : "tick"}
        shown={shown}
        onPress={() => review.setTicked(finding.key, !finding.ticked)}
        onFocus={() => review.show(finding.key, place)}
        pointer="own"
        onHover={onHover}
      />
    </>
  );
}

/**
 * The open findings review's values on one page, drawn apart from the marks: they are removed only
 * once accepted. Each place is outlined, in dashes while ticked and in grey dots once unticked, and
 * filled while it is the place last gone to. A click on it selects its finding at that place, and
 * its cross unticks the finding, every place of it, or its tick ticks it again.
 */
export function FoundValues({ page, text, review }: { readonly page: PageModel; readonly text: PageText | undefined; readonly review: OpenReview }) {
  const [hovered, setHovered] = useState<string>();
  const pointed = useLinger(hovered);
  if (text === undefined) return null;
  const picked = new Set(review.picks.map(({ key, place }) => `${place}-${key}`));
  return review.findings.flatMap((finding) =>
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
              shown={review.selected?.key === finding.key || pointed === finding.key}
              onHover={(on) => setHovered(on ? finding.key : undefined)}
            />,
          ]
        : [],
    ),
  );
}
