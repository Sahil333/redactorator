import type { PageIndex } from "../engine/model/geometry";
import { plural } from "./marks";

/** The place a step of `by` from `at` goes to among `count`, round from either end; the first step goes to the first place, or back to the last. */
export const stepFrom = (at: number | undefined, by: number, count: number) => (at === undefined ? (by > 0 ? 0 : count - 1) : (at + by + count) % count);

/**
 * "3 places", or "Place 2 of 3" while one of them is shown. With `hidden`, the places ticked: "1 of
 * 3 places" while some are left visible, and "3 places, left visible" while none is ticked.
 */
function placesText(count: number, at: number | undefined, hidden = count): string {
  if (at !== undefined) return `Place ${at + 1} of ${count}`;
  if (hidden === count) return plural(count, "place");
  return hidden === 0 ? `${plural(count, "place")}, left visible` : `${hidden} of ${plural(count, "place")}`;
}

/**
 * `placesText`, in the room its longest form takes, so what follows it, the arrows, stays under the
 * pointer as the text changes. The longest form is drawn hidden, beside the text and out of its
 * text content.
 */
export function PlacesCount({ count, at, hidden }: { readonly count: number; readonly at: number | undefined; readonly hidden?: number }) {
  const [stepping, resting] = [placesText(count, count - 1), placesText(count, undefined, hidden)];
  return (
    <span
      data-widest={stepping.length >= resting.length ? stepping : resting}
      className="inline-grid tabular-nums after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-widest)]"
    >
      <span className="col-start-1 row-start-1">{placesText(count, at, hidden)}</span>
    </span>
  );
}

export const stepArrows = {
  previous: { label: "Previous", path: "m6 12 4-4 4 4", by: -1 },
  next: { label: "Next", path: "m6 8 4 4 4-4", by: 1 },
} as const;

export function StepArrow({ path }: { readonly path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={path} />
    </svg>
  );
}

interface PlaceStepsProps {
  /** What the row's places are of, for the arrows' names. */
  readonly name: string;
  readonly count: number;
  /** The place shown, while one is. */
  readonly at: number | undefined;
  /** Its page, said to a screen reader with the place. */
  readonly page: PageIndex | undefined;
  readonly onStep: (at: number) => void;
}

/**
 * A row's up and down arrows that step through its places, hidden until the row is hovered or
 * holds focus and always in the tab order; none for a row with one place.
 */
export function PlaceSteps({ name, count, at, page, onStep }: PlaceStepsProps) {
  if (count < 2) return null;
  return (
    <>
      {[stepArrows.previous, stepArrows.next].map((arrow) => (
        <button
          key={arrow.label}
          type="button"
          aria-label={`${arrow.label} place of ${name}`}
          title={`${arrow.label} place`}
          onClick={() => onStep(stepFrom(at, arrow.by, count))}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-paper-sunk hover:text-ink focus-visible:opacity-100"
        >
          <StepArrow path={arrow.path} />
        </button>
      ))}
      <span aria-live="polite" className="sr-only">
        {at === undefined || page === undefined ? "" : `${placesText(count, at)}, page ${page + 1}`}
      </span>
    </>
  );
}
