import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { Finding, FindingPlace } from "../engine/model/findings";
import type { Box } from "../engine/model/geometry";
import { isJoiner } from "../engine/model/match";
import { charAt, rangeBoxes, rangeText } from "../engine/model/pageText";
import { numberedPlaces } from "./foundPlaces";
import { boxStyle, findingPlaceId, pointOnPage } from "./pageGeometry";
import { isTextField } from "./useUndoKeys";

type Edge = "start" | "end";

interface EdgeHandlesProps {
  readonly page: PageModel;
  readonly text: PageText;
  /** The selected finding, whose spans on this page get handles. */
  readonly finding: Finding;
  /** Which of its places was gone to last; undefined once that place has left it. */
  readonly shownPlace: number | undefined;
  /** Whether the start handle of `shownPlace` takes focus once it is there. */
  readonly takesFocus: boolean;
  /** It has: focus is taken once, not again when the handles leave the page and come back. */
  readonly onFocused: () => void;
  /** Moves the edges of the finding's `place`th place to `span`; `nudged`, one edge a letter from the keyboard. */
  readonly onEdges: (place: number, span: FindingPlace, nudged: boolean) => void;
  readonly moving: EdgeMoving;
}

/**
 * Whether a step of an edge can stop at the character at `offset`: it is drawn, and is no space
 * nor joiner. A dash between two digits is no part of the value's normalised text, so an edge
 * stopped on it would not move.
 */
const isLetter = (text: PageText, offset: number): boolean => {
  const char = text.chars[offset];
  return char?.box !== undefined && !isJoiner(char.c);
};

/** The nearest letter from `offset` in `step`'s direction, `offset` itself excluded. */
function nextLetter(text: PageText, offset: number, step: 1 | -1): number | undefined {
  for (let at = offset + step; at >= 0 && at < text.chars.length; at += step) if (isLetter(text, at)) return at;
  return undefined;
}

/** The span with `edge` moved one letter in `step`'s direction; undefined where it can go no further, or would leave nothing. */
function stepped(text: PageText, span: FindingPlace, edge: Edge, step: 1 | -1): FindingPlace | undefined {
  if (edge === "start") {
    const start = nextLetter(text, span.start, step);
    return start === undefined || start >= span.end ? undefined : { ...span, start };
  }
  const last = nextLetter(text, span.end - 1, step);
  return last === undefined || last < span.start ? undefined : { ...span, end: last + 1 };
}

/** The span with `edge` at the letter `offset`; undefined when that would leave nothing. */
function movedTo(span: FindingPlace, edge: Edge, offset: number): FindingPlace | undefined {
  if (edge === "start") return offset < span.end ? { ...span, start: offset } : undefined;
  return offset >= span.start ? { ...span, end: offset + 1 } : undefined;
}

const steps: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };

// How far, in CSS pixels, an edge handle takes the pointer on either side of its edge.
const HANDLE_REACH = 5;

// Handles are placed as shares of the page, as the marks are.
const handleStyle = (page: PageModel, box: Box, edge: Edge) => ({
  width: HANDLE_REACH * 2,
  left: `calc(${((edge === "start" ? box.x0 : box.x1) / page.width) * 100}% - ${HANDLE_REACH}px)`,
  top: `${(box.y0 / page.height) * 100}%`,
  height: `${((box.y1 - box.y0) / page.height) * 100}%`,
});

// How long after the last arrow press the found value's cross shows again.
const NUDGE_SETTLES_MS = 500;

/**
 * Whether an edge of the selected finding is being moved: from the press of a handle to its release,
 * or until 0.5 seconds after the last arrow press on one. Its cross hides meanwhile (FoundValues).
 */
export function useEdgeMoving() {
  const [moving, setMoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    moving,
    /** A handle was pressed (true) or let go (false). */
    dragging: (on: boolean) => {
      clearTimeout(timer.current);
      setMoving(on);
    },
    nudged: () => {
      clearTimeout(timer.current);
      setMoving(true);
      timer.current = setTimeout(() => setMoving(false), NUDGE_SETTLES_MS);
    },
  };
}

export type EdgeMoving = Omit<ReturnType<typeof useEdgeMoving>, "moving">;

interface HandleProps {
  readonly page: PageModel;
  readonly text: PageText;
  readonly span: FindingPlace;
  readonly edge: Edge;
  readonly box: Box;
  readonly label: string;
  readonly hintId: string;
  /** Given to the handle that takes focus now; hears that it has. */
  readonly onFocused: (() => void) | undefined;
  readonly onDraft: (span: FindingPlace | undefined) => void;
  readonly onEdges: (span: FindingPlace, nudged: boolean) => void;
  readonly moving: EdgeMoving;
}

