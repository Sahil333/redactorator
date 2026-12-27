import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { PageModel } from "../engine/model/document";
import { pointBox, type Box } from "../engine/model/geometry";
import type { MarkTarget } from "../engine/model/marks";
import { asksToPick } from "./ReviewRow";
import { MIN_BOX_POINTS, type PageTool } from "./marks";
import { pointOnPage } from "./pageGeometry";
import { crossOf, targetUnder, type CrossId, type PageTarget, type PageTargets, type Under } from "./pageTargets";
import type { TextSelecting } from "./useTextSelection";

type Point = readonly [number, number];

interface Drawing {
  readonly from: Point;
  readonly to: Point;
}

/** Where the button went down, in screen CSS pixels, not page points, and what was under it. */
interface Press extends Pick<MouseEvent, "clientX" | "clientY"> {
  readonly under: Under | undefined;
}

const toBox = ([ax, ay]: Point, [bx, by]: Point) =>
  pointBox(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by));

const isMarkable = ({ x0, y0, x1, y1 }: Box) => x1 - x0 >= MIN_BOX_POINTS && y1 - y0 >= MIN_BOX_POINTS;

/**
 * Whether `under` is a ticked place Auto found, from which Select text selects no text. From an
 * unticked place, or one of the more places, which can be any word of the text, it does, as from a mark.
 */
function onFoundValue(under: Under | undefined): boolean {
  if (under?.target.kind !== "found" || under.badge !== undefined) return false;
  const { finding, place, ticked } = under.target;
  return ticked && place < finding.places.length;
}

interface PointerMarkingOptions {
  readonly page: PageModel;
  /** Undefined on the cleaned pages; with "read" a drag makes nothing. */
  readonly tool: PageTool | undefined;
  readonly targets: PageTargets;
  /** The page's part in the document's text selection, which a drag with Select text makes. */
  readonly text: TextSelecting;
  /** A box drawn. */
  readonly onMark: (target: MarkTarget) => void;
  /** The mark or found value pointed at, on itself or its cross, or none. */
  readonly onPoint: (target: PageTarget | undefined) => void;
  /** A click on what was `under` the pointer, or on nothing, or a drag with Select text from a found value; `picks`: a click with Cmd or Ctrl. */
  readonly onPress: (under: Under | undefined, picks: boolean) => void;
}

// A press and release this many CSS pixels apart, or closer, is a click rather than a drag.
const CLICK_SLOP = 3;

/**
 * The mouse on one page, whose surface takes the pointer for its marks, its found values and their
 * crosses (docs/designs/mark-during-review.md, section 4). What is under the pointer as the button
 * goes down decides what the press means: a click acts on it; a drag selects text or draws a box,
 * but for one with Select text that starts on a found value, which selects the value as a click does.
 */
export function usePointerMarking({ page, tool, targets, text, onMark, onPoint, onPress }: PointerMarkingOptions) {
  const [drawing, setDrawing] = useState<Drawing | undefined>(undefined);
  // The cross the pointer is on, as it last moved.
  const [crossUnder, setCrossUnder] = useState<CrossId | undefined>(undefined);
  const pressed = useRef<Press | undefined>(undefined);
  // Whether a click of the click sequence going on was on a cross or a found value: its double-click
  // then marks no word. Decided at each click, which comes after the release for both mouse and touch.
  const sequenceTaken = useRef(false);
  const pressTaken = useRef(false);

  const pointAt = (event: MouseEvent): Point =>
    pointOnPage(page, event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
  const underAt = (event: MouseEvent) => targetUnder(page, targets, event.currentTarget.getBoundingClientRect().width / page.width, ...pointAt(event));

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const under = underAt(event);
    pressed.current = { clientX: event.clientX, clientY: event.clientY, under };
    setCrossUnder(undefined);
    if (tool === "text" && !onFoundValue(under)) {
      text.onPointerDown(event);
      return;
    }
    // A press the tour makes has no pointer to capture (docs/designs/walkthrough.md, section 8).
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    if (tool === "box") setDrawing({ from: pointAt(event), to: pointAt(event) });
  }

  function onPointerMove(event: PointerEvent) {
    if (text.onPointerMove(event)) return;
    if (drawing !== undefined) {
      setDrawing({ ...drawing, to: pointAt(event) });
      return;
    }
    const under = underAt(event);
    setCrossUnder(under?.badge === undefined ? undefined : crossOf(under.target));
    onPoint(under?.target);
  }

  function onPointerUp(event: PointerEvent) {
    const press = pressed.current;
    pressed.current = undefined;
    setDrawing(undefined);
    if (press === undefined) return;
    const { under } = press;
    const clicked = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) <= CLICK_SLOP;
    // A click on a cross presses it, and makes no text mark of a jitter across letters.
    if (clicked && under?.badge !== undefined) text.onPointerCancel();
    else text.onPointerUp();
    pressTaken.current = under !== undefined && (under.badge !== undefined || onFoundValue(under));
    if (clicked || (tool === "text" && onFoundValue(under))) {
      onPress(under, clicked && asksToPick(event));
      return;
    }
    const box = drawing && toBox(drawing.from, drawing.to);
    if (box !== undefined && isMarkable(box)) onMark({ kind: "box", page: page.index, box });
  }

  const drawn = drawing && toBox(drawing.from, drawing.to);
  return {
    drawn: drawn === undefined ? [] : [drawn],
    /** Whether the pointer is on a cross, which shows the pointer's hand. */
    overCross: crossUnder !== undefined && targets.crosses.has(crossUnder),
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      /** A click: the first of a sequence starts it afresh, a later one adds to it. */
      onClick: (event: MouseEvent) => {
        sequenceTaken.current = pressTaken.current || (event.detail > 1 && sequenceTaken.current);
      },
      onDoubleClick: (event: MouseEvent) => {
        if (tool === "text" && !sequenceTaken.current) text.onDoubleClick(event);
      },
      onPointerCancel: () => {
        pressed.current = undefined;
        text.onPointerCancel();
        setDrawing(undefined);
      },
      onPointerLeave: () => {
        setCrossUnder(undefined);
        onPoint(undefined);
      },
    },
  };
}
