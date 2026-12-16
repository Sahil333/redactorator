import { use, useEffect, useId, useRef, type ComponentProps, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { FindingPlace } from "../engine/model/findings";
import type { Box } from "../engine/model/geometry";
import type { Mark, MarkTarget } from "../engine/model/marks";
import { markShapes, type Pending, type Tool } from "./marks";
import { markTypeLabel } from "../engine/model/markTypes";
import { rangeBoxes } from "../engine/model/pageText";
import { boxStyle, CSS_PIXELS_PER_POINT, drawingScale, markElementId, pageFrameId, PageScale, quadStyle } from "./pageGeometry";
import type { RenderDetail } from "./usePageImages";
import { useKeyboardMarking } from "./useKeyboardMarking";
import { usePointerMarking } from "./usePointerMarking";
import type { TextSelecting } from "./useTextSelection";
import { useWhenVisible } from "./useWhenVisible";

interface PageViewProps {
  readonly page: PageModel;
  readonly image: ImageData | undefined;
  /** The page asks for its image again, while it waits for one, when this changes (usePageImages). */
  readonly round: number;
  readonly marks: readonly Mark[];
  /** What the open findings review's values would remove on this page, and the page's text, to find their boxes in. */
  readonly found: { readonly text: PageText | undefined; readonly spans: readonly FindingPlace[] };
  /** A new mark still waiting for its type. */
  readonly pending: Pending | undefined;
  /** The mark under the pointer here or in the marks panel. */
  readonly highlighted: Mark["id"] | undefined;
  /** Undefined on the cleaned pages, or while the engine is busy: the page takes no marks. */
  readonly tool: Tool | undefined;
  /** This page's part in the document's text selection. */
  readonly text: TextSelecting;
  /** The page is near the screen and its image is missing, or too coarse for the scale it is shown at. */
  readonly onVisible: (detail: RenderDetail) => void;
  /** A box drawn on this page. */
  readonly onMark: (target: MarkTarget) => void;
  readonly onHighlight: (mark: Mark["id"] | undefined) => void;
  /** Where a refused cleaned file, or a warning of the check, points on this page, such as the unmarked letters it removed. */
  readonly checked: readonly CheckedPlace[];
  readonly children?: ReactNode;
}

/**
 * Boxes on a page the check points to: a refused file's ("refused"), or a warning of a file it gave
 * out ("warned"). Both are highlighted alike (docs/designs/warn-never-refuse.md).
 */
export interface CheckedPlace {
  readonly kind: "refused" | "warned";
  readonly page: number;
  readonly boxes: readonly Box[];
}

const tools: Record<Tool, { readonly label: string; readonly cursor: string; readonly hint: string }> = {
  text: {
    label: "select text",
    cursor: "cursor-text",
    hint: "Arrow keys move between words. Shift with an arrow extends by a letter or a line, and with Option (or Ctrl) too by a word. Enter marks, Escape clears.",
  },
  box: {
    label: "draw a box",
    cursor: "cursor-crosshair",
    hint: "Enter starts a box in view. Arrow keys move it, Shift with an arrow resizes it, Enter marks it.",
  },
};

// A new mark, brought by another document's approval, is drawn blue until this one is approved.
const markColours = {
  own: { box: "border-mark", text: "outline-mark", wash: "bg-mark-wash", fill: "bg-mark/30" },
  new: { box: "border-accent", text: "outline-accent", wash: "bg-accent/15", fill: "bg-accent/30" },
} as const;

const markStyle = (target: MarkTarget, highlighted: boolean, isNew = false) => {
  const colour = markColours[isNew ? "new" : "own"];
  return target.kind === "box"
    ? `absolute border-dashed ${colour.box} ${highlighted ? `border-2 ${colour.fill}` : `border-[1.5px] ${colour.wash}`}`
    : `absolute rounded-[1px] ${colour.text} ${highlighted ? `${colour.fill} outline-2` : `${colour.wash} outline-[1.5px]`}`;
};

export function PageImage({ image, label }: { readonly image: ImageData; readonly label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  }, [image]);
  return <canvas ref={canvasRef} role="img" aria-label={label} className="absolute inset-0 size-full" />;
}