/** One edge of one place's span: moved a letter at a time from the keyboard, or dragged, which sets the edge where it is let go. */
function Handle({ page, text, span, edge, box, label, hintId, onFocused, onDraft, onEdges, moving }: HandleProps) {
  const ref = useRef<HTMLDivElement>(null);
  /** While dragging: the span as the drag began, and as it is now. */
  const dragged = useRef<{ readonly from: FindingPlace; readonly to: FindingPlace } | undefined>(undefined);
  useEffect(() => {
    if (onFocused === undefined) return;
    // The handle can come late, once its page's text is read: a type being typed meanwhile is not cut off.
    if (!isTextField(document.activeElement)) ref.current?.focus();
    onFocused();
  }, [onFocused]);

  function onKeyDown(event: KeyboardEvent) {
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    moving.nudged();
    const next = stepped(text, span, edge, step);
    if (next !== undefined) onEdges(next, true);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const frame = event.currentTarget.parentElement?.getBoundingClientRect();
    const drag = dragged.current;
    if (drag === undefined || frame === undefined) return;
    const at = charAt(text, ...pointOnPage(page, frame, event.clientX, event.clientY));
    const to = at === undefined ? undefined : movedTo(drag.from, edge, at);
    if (to === undefined) return;
    dragged.current = { from: drag.from, to };
    onDraft(to);
  }

  function onPointerUp() {
    const drag = dragged.current;
    dragged.current = undefined;
    moving.dragging(false);
    onDraft(undefined);
    if (drag !== undefined && (drag.to.start !== drag.from.start || drag.to.end !== drag.from.end)) onEdges(drag.to, false);
  }

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-describedby={hintId}
      aria-valuemin={edge === "start" ? 0 : span.start + 1}
      aria-valuemax={edge === "start" ? span.end - 1 : text.chars.length}
      aria-valuenow={edge === "start" ? span.start : span.end}
      aria-valuetext={rangeText(text, span.start, span.end)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        // A drag the tour makes has no pointer to capture (docs/designs/walkthrough.md, section 8).
        if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = { from: span, to: span };
        moving.dragging(true);
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Over the crosses: that of the value a line below can reach this handle (docs/designs/mark-during-review.md, section 4).
      className="group absolute z-10 flex cursor-ew-resize touch-none justify-center outline-none"
      style={handleStyle(page, box, edge)}
    >
      {/* No box around the handle, which would cover the letters beside it: with keyboard focus the bar grows thicker. */}
      <span aria-hidden="true" className="h-full w-0.5 rounded-full bg-accent group-focus-visible:w-[5px]" />
    </div>
  );
}

/** Where showFindingPlace finds a place, brought into view as it first shows, also when its page's text arrives only after a step went there. */
function PlaceInView({ id, page, box }: { readonly id: string; readonly page: PageModel; readonly box: Box }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  return <div ref={ref} id={id} aria-hidden="true" className="pointer-events-none absolute" style={boxStyle(page, box)} />;
}

/**
 * The selected finding's edge handles at each of its places on this page, those Auto did not find too, over the span it marks
 * there, and the span outlined. A move at one place applies at every place where the text it moves
 * over is next to that edge.
 */
export function EdgeHandles({ page, text, finding, shownPlace, takesFocus, onFocused, onEdges, moving }: EdgeHandlesProps) {
  const hintId = useId();
  const [draft, setDraft] = useState<{ readonly at: number; readonly span: FindingPlace } | undefined>(undefined);
  const places = numberedPlaces(finding);
  if (!places.some(({ span }) => span.page === page.index)) return null;
  return (
    <>
      {places.flatMap(({ number: at, place: from, span: marked }) => {
        if (marked.page !== page.index) return [];
        // Keyed by the place before any move, so each handle keeps its own while the spans change.
        const id = `${from.start}-${from.end}`;
        const span = draft?.at === at ? draft.span : marked;
        const boxes = rangeBoxes(text, span.start, span.end);
        const first = boxes[0];
        const last = boxes.at(-1);
        if (first === undefined || last === undefined) return [];
        const place = `of the finding, place ${at + 1} of ${places.length}`;
        const shared = { page, text, span, hintId, onDraft: (next: FindingPlace | undefined) => setDraft(next && { at, span: next }), onEdges: (next: FindingPlace, nudged: boolean) => onEdges(at, next, nudged), moving };
        return [
          ...boxes.map((box, index) => (
            <div
              key={`${id}-${index}`}
              aria-hidden="true"
              data-edges=""
              className="pointer-events-none absolute rounded-[1px] outline-2 outline-accent"
              style={boxStyle(page, box)}
            />
          )),
          // An unticked value is not drawn (FoundValues), so its place gone to is kept in view here.
          ...(at === shownPlace && !finding.ticked ? [<PlaceInView key={`${finding.key}-${id}`} id={findingPlaceId(finding.key, at)} page={page} box={first} />] : []),
          <Handle key={`${id}-start`} {...shared} edge="start" box={first} label={`Start ${place}`} onFocused={at === shownPlace && takesFocus ? onFocused : undefined} />,
          <Handle key={`${id}-end`} {...shared} edge="end" box={last} label={`End ${place}`} onFocused={undefined} />,
        ];
      })}
      <p id={hintId} className="sr-only">
        Left and Right arrows move this edge by one letter or digit.
      </p>
    </>
  );
}
