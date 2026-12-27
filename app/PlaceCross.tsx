import { use, useEffect, useState } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { focusSidePanel, PageScale } from "./pageGeometry";
import type { Badge } from "./useReview";

// A badge's circle and the area that takes its clicks, in CSS pixels; the page's surface finds a badge by the area.
const BADGE = 14;
const AREA = 24;

/** What a place shows to press, by whether it is ticked: the cross that removes its value; left visible, the tick that hides it first, and the cross beside it. */
export const badgesOf = (ticked: boolean): readonly Badge[] => (ticked ? ["cross"] : ["tick", "cross"]);

/** The area of a badge, in CSS pixels from its page's top-left, and where its circle is in it. */
interface BadgeArea {
  readonly left: number;
  readonly top: number;
  readonly circle: { readonly left: number; readonly top: number };
}

/**
 * Where the badge numbered `at` of the mark or found value whose first box on `page` is `box` takes its clicks,
 * at `scale` CSS pixels a point: up and to the right of the box, its corner on the box's upper end;
 * down and to the right where the page has no room above; and moved in at the page's sides. The
 * circle is in the area's own corner, by the box's. A second one stands beside it, to the left where the page ends.
 */
export function badgeArea(page: PageModel, box: Box, scale: number, at = 0): BadgeArea {
  const first = firstArea(page, box, scale);
  const isRoom = first.left + (at + 1) * AREA <= page.width * scale;
  return at === 0 ? first : { ...first, left: first.left + (isRoom ? at : -at) * AREA };
}

function firstArea(page: PageModel, box: Box, scale: number): BadgeArea {
  const onPage = (at: number, size: number) => Math.min(Math.max(at, 0), size * scale - AREA);
  const above = box.y0 * scale >= AREA;
  const left = onPage(box.x1 * scale, page.width);
  const top = onPage(above ? box.y0 * scale - AREA : box.y1 * scale, page.height);
  return { left, top, circle: { left: Math.min(box.x1 * scale - left, AREA - BADGE), top: above ? AREA - BADGE : 0 } };
}

/** Whether the point (x, y), in CSS pixels from the page's top-left, is in the area of `badge` of the mark or found value, `ticked` or left visible, whose first box is `box`. */
export function onBadge(page: PageModel, box: Box, { badge, ticked }: { readonly badge: Badge; readonly ticked: boolean }, scale: number, x: number, y: number): boolean {
  const { left, top } = badgeArea(page, box, scale, badgesOf(ticked).indexOf(badge));
  return x >= left && x <= left + AREA && y >= top && y <= top + AREA;
}

interface PlaceBadgesProps {
  readonly page: PageModel;
  /** The first box of the mark or found value at this place, which its badges sit diagonally above the end of (badgeArea). */
  readonly box: Box;
  /** What it hides or shows, which the badges name: "Remove Jane Roe", "Tick Jane Roe". */
  readonly name: string;
  readonly ticked: boolean;
  /** Where it is, said after its name, as several crosses can share one: "place 2 of 3, page 1". */
  readonly where: string;
  /** The background class of its outline's colour: a mark's red, or blue for a new mark or a found value picked to merge. */
  readonly colour: string;
  /** Shown while its mark or value is pointed at, clicked or highlighted; otherwise only with keyboard focus. */
  readonly shown: boolean;
  /** Resolves once the press is done, which for a removal can be after its page texts are read. */
  readonly onPress: (badge: Badge) => Promise<unknown>;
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

const badges: Readonly<Record<Badge, { readonly verb: string; readonly path: string }>> = {
  cross: { verb: "Remove", path: "M4 4l8 8M12 4l-8 8" },
  tick: { verb: "Tick", path: "M3.5 8.5l3 3 6-7" },
};

/**
 * Moves the focus once a badge pressed by the keyboard is gone: from a tick to the cross of its place, which stays; from a cross,
 * gone with its value, to the next one on the pages, so that one after another can be pressed, or with none left to the list.
 */
function focusAfter(pressed: HTMLElement, badge: Badge): () => void {
  const crosses = () => [...document.querySelectorAll<HTMLElement>('[data-place-cross="cross"]')];
  if (badge === "tick") {
    const cross = pressed.nextElementSibling;
    return () => {
      if (cross instanceof HTMLElement) cross.focus();
    };
  }
  const before = crosses();
  const after = before.slice(before.indexOf(pressed) + 1);
  return () => {
    const next = after.find((each) => each.isConnected) ?? crosses().at(-1);
    if (next === undefined) focusSidePanel();
    else next.focus();
  };
}

/**
 * The badges diagonally above the end of a mark or found value on its page, small circles in its outline's
 * colour: the cross that removes the value, as Remove in its row's menu does, and on a place left visible
 * the tick that hides it, with the cross beside it. The click area of each is wider than its
 * circle. They never take the pointer: the page's surface under them does, so a drag that starts on one
 * still selects text or draws a box, and a click on it presses it (usePointerMarking). They stay in
 * the tab order and show with keyboard focus.
 */
export function PlaceBadges({ page, box, name, ticked, where, colour, shown, onPress, onFocus }: PlaceBadgesProps) {
  const scale = use(PageScale);
  return badgesOf(ticked).map((badge, at) => {
    const { left, top, circle } = badgeArea(page, box, scale, at);
    const label = `${badges[badge].verb} ${name}`;
    return (
      <button
        key={badge}
        type="button"
        data-place-cross={badge}
        aria-label={label}
        aria-description={where}
        title={label}
        onClick={(event) => {
          const refocus = event.currentTarget.matches(":focus-visible") ? focusAfter(event.currentTarget, badge) : undefined;
          void onPress(badge).then(() => refocus && requestAnimationFrame(refocus));
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) onFocus();
        }}
        className={`pointer-events-none absolute z-10 ${shown ? "" : "opacity-0 focus-visible:opacity-100"}`}
        style={{ left, top, width: AREA, height: AREA }}
      >
        <span aria-hidden="true" data-badge="" className={`absolute grid place-items-center rounded-full text-white ${colour}`} style={{ ...circle, width: BADGE, height: BADGE }}>
          <svg viewBox="0 0 16 16" className="size-2.5 fill-none stroke-current stroke-[2.5] [stroke-linecap:round]">
            <path d={badges[badge].path} />
          </svg>
        </span>
      </button>
    );
  });
}
