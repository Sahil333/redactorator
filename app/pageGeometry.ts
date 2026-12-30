// Where a page is on screen: its frame's id, its scale, and screen points as points on the page.
import { createContext } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box, PageIndex, Quad } from "../engine/model/geometry";

// PDF points are 1/72 inch and CSS pixels 1/96 inch, so this shows a page at its printed size.
export const CSS_PIXELS_PER_POINT = 96 / 72;

// A page is never drawn at more pixels than this: an image file of 40 million pixels is a page of as
// many points, which a screen of pixel ratio 2 would otherwise draw at 284 million (owner, 16 December 2026).
const MOST_DRAWN_PIXELS = 50_000_000;

/**
 * Pixels a point a page is drawn at, `detail` times its printed size at the screen's pixel ratio,
 * lowered so that the drawing holds at most 50 million pixels. Marks and selections are placed as
 * shares of the page, so they land on the same pixels at any scale.
 */
export function drawingScale(page: Pick<PageModel, "width" | "height">, detail: number): number {
  return Math.min(CSS_PIXELS_PER_POINT * devicePixelRatio * detail, Math.sqrt(MOST_DRAWN_PIXELS / (page.width * page.height)));
}

/** The id of a page's frame, which the page list and the list of values link to. */
export const pageFrameId = (page: PageIndex) => `page-${page + 1}`;

/** CSS pixels per PDF point that pages are shown at, fitted to the pane or zoomed. */
export const PageScale = createContext(CSS_PIXELS_PER_POINT);

/** The scale that fits `pages` into `width` CSS pixels, never above their printed size. */
export function fittingScale(pages: readonly PageModel[], width: number): number {
  const widest = Math.max(...pages.map((page) => page.width));
  return Math.min(CSS_PIXELS_PER_POINT, width / widest);
}

/** A point on screen as points on `page`, whose frame is at `rect`, kept on the page. */
export function pointOnPage(page: PageModel, rect: DOMRect, x: number, y: number): readonly [number, number] {
  const clamp = (value: number, limit: number) => Math.min(Math.max(value, 0), limit);
  const scale = rect.width / page.width;
  return [clamp((x - rect.left) / scale, page.width), clamp((y - rect.top) / scale, page.height)];
}

// Boxes are placed as shares of the page, so they follow it at whatever scale it is shown.
export const boxStyle = (page: PageModel, box: Box) => ({
  left: `${(box.x0 / page.width) * 100}%`,
  top: `${(box.y0 / page.height) * 100}%`,
  width: `${((box.x1 - box.x0) / page.width) * 100}%`,
  height: `${((box.y1 - box.y0) / page.height) * 100}%`,
});

/**
 * A box that leans, as a word of a tilted scan does: placed at its upper start, as long as its
 * upper edge and as high as its start edge, turned with its line. Shares of the page, as `boxStyle`.
 */
export function quadStyle(page: PageModel, [start, end, , lowerStart]: Quad) {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const height = Math.hypot(lowerStart[0] - start[0], lowerStart[1] - start[1]);
  return {
    left: `${(start[0] / page.width) * 100}%`,
    top: `${(start[1] / page.height) * 100}%`,
    width: `${(length / page.width) * 100}%`,
    height: `${(height / page.height) * 100}%`,
    transform: `rotate(${Math.atan2(end[1] - start[1], end[0] - start[0])}rad)`,
    transformOrigin: "0 0",
  };
}

/** The panel at the right, which has the list of values. */
export const SIDE_PANEL_ID = "side-panel";

/** Moves focus to the heading of the panel at the right, so a screen reader names it. */
export const focusSidePanel = () => document.querySelector<HTMLElement>(`#${SIDE_PANEL_ID} h2`)?.focus();

/** Names the element that shows a mark's first box. */
export const markElementId = (mark: number) => `mark-${mark}`;

/** The DOM id of the first box of a found value's `place`th place, while its page's text is drawn. */
export const findingPlaceId = (key: string, place: number) => `finding-${place}-${key}`;

/** The DOM id of the row of the value `key` in the list. */
export const rowId = (key: string) => `row-${key}`;

/** Scrolls a panel's row to the top of its list, or as near as the list's end allows. */
export const showRowAtTop = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start", inline: "nearest" });

/** The frame of a page, to go to while a place on it is not drawn; none for a text, whose one sheet is no nearer to the place. */
export const frameToShow = (page: PageIndex) => document.querySelector(`#${pageFrameId(page)}:not(:has([data-sheet]))`);

/** Brings a found value's place to the middle of the pages pane, or its page's top while the page's text is not drawn. */
export const showFindingPlace = (key: string, place: number, page: PageIndex) =>
  (document.getElementById(findingPlaceId(key, place)) ?? frameToShow(page))?.scrollIntoView({ block: "center", inline: "nearest" });

/** Brings a mark to the middle of the pages pane, so it is seen however long its page is. */
export const showMark = (mark: number) =>
  document.getElementById(markElementId(mark))?.scrollIntoView({ block: "center", inline: "nearest" });

/** The space a place needs under it to be clear of the pill of the values picked to merge, also where that stands over the zoom controls, in CSS pixels. */
const PILL_ROOM = 120;

/** Brings the place drawn as `id` into view as `showIfOutOfView` does, or its page while it is not drawn. */
export const showPlace = (id: string, page: PageIndex) => showIfOutOfView(document.getElementById(id) ?? frameToShow(page));

/** Brings a place to the middle of the pages pane; one that is all in view already stays where it is. */
export function showIfOutOfView(place: Element | null) {
  const pane = document.querySelector("main")?.getBoundingClientRect();
  const at = place?.getBoundingClientRect();
  if (at === undefined || pane === undefined) return;
  if (at.top < pane.top || at.bottom > pane.bottom - PILL_ROOM || at.left < pane.left || at.right > pane.right) place?.scrollIntoView({ block: "center", inline: "nearest" });
}
