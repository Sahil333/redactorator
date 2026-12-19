import { use, useEffect, useState } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { PageScale } from "./pageGeometry";

// The cross's square and the area around it that takes its clicks, in CSS pixels; the page's surface finds a mark's cross by the area.
const BADGE = 14;
const AREA = 24;

type Middle = readonly [x: number, y: number];

/** The middle of the cross of `box`, in CSS pixels from the page's top-left at `scale` CSS pixels a point: on the box's top-right corner. */
const onCorner = (box: Box, scale: number): Middle => [box.x1 * scale, box.y0 * scale];

/**
 * The middle of a mark's cross: on the box's top-right corner, but with its area kept on the page,
 * where the page's surface takes the pointer for it. At the page's edge it comes in over the box.
 */
function onPageCorner(page: PageModel, box: Box, scale: number): Middle {
  const half = AREA / 2;
  const [x, y] = onCorner(box, scale);
  return [Math.min(Math.max(x, half), page.width * scale - half), Math.max(y, half)];
}

/** Whether the point (x, y), in CSS pixels from the page's top-left, is in the area of the cross of the mark whose first box is `box`. */
export function onCross(page: PageModel, box: Box, scale: number, x: number, y: number): boolean {
  const [middleX, middleY] = onPageCorner(page, box, scale);
  return Math.abs(x - middleX) <= AREA / 2 && Math.abs(y - middleY) <= AREA / 2;
}

/** The cross's colour, its outline's: a mark's red, or blue for a new mark or a found value picked to merge. */
const tones = { mark: "bg-mark", accent: "bg-accent" } as const;

type PlaceCrossProps = {
  readonly page: PageModel;
  /** The first box of the mark or found value at this place: the cross sits on its top-right corner (a mark's, with its area kept on the page). */
  readonly box: Box;
  readonly label: string;
  /** Where it is, said after its name, as several crosses can share one: "place 2 of 3, page 1". */
  readonly where: string;
  readonly tone: keyof typeof tones;
  /** Shown while its mark is pointed at, clicked or highlighted, or its found value is pointed at and not selected; otherwise only with keyboard focus. */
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
 * The cross on the top-right corner of a mark or found value on its page, a small square in its
 * outline's colour, that removes or unticks it, as its row's control does. Its click area is wider
 * than the square. A mark's cross never takes the pointer, which the page's surface takes for it; a
 * found value's takes it only while shown. Either stays in the tab order and shows with keyboard
 * focus.
 */
export function PlaceCross({ page, box, label, where, tone, shown, onPress, onFocus, ...pointer }: PlaceCrossProps) {
  const takes = pointer.pointer === "own" && shown;
  const scale = use(PageScale);
  const [middleX, middleY] = pointer.pointer === "page" ? onPageCorner(page, box, scale) : onCorner(box, scale);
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
      className={`absolute z-10 grid place-items-center ${takes ? "" : "pointer-events-none"} ${shown ? "" : "opacity-0 focus-visible:opacity-100"}`}
      style={{ left: middleX - AREA / 2, top: middleY - AREA / 2, width: AREA, height: AREA }}
    >
      <span aria-hidden="true" className={`grid place-items-center rounded-[2px] text-white ${tones[tone]}`} style={{ width: BADGE, height: BADGE }}>
        <svg viewBox="0 0 16 16" className="size-2.5 fill-none stroke-current stroke-[2.5] [stroke-linecap:round]">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </span>
    </button>
  );
}
