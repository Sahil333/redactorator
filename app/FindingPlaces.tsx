// The places of a finding's row (docs/designs/phased-workbench.md, section 3): those Auto found,
// "9 more places", which have one tick for all, and the list of them all, each with its own.
import { useState, type ReactNode } from "react";
import type { PageText } from "../engine/model/document";
import type { Finding, FindingPlace } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { rangeText } from "../engine/model/pageText";
import { placesInOrder } from "./foundPlaces";
import { plural } from "./marks";
import { showFindingPlace } from "./pageGeometry";
import { PlaceArrows, PlaceList, PlacesToggle } from "./PlaceTicks";
import { TickBox } from "./TickBox";

/** The text of the pages read so far, and what asks for another's. */
export interface PageTexts {
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  readonly onNeedText: (page: PageIndex) => void;
}

interface FindingPlacesProps extends PageTexts {
  readonly finding: Finding;
  /** Which of its places was gone to last, by its number, while the row is selected. */
  readonly selectedPlace: number | undefined;
  /** Selects the finding at its place `number`, and leaves focus on the row. */
  readonly onShow: (number: number) => void;
  /** Ticks or unticks some of its places, or its more places. */
  readonly onPlaces: (places: readonly FindingPlace[] | "more", ticked: boolean) => void;
  /** The row's type, before the count of places, and what changes it, after: the room that keeps while hidden leaves no gap between the two. */
  readonly type: ReactNode;
  readonly pencil: ReactNode;
  /** What the row says between its lines and its list of places. */
  readonly children: ReactNode;
}

/** "2 places", or "1 of 2 places" while only some are ticked. */
function foundText(ticks: readonly boolean[]): string {
  const ticked = ticks.filter(Boolean).length;
  const all = plural(ticks.length, "place");
  return ticked === 0 || ticked === ticks.length ? all : `${ticked} of ${all}`;
}

/**
 * The row's line, with its type, how many places Auto found, which opens the list, and the arrows
 * through every place; and under it "9 more places", where the value stands and Auto did not find
 * it. A row left with those alone counts them on its line.
 */
export function FindingPlaces({ finding, selectedPlace, onShow, onPlaces, type, pencil, texts, onNeedText, children }: FindingPlacesProps) {
  const [open, setOpen] = useState(false);
  const { text: name, ticks, more, moreTicks } = finding;
  const places = placesInOrder(finding);
  const at = places.findIndex(({ number }) => number === selectedPlace);
  const selected = at === -1 ? undefined : at;
  const goTo = (index: number) => {
    const to = places[index];
    if (to === undefined) return;
    onShow(to.number);
    showFindingPlace(finding.key, to.number, to.span.page);
  };
  return (
    <>
      <div className="flex min-h-6 items-center gap-1 text-xs text-ink-muted">
        {type}
        <PlacesToggle name={name} words={foundText(ticks.length === 0 ? moreTicks : ticks)} list={places.length < 2 ? undefined : { open, onToggle: () => setOpen((was) => !was) }} />
        {pencil}
        <PlaceArrows name={name} count={places.length} at={selected} page={selected === undefined ? undefined : places[selected]?.span.page} onStep={goTo} />
      </div>
      {ticks.length > 0 && more.length > 0 && (
        <label className="flex min-h-6 w-fit items-center gap-1.5 text-xs text-ink-muted">
          <TickBox
            aria-label={`Hide ${plural(more.length, "more place")} of ${name}`}
            all={moreTicks.every(Boolean)}
            some={moreTicks.some(Boolean)}
            onTick={(ticked) => onPlaces("more", ticked)}
            className="size-3.5 shrink-0 accent-accent"
          />
          {plural(more.length, "more place")}
        </label>
      )}
      {children}
      {open && places.length > 1 && (
        <PlaceList
          name={name}
          places={places.map(({ place, span, ticked }) => {
            const page = texts.get(span.page);
            const text = page === undefined ? name : rangeText(page, span.start, span.end);
            return { id: `${place.page}-${place.start}-${place.end}`, page: span.page, text, pieces: [span], ticked, lost: false };
          })}
          at={selected}
          texts={texts}
          onNeedText={onNeedText}
          disabled={false}
          accent="accent-accent"
          onToggle={(index) => {
            const to = places[index];
            if (to !== undefined) onPlaces([to.place], !to.ticked);
          }}
          onShow={goTo}
        />
      )}
    </>
  );
}
