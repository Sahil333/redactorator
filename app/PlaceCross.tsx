import { use, useEffect, useState } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { PageScale } from "./pageGeometry";

// The cross's circle and the area that takes its clicks, in CSS pixels; the page's surface finds a cross by the area.
const BADGE = 14;
const AREA = 24;

/** The area of a cross, in CSS pixels from its page's top-left, and where its circle is in it. */
interface CrossArea {
  readonly left: number;
  readonly top: number;
  readonly circle: { readonly left: number; readonly top: number };
}

/**
 * Where the cross of the mark or found value whose first box on `page` is `box` takes its clicks,
 * at `scale` CSS pixels a point: up and to the right of the box, its corner on the box's upper end;
 * down and to the right where the page has no room above; and moved in at the page's sides. The
 * circle is in the area's own corner, by the box's.
 */
export function crossArea(page: PageModel, box: Box, scale: number): CrossArea {
  const onPage = (at: number, size: number) => Math.min(Math.max(at, 0), size * scale - AREA);
  const above = box.y0 * scale >= AREA;
  const left = onPage(box.x1 * scale, page.width);
  const top = onPage(above ? box.y0 * scale - AREA : box.y1 * scale, page.height);
  return { left, top, circle: { left: Math.min(box.x1 * scale - left, AREA - BADGE), top: above ? AREA - BADGE : 0 } };
}

/** Whether the point (x, y), in CSS pixels from the page's top-left, is in the area of the cross of the mark or found value whose first box is `box`. */
export function onCross(page: PageModel, box: Box, scale: number, x: number, y: number): boolean {
  const { left, top } = crossArea(page, box, scale);
  return x >= left && x <= left + AREA && y >= top && y <= top + AREA;
}

interface PlaceCrossProps {
  readonly page: PageModel;
  /** The first box of the mark or found value at this place, which the cross sits diagonally above the end of (crossArea). */
  readonly box: Box;
  readonly label: string;
  /** A cross that unticks, the default, or a tick that ticks a place left visible. */
  readonly icon?: "cross" | "tick";
  /** Where it is, said after its name, as several crosses can share one: "place 2 of 3, page 1". */
  readonly where: string;
  /** The background class of its outline's colour: a mark's red, or blue for a new mark or a found value picked to merge. */
  readonly colour: string;
  /** Shown while its mark or value is pointed at, clicked or highlighted; otherwise only with keyboard focus. */
  readonly shown: boolean;
  /** Pressed by the keyboard, whose focus needs a place to go once it is gone, or by a screen reader. */
  readonly onPress: (byKeyboard: boolean) => void;
  /** Keyboard focus came to it: its row is highlighted, as a click on the page does. */
  readonly onFocus: () => void;
}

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
 * The cross diagonally above the end of a mark or found value on its page, a small circle in its outline's
 * colour that removes or unticks it, as its row's control does. Its click area is wider than the
 * circle. It never takes the pointer: the page's surface under it does, so a drag that starts on it
 * still selects text or draws a box, and a click on it presses it (usePointerMarking). It stays in
 * the tab order and shows with keyboard focus.
 */
export function PlaceCross({ page, box, label, icon = "cross", where, colour, shown, onPress, onFocus }: PlaceCrossProps) {
  const { left, top, circle } = crossArea(page, box, use(PageScale));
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
      className={`pointer-events-none absolute z-10 ${shown ? "" : "opacity-0 focus-visible:opacity-100"}`}
      style={{ left, top, width: AREA, height: AREA }}
    >
      <span aria-hidden="true" data-badge="" className={`absolute grid place-items-center rounded-full text-white ${colour}`} style={{ ...circle, width: BADGE, height: BADGE }}>
        <svg viewBox="0 0 16 16" className="size-2.5 fill-none stroke-current stroke-[2.5] [stroke-linecap:round]">
          <path d={icon === "tick" ? "M3.5 8.5l3 3 6-7" : "M4 4l8 8M12 4l-8 8"} />
        </svg>
      </span>
    </button>
  );
}
