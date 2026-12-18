import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { PageModel } from "../engine/model/document";
import { pointBox, type Box } from "../engine/model/geometry";
import { contains } from "../engine/model/pageText";
import { boxesOn, type Mark, type MarkTarget } from "../engine/model/marks";
import { MIN_BOX_POINTS, type Tool } from "./marks";
import { pointOnPage } from "./pageGeometry";
import { onCross } from "./PlaceCross";

type Point = readonly [number, number];

interface Drawing {
  readonly from: Point;
  readonly to: Point;
}

const toBox = ([ax, ay]: Point, [bx, by]: Point) =>
  pointBox(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));

interface PointerMarkingOptions {
  readonly page: PageModel;
  /** Undefined while the page takes no marks. */
  readonly tool: Tool | undefined;
  readonly marks: readonly Mark[];
  readonly highlighted: Mark["id"] | undefined;
  readonly onMark: (target: MarkTarget) => void;
  readonly onHighlight: (mark: Mark["id"] | undefined) => void;
  /** A click that did not drag: the mark under it, or none. */
  readonly onSelect: (mark: Mark["id"] | undefined) => void;
  /** The marks whose cross shows. Their crosses take no pointer, so the surface does it for them. */
  readonly crosses: ReadonlySet<Mark["id"]>;
  /** A click on a mark's cross. */
  readonly onRemove: (mark: Mark) => void;
}

// A press and release this many CSS pixels apart, or closer, is a click rather than a drag.
const CLICK_SLOP = 3;

/**
 * The mouse on one page: drawing a box with the Draw box tool, pointing at a mark to highlight it,
 * clicking it to select it, and clicking its cross to remove it. A drag that starts on a cross
 * selects text or draws a box as anywhere else.
 */
export function usePointerMarking({ page, tool, marks, highlighted, onMark, onHighlight, onSelect, crosses, onRemove }: PointerMarkingOptions) {
  const [drawing, setDrawing] = useState<Drawing | undefined>(undefined);
  // The mark whose cross the pointer is on, as it last moved.
  const [crossUnder, setCrossUnder] = useState<Mark["id"] | undefined>(undefined);
  // Where the button went down, in screen CSS pixels, not page points.
  const pressedAt = useRef<Pick<MouseEvent, "clientX" | "clientY"> | undefined>(undefined);
  // Whether a click of the click sequence going on pressed a cross: its double-click then marks no
  // word. Decided at each click, which comes after the release for both mouse and touch.
  const crossPressed = useRef(false);
  const pressedCrossNow = useRef(false);

  const pointAt = (event: MouseEvent): Point =>
    pointOnPage(page, event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
  const markAt = (point: Point) => marks.find((mark) => boxesOn(mark.target, page.index).some((box) => contains(box, ...point)))?.id;
  /** The mark whose shown cross is under the pointer. */
  const crossAt = (event: MouseEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = rect.width / page.width;
    // The last cross is drawn on top.
    return marks.findLast((mark) => {
      const [first] = boxesOn(mark.target, page.index);
      return crosses.has(mark.id) && first !== undefined && onCross(page, first, scale, event.clientX - rect.left, event.clientY - rect.top);
    });
  };

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    pressedAt.current = { clientX: event.clientX, clientY: event.clientY };
    setCrossUnder(undefined);
    if (tool !== "box") return;
    const point = pointAt(event);
    setDrawing({ from: point, to: point });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent) {
    const point = pointAt(event);
    if (drawing !== undefined) {
      setDrawing({ ...drawing, to: point });
      return;
    }
    const cross = crossAt(event);
    if (cross?.id !== crossUnder) setCrossUnder(cross?.id);
    const under = cross?.id ?? markAt(point);
    if (under !== highlighted) onHighlight(under);
  }

  /** Whether the release ends a press that did not drag. */
  function isClick(event: PointerEvent): boolean {
    const pressed = pressedAt.current;
    return pressed !== undefined && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) <= CLICK_SLOP;
  }

  function onPointerUp(event: PointerEvent) {
    setDrawing(undefined);
    const click = isClick(event);
    pressedAt.current = undefined;
    const cross = click ? crossAt(event) : undefined;
    if (cross !== undefined) {
      pressedCrossNow.current = true;
      setCrossUnder(undefined);
      onRemove(cross);
      return;
    }
    const box = drawing && toBox(drawing.from, drawing.to);
    if (box && box.x1 - box.x0 >= MIN_BOX_POINTS && box.y1 - box.y0 >= MIN_BOX_POINTS) {
      onMark({ kind: "box", page: page.index, box });
    }
    if (click) onSelect(markAt(pointAt(event)));
  }

  const drawn = drawing && toBox(drawing.from, drawing.to);
  return {
    drawn: drawn === undefined ? [] : [drawn],
    /** Whether the pointer is on a mark's cross, which shows the pointer's hand. */
    overCross: crossUnder !== undefined && crosses.has(crossUnder) && marks.some((mark) => mark.id === crossUnder),
    /** Whether a release presses a mark's cross, so the text selection makes nothing of it. */
    pressesCross: (event: PointerEvent) => isClick(event) && crossAt(event) !== undefined,
    /** Whether a double-click is the second half of a click that pressed a cross. */
    endsCrossPress: () => crossPressed.current,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      /** A click: the first of a sequence starts it afresh, a later one adds to it. */
      onClick: (event: MouseEvent) => {
        crossPressed.current = pressedCrossNow.current || (event.detail > 1 && crossPressed.current);
        pressedCrossNow.current = false;
      },
      onPointerCancel: () => {
        pressedAt.current = undefined;
        setDrawing(undefined);
      },
      onPointerLeave: () => {
        setCrossUnder(undefined);
        onHighlight(undefined);
      },
    },
  };
}