/** Keeps `box` in view: where a keyboard selection or box is moving. */
function InView({ page, box }: { readonly page: PageModel; readonly box: Box }) {
  const ref = useRef<HTMLDivElement>(null);
  const { x0, y0, x1, y1 } = box;
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [x0, y0, x1, y1]);
  return <div ref={ref} className="absolute" style={boxStyle(page, box)} />;
}

interface MarkLayerProps {
  readonly page: PageModel;
  /** The page's text, once it has arrived: where the words of our OCR layer lean. */
  readonly text: PageText | undefined;
  readonly marks: readonly Mark[];
  readonly pending: Pending | undefined;
  readonly highlighted: Mark["id"] | undefined;
  /** A box being drawn. */
  readonly drawing: readonly Box[];
  /** The text selection being made, drawn as its mark would be. */
  readonly selected: MarkTarget | undefined;
  readonly focusBox: Box | undefined;
  readonly checked: readonly CheckedPlace[];
}

/**
 * The marks, a new mark waiting for its type, and the selection being made. Only the highlighted
 * mark shows its type, on a tag above it, so tags never cover the text above the other marks.
 */
function MarkLayer({ page, text, marks, pending, highlighted, drawing, selected, focusBox, checked }: MarkLayerProps) {
  // A mark's upright boxes, then its leaning ones: each word of our OCR layer drawn by its quad.
  const shapesOf = (target: MarkTarget) => {
    const { boxes, quads } = markShapes(target, page.index, text);
    return [...boxes.map((box) => boxStyle(page, box)), ...quads.map((quad) => quadStyle(page, quad))];
  };
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {marks.flatMap((mark) =>
        shapesOf(mark.target).map((style, index) => (
          <div
            key={`${mark.id}-${index}`}
            {...(index === 0 && { id: markElementId(mark.id) })}
            className={markStyle(mark.target, mark.id === highlighted, mark.isNew)}
            style={style}
          >
            {index === 0 && mark.id === highlighted && (
              <span className={`absolute bottom-full -left-[1.5px] mb-px max-w-40 truncate rounded-t-sm px-1 py-px text-[10px] leading-3 font-medium text-white ${mark.isNew ? "bg-accent" : "bg-mark"}`}>
                {markTypeLabel(mark.type)}
              </span>
            )}
          </div>
        )),
      )}
      {pending &&
        shapesOf(pending.target).map((style, index) => (
          <div key={`pending-${index}`} className={markStyle(pending.target, false)} style={style} />
        ))}
      {[...drawing.map((box) => boxStyle(page, box)), ...(selected === undefined ? [] : shapesOf(selected))].map((style, index) => (
        <div key={index} className="absolute border border-accent bg-accent/20" style={style} />
      ))}
      {checked.flatMap(({ kind, boxes }, place) =>
        boxes.map((box, index) => (
          <div
            key={`${kind}-${place}-${index}`}
            {...{ [`data-${kind}`]: "" }}
            className="absolute bg-fail-wash/60 outline-2 outline-mark outline-dotted"
            style={boxStyle(page, box)}
          />
        )),
      )}
      {focusBox && <InView page={page} box={focusBox} />}
    </div>
  );
}

/** The found values on the page, drawn apart from the marks: they are removed only once confirmed. */
function FindingLayer({ page, found: { text, spans } }: { readonly page: PageModel; readonly found: PageViewProps["found"] }) {
  if (text === undefined || spans.length === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {spans.flatMap(({ start, end }) =>
        rangeBoxes(text, start, end).map((box, index) => (
          <div key={`${start}-${end}-${index}`} data-finding="" className="absolute rounded-[1px] outline-[1.5px] outline-mark outline-dashed" style={boxStyle(page, box)} />
        )),
      )}
    </div>
  );
}

interface MarkingSurfaceProps {
  readonly pageNumber: number;
  readonly tool: Tool;
  readonly handlers: ComponentProps<"div">;
  readonly announcement: string;
}

