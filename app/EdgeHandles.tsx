import { use, useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { Edge, FindingPlace } from "../engine/model/findings";
import type { Box } from "../engine/model/geometry";
import { charAt, rangeBoxes, rangeText } from "../engine/model/pageText";
import { LiveEdgeContext } from "./liveEdge";
import { boxStyle, pointOnPage } from "./pageGeometry";
import { isTextField } from "./useUndoKeys";

/** One range of a page whose edges can be moved: a place of the value selected, or its part on this page. */
export interface EdgePlace {
  /** Names it among the places of the page, the same while its edges move. */
  readonly id: string;
  /** Which place it is, after "Start" and "End": "of the finding, place 1 of 3". */
  readonly name: string;
  readonly span: FindingPlace;
  /** The edges it has here: a value that runs over a page's end has one on each page. */
  readonly edges: readonly Edge[];
  /** Given to the place one of whose handles takes the focus once it is there; hears that it has, so focus is taken once. */
  readonly takesFocus?: { readonly edge: Edge; readonly done: () => void };
  /** The row whose name follows the edge; absent for one that has several names. */
  readonly liveRow?: string;
  /** Moves its edges to `span`; `nudged`, from the keyboard. `focus`: the edge whose handle keeps the focus, if one does. */
  readonly onEdges: (span: FindingPlace, nudged: boolean, focus: Edge | undefined) => void;
}

interface EdgeHandlesProps {
  readonly page: PageModel;
  readonly text: PageText;
  /** The places on this page of the value selected. */
  readonly places: readonly EdgePlace[];
  readonly onMoving: OnEdgeMoving;
}

/** Whether a step of an edge can stop at the character at `offset`: it is drawn, and is no space nor dash. It stops at a full stop, which a value can end with. */
const isLetter = (text: PageText, offset: number): boolean => {
  const char = text.chars[offset];
  return char?.box !== undefined && !/[\s\p{Pd}]/u.test(char.c);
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

const other: Readonly<Record<Edge, Edge>> = { start: "end", end: "start" };

// How long after the last arrow press the edge counts as let go: the rows change, and the value's cross shows again.
const NUDGE_SETTLES_MS = 500;

/** Hears whether an edge of the value selected is being moved, from the press of a handle, or of an arrow key on one, until it is let go. Its cross hides meanwhile. */
export type OnEdgeMoving = (moving: boolean) => void;

interface HandleProps {
  readonly page: PageModel;
  readonly text: PageText;
  readonly span: FindingPlace;
  /** The place's id. */
  readonly place: string;
  readonly edge: Edge;
  readonly box: Box;
  readonly label: string;
  readonly hintId: string;
  /** Given to the handle that takes focus now; hears that it has. */
  readonly onFocused: (() => void) | undefined;
  /** The pointer drags the edge to `span`; undefined as it is let go where it began. */
  readonly onDrag: (span: FindingPlace | undefined) => void;
  /** The pointer lets the edge go at `span`. */
  readonly onDrop: (span: FindingPlace) => void;
  /** An arrow key moves the edge, to `span` where it can go on. */
  readonly onNudge: (span: FindingPlace | undefined) => void;
  /** What the arrow keys did counts now: another key was pressed, or the focus left, to the handle of `next` if to one. */
  readonly onSettle: (next?: Edge) => void;
}

/**
 * The edge whose handle has the focus once the rows have changed, as it leaves the handle of `edge`
 * for `to`: the place's other one, or `edge` itself on the way to another place, which a further Tab
 * leads to. Undefined where it leaves the handles.
 */
function handleTaking(to: EventTarget | null, place: string, edge: Edge): Edge | undefined {
  if (!(to instanceof HTMLElement) || to.dataset.edgeOf === undefined) return undefined;
  return to.dataset.edgeOf === place && to.dataset.edge !== edge ? other[edge] : edge;
}

/** One edge of one place's span: moved a letter at a time from the keyboard, or dragged, which sets the edge where it is let go. */
function Handle({ page, text, span, place, edge, box, label, hintId, onFocused, onDrag, onDrop, onNudge, onSettle }: HandleProps) {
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
    if (step === undefined) {
      // Tab counts as the focus leaves, which tells where to.
      if (event.key !== "Tab") onSettle(edge);
      return;
    }
    event.preventDefault();
    onNudge(stepped(text, span, edge, step));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const frame = event.currentTarget.parentElement?.getBoundingClientRect();
    const drag = dragged.current;
    if (drag === undefined || frame === undefined) return;
    const at = charAt(text, ...pointOnPage(page, frame, event.clientX, event.clientY));
    const to = at === undefined ? undefined : movedTo(drag.from, edge, at);
    if (to === undefined) return;
    if (to.start === drag.to.start && to.end === drag.to.end) return;
    dragged.current = { from: drag.from, to };
    onDrag(to);
  }

  function onPointerUp() {
    const drag = dragged.current;
    dragged.current = undefined;
    if (drag !== undefined && (drag.to.start !== drag.from.start || drag.to.end !== drag.from.end)) onDrop(drag.to);
    else onDrag(undefined);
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
        onDrag(span);
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-edge-of={place}
      data-edge={edge}
      onBlur={({ relatedTarget }) => onSettle(handleTaking(relatedTarget, place, edge))}
      // Over the crosses: that of the value a line below can reach this handle (docs/designs/mark-during-review.md, section 4).
      className="group absolute z-10 flex cursor-ew-resize touch-none justify-center outline-none"
      style={handleStyle(page, box, edge)}
    >
      {/* No box around the handle, which would cover the letters beside it: with keyboard focus the bar grows thicker. */}
      <span aria-hidden="true" className="h-full w-0.5 rounded-full bg-accent group-focus-visible:w-[5px]" />
    </div>
  );
}

/** An edge as it is being moved, before the engine hears of it: the place, where it would stand, and, from the keyboard, that it was not let go yet. */
interface Draft {
  readonly place: EdgePlace;
  readonly span: FindingPlace;
  readonly nudged?: Edge;
}

/**
 * The move under way on this page. The pointer's is let go once; the keyboard's counts half a second
 * after the last press, or at once on a click, another key, or when the focus leaves. Meanwhile only
 * the row's name follows it, from outside React's state (`liveEdge.ts`).
 */
function useDraft(text: PageText, onMoving: OnEdgeMoving) {
  const live = use(LiveEdgeContext);
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  // The latest, for the timer and for an unmount, which come between renders.
  const latest = useRef<Draft | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = (next: Draft | undefined) => {
    clearTimeout(timer.current);
    latest.current = next;
    setDraft(next);
    onMoving(next !== undefined);
    const row = next?.place.liveRow;
    live.set(next === undefined || row === undefined ? undefined : { row, text: rangeText(text, next.span.start, next.span.end) });
  };
  /** Lets the keyboard's move go; `focus`: the edge whose handle has the focus then, if one does. */
  function settle(focus?: Edge) {
    const now = latest.current;
    if (now?.nudged === undefined) return;
    show(undefined);
    now.place.onEdges(now.span, true, focus);
  }
  // A press on a control of another row waits for its release: the rows would move from under the pointer.
  const waits = useRef(false);
  const onLeave = useEffectEvent(() => settle());
  const onPress = useEffectEvent((event: Event) => {
    const { target } = event;
    const row = target instanceof Element ? target.closest("a, button, input, select, label")?.closest<HTMLElement>("[data-row]") : undefined;
    waits.current = event.type === "pointerdown" && row !== null && row !== undefined && row.dataset.row !== latest.current?.place.liveRow;
    if (!waits.current) settle();
  });
  useEffect(() => {
    const pressed = (event: Event) => onPress(event);
    // Not at the click: drawn anew during it, a checkbox loses the change the click made.
    for (const type of ["pointerdown", "mouseup"]) addEventListener(type, pressed, { capture: true });
    return () => {
      for (const type of ["pointerdown", "mouseup"]) removeEventListener(type, pressed, { capture: true });
      onLeave();
    };
  }, []);
  return {
    draft,
    drag: (place: EdgePlace, span: FindingPlace | undefined) => show(span && { place, span }),
    drop(place: EdgePlace, span: FindingPlace, edge: Edge) {
      show(undefined);
      place.onEdges(span, false, edge);
    },
    nudge(place: EdgePlace, span: FindingPlace, edge: Edge) {
      show({ place, span, nudged: edge });
      timer.current = setTimeout(() => settle(edge), NUDGE_SETTLES_MS);
    },
    settle(focus?: Edge) {
      if (!waits.current) settle(focus);
    },
  };
}

/**
 * The edge handles of the value selected, found or marked, at each of its places on this page, over
 * the span it hides there, and the span outlined. Let go at one place, an edge moves at each of the
 * row's places that can read as the new text too.
 */
export function EdgeHandles({ page, text, places, onMoving }: EdgeHandlesProps) {
  const hintId = useId();
  const { draft, drag, drop, nudge, settle } = useDraft(text, onMoving);
  if (places.length === 0) return null;
  return (
    <>
      {places.flatMap((place) => {
        const { id, name, span: marked, edges, takesFocus } = place;
        const span = draft?.place.id === id ? draft.span : marked;
        const boxes = rangeBoxes(text, span.start, span.end);
        const first = boxes[0];
        const last = boxes.at(-1);
        if (first === undefined || last === undefined) return [];
        const handle = (edge: Edge, box: Box) => (
          <Handle
            key={`${id}-${edge}`}
            {...{ page, text, span, hintId, edge, box }}
            place={id}
            label={`${edge === "start" ? "Start" : "End"} ${name}`}
            onFocused={takesFocus?.edge === edge ? takesFocus.done : undefined}
            onDrag={(to) => drag(place, to)}
            onDrop={(to) => drop(place, to, edge)}
            onNudge={(to) => nudge(place, to ?? span, edge)}
            onSettle={settle}
          />
        );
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
          ...(edges.includes("start") ? [handle("start", first)] : []),
          ...(edges.includes("end") ? [handle("end", last)] : []),
        ];
      })}
      <p id={hintId} className="sr-only">
        Left and Right arrows move this edge by one letter or digit.
      </p>
    </>
  );
}
