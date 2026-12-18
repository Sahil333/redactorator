import { use, useEffect, useState } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { PageScale } from "./pageGeometry";

const icons = {
  cross: "M5 5l6 6M11 5l-6 6",
  tick: "M4 8.5l2.5 2.5L12 5.5",
} as const;

// The cross's size and its gap above the box, in CSS pixels; the page's surface finds a mark's cross by them.
const SIZE = 24;
const GAP = 2;

type Middle = readonly [x: number, y: number];

/** The middle of the cross of `box`, in CSS pixels from the page's top-left at `scale` CSS pixels a point: above the box's end, clear of the box and of a selected value's end edge handle. */
const aboveEnd = (box: Box, scale: number): Middle => [box.x1 * scale, box.y0 * scale - GAP - SIZE / 2];

/**
 * The middle of a mark's cross: above the box's end, but kept on the page, where the page's surface
 * takes the pointer for it. Near the page's top it comes down over the box's corner, and a drag
 * that starts there still draws or selects.
 */
function onPageAboveEnd(page: PageModel, box: Box, scale: number): Middle {
  const half = SIZE / 2;
  const [x, y] = aboveEnd(box, scale);
  return [Math.min(Math.max(x, half), page.width * scale - half), Math.max(y, half)];
}

/** Whether the point (x, y), in CSS pixels from the page's top-left, is on the cross of the mark whose first box is `box`. */
export function onCross(page: PageModel, box: Box, scale: number, x: number, y: number): boolean {
  const [middleX, middleY] = onPageAboveEnd(page, box, scale);
  return Math.hypot(x - middleX, y - middleY) <= SIZE / 2;
}

type PlaceCrossProps = {
  readonly page: PageModel;
  /** The first box of the mark or found value at this place: the button sits just above its top-right corner (`aboveEnd`; a mark's, kept on the page). */
  readonly box: Box;
  readonly label: string;
  /** Where it is, said after its name, as several crosses can share one: "place 2 of 3, page 1". */
  readonly where: string;
  readonly icon: keyof typeof icons;
  /** Shown while its mark or value is pointed at, clicked or highlighted; otherwise only with keyboard focus. */
  readonly shown: boolean;
  /** Pressed; `byKeyboard` when it had keyboard focus, which then needs a place to go once it is gone. */
  readonly onPress: (byKeyboard: boolean) => void;
  /** Keyboard focus came to it: its row is highlighted, as a click on the page does. A mouse press takes focus too, and does not count. */
  readonly onFocus: () => void;
} & (
  /**
   * "page": a mark's cross, which takes no pointer: the page's surface under it does, so a drag that
   * starts on it still selects text or draws a box, and a click on it presses it (usePointerMarking).
   * "own": a found value's cross, on pages that take no marks, which takes the pointer itself.
   */
  { readonly pointer: "page" } | { readonly pointer: "own"; readonly onHover: (on: boolean) => void }
);

// How long a cross stays after the pointer leaves its mark or value, so the pointer can reach it.
const LINGER_MS = 400;

/** `pointed`, and for a moment after it becomes undefined the one pointed at before. */
export function useLinger<T>(pointed: T | undefined): T | undefined {
  const [kept, setKept] = useState(pointed);
  if (pointed !== undefined && pointed !== kept) setKept(pointed);
  useEffect(() => {
    if (pointed !== undefined) return;
    const timer = setTimeout(() => setKept(undefined), LINGER_MS);
    return () => clearTimeout(timer);
  }, [pointed]);
  return pointed ?? kept;
}

/**
 * The button over a mark or found value on its page that removes, unticks or ticks it again, as its
 * row's control does. A mark's cross never takes the pointer, which the page's surface takes for it;
 * a found value's takes it only while shown. Either stays in the tab order and shows with keyboard
 * focus.
 */
export function PlaceCross({ page, box, label, where, icon, shown, onPress, onFocus, ...pointer }: PlaceCrossProps) {
  const takes = pointer.pointer === "own" && shown;
  const scale = use(PageScale);
  const [middleX, middleY] = pointer.pointer === "page" ? onPageAboveEnd(page, box, scale) : aboveEnd(box, scale);
  return (
    <button
      type="button"
      data-place-cross=""
      aria-label={label}
      aria-description={where}
      title={label}
      onClick={(event) => onPress(event.currentTarget.matches(":focus-visible"))}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) onFocus();
      }}
      {...(pointer.pointer === "own" && { onPointerEnter: () => pointer.onHover(true), onPointerLeave: () => pointer.onHover(false) })}
      className={`absolute z-10 grid place-items-center rounded-full border border-rule bg-paper-raised text-ink shadow-sm hover:bg-paper-sunk ${takes ? "" : "pointer-events-none"} ${shown ? "" : "opacity-0 focus-visible:opacity-100"}`}
      style={{ left: middleX - SIZE / 2, top: middleY - SIZE / 2, width: SIZE, height: SIZE }}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={icons[icon]} />
      </svg>
    </button>
  );
}