/** The page's surface that takes marks with the pointer and the keyboard, and what it says to a screen reader. */
function MarkingSurface({ pageNumber, tool, handlers, announcement }: MarkingSurfaceProps) {
  const hintId = useId();
  return (
    <>
      <div
        role="application"
        aria-label={`Page ${pageNumber}, ${tools[tool].label}`}
        aria-describedby={hintId}
        tabIndex={0}
        {...handlers}
        className={`absolute inset-0 touch-none select-none ${tools[tool].cursor}`}
      />
      <div className="sr-only">
        <p id={hintId}>{tools[tool].hint}</p>
        <p aria-live="polite">{announcement}</p>
      </div>
    </>
  );
}

type PointerHandlers = ReturnType<typeof usePointerMarking>["handlers"];

/** The page surface's mouse handlers: text goes to the document's selection, boxes stay on the page. */
const surfaceHandlers = (tool: Tool, text: TextSelecting, pointer: PointerHandlers) => ({
  onPointerDown: (event: PointerEvent) => (tool === "text" ? text.onPointerDown(event) : pointer.onPointerDown(event)),
  onPointerMove: (event: PointerEvent) => {
    if (!text.onPointerMove(event)) pointer.onPointerMove(event);
  },
  onPointerUp: () => {
    text.onPointerUp();
    pointer.onPointerUp();
  },
  onPointerCancel: () => {
    text.onPointerCancel();
    pointer.onPointerCancel();
  },
  onPointerLeave: pointer.onPointerLeave,
  onDoubleClick: (event: MouseEvent) => {
    if (tool === "text") text.onDoubleClick(event);
  },
});

/**
 * Asks for the page's image once it nears the screen, and again, drawn twice as finely, once the
 * page is zoomed past its printed size, so it stays sharp; and again in each new `round`.
 */
function useSharpImage(
  frameRef: RefObject<HTMLElement | null>,
  { page, image, round }: Pick<PageViewProps, "page" | "image" | "round">,
  scale: number,
  onVisible: (detail: RenderDetail) => void,
) {
  const detail: RenderDetail = scale > CSS_PIXELS_PER_POINT ? 2 : 1;
  const needed = page.width * drawingScale(page, detail);
  const coarse = image === undefined || image.width < needed * 0.98;
  useWhenVisible(frameRef, coarse ? `${detail}:${image?.width ?? 0}:${round}` : undefined, () => onVisible(detail));
}

export function PageView({
  page,
  image,
  round,
  marks,
  found,
  pending,
  highlighted,
  tool,
  text,
  onVisible,
  onMark,
  onHighlight,
  checked,
  children,
}: PageViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const scale = use(PageScale);
  const pageNumber = page.index + 1;
  const pointer = usePointerMarking({ page, tool, marks, highlighted, onMark, onHighlight });
  const keys = useKeyboardMarking({ page, tool, frameRef, onMark, text });
  useSharpImage(frameRef, { page, image, round }, scale, onVisible);

  return (
    <div
      ref={frameRef}
      id={pageFrameId(page.index)}
      // The page's width in points, so tests can turn points into places on screen at any zoom.
      data-points-wide={page.width}
      className="relative shrink-0 bg-white shadow-[0_1px_3px_rgb(31_27_22/0.18)]"
      style={{ width: `${page.width * scale}px`, height: `${page.height * scale}px` }}
    >
      {image !== undefined && <PageImage image={image} label={`Page ${pageNumber}`} />}
      <FindingLayer page={page} found={found} />
      <MarkLayer
        page={page}
        text={found.text}
        marks={marks}
        pending={pending}
        highlighted={highlighted}
        drawing={[...pointer.drawn, ...keys.draft]}
        selected={text.selected}
        focusBox={keys.focusBox}
        checked={checked}
      />
      {tool !== undefined && (
        <MarkingSurface pageNumber={pageNumber} tool={tool} handlers={{ ...keys.handlers, ...surfaceHandlers(tool, text, pointer.handlers) }} announcement={keys.announcement} />
      )}
      {children}
    </div>
  );
}
