import { use, useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { PageModel, PageText } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { boxesOn, markName, type Mark, type MarkTarget } from "../engine/model/marks";
import { markShapes, type Pending, type PageTool, type Tool, markingTool } from "./marks";
import { foundPlaceId, markPlaceId } from "./foundPlaces";
import { FoundValues, pressFound, useFound } from "./FoundValues";
import type { OpenReview } from "./useFindings";
import { PlaceBadges, useLinger } from "./PlaceCross";
import { IsText, TextSheet } from "./TextSheet";
import { TypeTag } from "./TypeTag";
import { boxStyle, CSS_PIXELS_PER_POINT, drawingScale, markElementId, pageFrameId, PageScale, quadStyle } from "./pageGeometry";
import type { CrossId, PageTarget, Under } from "./pageTargets";
import type { RenderDetail } from "./usePageImages";
import { useKeyboardMarking } from "./useKeyboardMarking";
import { usePointerMarking } from "./usePointerMarking";
import type { PageFocus, Review } from "./useReview";
import type { TextSelecting } from "./useTextSelection";
import { useWhenVisible } from "./useWhenVisible";

interface PageViewProps {
  readonly page: PageModel;
  /** The page's image once drawn; while it waits for one, it asks again whenever `round` changes (usePageImages). */
  readonly image: { readonly drawn: ImageData | undefined; readonly round: number };
  readonly marks: readonly Mark[];
  /** The page's text, once it has arrived: where the words of our OCR layer lean. */
  readonly pageText: PageText | undefined;
  /** What is drawn in place of an image: a text document's sheet, its own or the cleaned one. */
  readonly sheet: PageText | undefined;
  /** A new mark still waiting for its type. */
  readonly pending: Pending | undefined;
  /** The mark under the pointer here or in the list, the one clicked on its page or stepped to from its row, and what a click does to them. */
  readonly focus: PageFocus & {
    /** Whether an edge of the value selected is being moved, which hides its cross until it is let go. */
    readonly moving: boolean;
  };
  /** The open findings review, whose values the page shows apart from the marks; undefined while none is open. */
  readonly review: OpenReview | undefined;
  /** Undefined on the cleaned pages, which take no pointer. */
  readonly tool: PageTool | undefined;
  /** This page's part in the document's text selection. */
  readonly text: TextSelecting;
  /** The page is near the screen and its image is missing, or too coarse for the scale it is shown at. */
  readonly onVisible: (detail: RenderDetail) => void;
  /** A box drawn on this page. */
  readonly onMark: (target: MarkTarget) => void;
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

// A document in review outlines what it hides in dashes, whoever found it, and fills only the place
// looked at; an approved one fills it all. A new mark, brought by another document's approval, is drawn blue until this one is approved. A
// place left visible has a thin outline and no fill (docs/designs/phased-workbench.md, slice 3).
const markColours = {
  own: { box: "border-mark", text: "outline-mark", wash: "bg-mark-wash", fill: "bg-mark/30", solid: "bg-mark" },
  new: { box: "border-accent", text: "outline-accent", wash: "bg-accent/15", fill: "bg-accent/30", solid: "bg-accent" },
} as const;
// A place picked to merge is outlined and filled in the accent blue, wherever it was found or marked.
const pickedStyle = "absolute rounded-[1px] bg-accent/15 outline-2 outline-accent";
const visibleColour = { box: "border-field", text: "outline-field", solid: "bg-ink-muted" } as const;

/** How a place is drawn: hidden, as its own mark or a new one, or left visible. */
type PlaceLook = keyof typeof markColours | "visible";

/** A hidden place's lines: dashed while outlined, and stronger with a fill while highlighted. */
const outlinedStyle = (kind: MarkTarget["kind"], highlighted: boolean, { box, text, wash }: (typeof markColours)[keyof typeof markColours]) =>
  kind === "box" ? `absolute border-dashed ${box} ${highlighted ? `border-2 ${wash}` : "border-[1.5px]"}` : `absolute rounded-[1px] outline-dashed ${text} ${highlighted ? `outline-2 ${wash}` : "outline-[1.5px]"}`;

const lookOf = (mark: Mark, visible: ReadonlySet<Mark["id"]>): PlaceLook => (visible.has(mark.id) ? "visible" : mark.isNew ? "new" : "own");

const markStyle = (target: MarkTarget, highlighted: boolean, look: PlaceLook = "own", outlined = false) => {
  if (look === "visible") {
    return target.kind === "box"
      ? `absolute ${visibleColour.box} ${highlighted ? "border-2" : "border"}`
      : `absolute rounded-[1px] ${visibleColour.text} ${highlighted ? "outline-2" : "outline-1"}`;
  }
  const colour = markColours[look];
  if (outlined) return outlinedStyle(target.kind, highlighted, colour);
  return target.kind === "box"
    ? `absolute ${colour.box} ${highlighted ? `border-2 ${colour.fill}` : `border-[1.5px] ${colour.wash}`}`
    : `absolute rounded-[1px] ${colour.text} ${highlighted ? `${colour.fill} outline-2` : `${colour.wash} outline-[1.5px]`}`;
};

/** The solid colour of a place's tag and cross. */
const solidOf = (look: PlaceLook) => (look === "visible" ? visibleColour.solid : markColours[look].solid);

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

/** What a page looks like: its image, once drawn, or a text's sheet. */
function PageFace({ page, image: { drawn }, sheet }: Pick<PageViewProps, "page" | "image" | "sheet">) {
  if (sheet !== undefined) return <TextSheet page={page} text={sheet} />;
  return drawn === undefined ? null : <PageImage image={drawn} label={`Page ${page.index + 1}`} />;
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
  /** Those of `marks` left visible. */
  readonly visible: ReadonlySet<Mark["id"]>;
  readonly pending: Pending | undefined;
  /** The marks drawn stronger, with their type on a tag: the one pointed at or highlighted from the list, and the one clicked or stepped to. */
  readonly strong: ReadonlySet<Mark["id"]>;
  readonly outlined: boolean;
  /** The places picked to merge. */
  readonly picked: PageFocus["merging"]["picked"];
  readonly drawing: readonly Box[];
  /** The text selection being made, drawn as its mark would be. */
  readonly selected: MarkTarget | undefined;
  readonly focusBox: Box | undefined;
  readonly checked: readonly CheckedPlace[];
}

/**
 * The marks, a new mark waiting for its type, and the selection being made. Only the marks drawn
 * stronger show their type, on a tag above them, so tags never cover the text above the other marks.
 */
function MarkLayer({ page, text, marks, visible, pending, strong, outlined, picked, drawing, selected, focusBox, checked }: MarkLayerProps) {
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
            {...(visible.has(mark.id) && { "data-visible": "" })}
            {...(picked.has(markPlaceId(mark.id)) && { "data-picked": "" })}
            className={picked.has(markPlaceId(mark.id)) ? pickedStyle : markStyle(mark.target, strong.has(mark.id), lookOf(mark, visible), outlined)}
            style={style}
          >
            {index === 0 && strong.has(mark.id) && !picked.has(markPlaceId(mark.id)) && <TypeTag page={page} box={boxesOn(mark.target, page.index)[0]} type={mark.type} colour={solidOf(lookOf(mark, visible))} />}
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

interface MarkCrossesProps {
  readonly page: PageModel;
  readonly marks: readonly Mark[];
  /** Those of `marks` left visible. */
  readonly visible: ReadonlySet<Mark["id"]>;
  /** The marks and found values whose cross shows: pointed at a moment ago, highlighted from the list, clicked or stepped to. */
  readonly shown: ReadonlySet<CrossId>;
  readonly onSelect: (mark: Mark["id"]) => void;
  /** Presses the cross of a place, or the tick of a visible one. */
  readonly onPress: Review["press"];
}

/**
 * A cross on each place of the page, at its first box here, that removes its value at every place,
 * and on a place left visible also a tick that takes it back (`useReview.ts`, `press`;
 * docs/designs/phased-workbench.md, section 3, rules 6 and 7). The page's surface takes the pointer for them (usePointerMarking); the keyboard reaches them
 * by Tab.
 */
function MarkCrosses({ page, marks, visible, shown, onSelect, onPress }: MarkCrossesProps) {
  const isText = use(IsText);
  return marks.flatMap((mark) => {
    const [first] = boxesOn(mark.target, page.index);
    if (first === undefined) return [];
    const look = lookOf(mark, visible);
    return [
      <PlaceBadges
        key={mark.id}
        page={page}
        box={first}
        name={markName(mark)}
        ticked={look !== "visible"}
        where={isText ? "in the text" : `page ${page.index + 1}`}
        colour={solidOf(look)}
        shown={shown.has(mark.id)}
        onPress={(badge) => onPress(markPlaceId(mark.id), badge)}
        onFocus={() => onSelect(mark.id)}
      />,
    ];
  });
}

interface MarkingSurfaceProps extends MarkCrossesProps {
  /** Undefined on the cleaned pages: then there is no surface. */
  readonly tool: PageTool | undefined;
  readonly pointer: ReturnType<typeof usePointerMarking>;
  readonly keys: ReturnType<typeof useKeyboardMarking>;
}

/** The page's surface that takes marks with the pointer and the keyboard, what it says to a screen reader, and the crosses of its marks after it; with "read", one that takes the pointer alone. */
function MarkingSurface({ tool, pointer, keys, ...crosses }: MarkingSurfaceProps) {
  const hintId = useId();
  const isText = use(IsText);
  if (tool === undefined) return null;
  // The list of values is the keyboard's way to the marks here.
  if (tool === "read") return <div data-read-surface="" {...pointer.handlers} className="absolute inset-0" />;
  return (
    <>
      <div
        role="application"
        aria-label={`${isText ? "Text" : `Page ${crosses.page.index + 1}`}, ${tools[tool].label}`}
        aria-describedby={hintId}
        tabIndex={0}
        {...keys.handlers}
        {...pointer.handlers}
        className={`app-theme absolute inset-0 touch-none select-none ${pointer.overCross ? "cursor-pointer" : tools[tool].cursor}`}
      />
      <div className="sr-only">
        <p id={hintId}>{tools[tool].hint}</p>
        <p aria-live="polite">{keys.announcement}</p>
      </div>
      <MarkCrosses {...crosses} />
    </>
  );
}

/**
 * Asks for the page's image once it nears the screen, and again, drawn twice as finely, once the
 * page is zoomed past its printed size, so it stays sharp; and again in each new `round`.
 */
function useSharpImage(
  frameRef: RefObject<HTMLElement | null>,
  page: PageModel,
  { drawn: image, round }: PageViewProps["image"],
  scale: number,
  onVisible: (detail: RenderDetail) => void,
) {
  const detail: RenderDetail = scale > CSS_PIXELS_PER_POINT ? 2 : 1;
  const needed = page.width * drawingScale(page, detail);
  const coarse = image === undefined || image.width < needed * 0.98;
  useWhenVisible(frameRef, coarse ? `${detail}:${image?.width ?? 0}:${round}` : undefined, () => onVisible(detail));
}

/** The marks among `ids` that there are. */
const marksOf = (...ids: readonly (Mark["id"] | undefined)[]): ReadonlySet<Mark["id"]> => new Set(ids.filter((id) => id !== undefined));

/** The found values on the page, the marks and found values whose cross shows, and what the pointer does to them (usePointerMarking). */
function useTargets({ page, pageText, marks, focus, review: open, tool, text, onMark }: Pick<PageViewProps, "page" | "pageText" | "marks" | "focus" | "review" | "tool" | "text" | "onMark">) {
  const { merging } = focus;
  // While values are picked to merge a click picks, so no cross shows.
  const moving = focus.moving || merging.isOn;
  const review = open && { review: open, moving, picked: merging.picked };
  const { found, crosses: foundCrosses, point } = useFound(page, pageText, review);
  const pointed = useLinger(focus.highlighted);
  const crossed = marksOf(...[pointed, focus.selected].filter((id) => !moving || id !== focus.selected));
  const crosses = new Set<CrossId>(tool === "read" || merging.isOn ? [] : [...marks.flatMap(({ id }) => (crossed.has(id) ? [id] : [])), ...foundCrosses]);

  function pointAt(target: PageTarget | undefined) {
    focus.highlight(target?.kind === "mark" ? target.mark.id : undefined);
    point(target?.kind === "found" ? target.finding.key : undefined);
  }

  /** Selects the mark, and scrolls its row to the top of the list. */
  function selectMark(mark: Mark) {
    // Let go first, as a folded group opens only when the selected type changes to its own, and drawn before its row is looked for.
    flushSync(() => focus.select(undefined));
    flushSync(() => focus.select(mark.id));
    // Of a merged value too: its row has the place selected.
    document.querySelector('[data-row]:has([aria-current="true"])')?.scrollIntoView({ block: "start", inline: "nearest" });
  }

  function press(under: Under | undefined, picks: boolean) {
    if (under === undefined) {
      if (!merging.isOn) focus.select(undefined);
      return;
    }
    const { target, badge } = under;
    if (badge === undefined && tool !== "read" && (picks || merging.isOn)) merging.toggleAt(target.kind === "mark" ? markPlaceId(target.mark.id) : foundPlaceId(target.at));
    else if (target.kind === "found") {
      if (review !== undefined) pressFound(review, target, badge, focus.press);
    } else if (badge !== undefined) void focus.press(markPlaceId(target.mark.id), badge);
    else selectMark(target.mark);
  }

  const pointer = usePointerMarking({ page, tool, targets: { marks, visible: focus.visibleIds, found, crosses }, text, onMark, onPoint: pointAt, onPress: press });
  return { found, crosses, pointer, shown: review };
}

export function PageView({
  page,
  image,
  marks,
  pageText,
  sheet,
  pending,
  focus,
  review,
  tool,
  text,
  onVisible,
  onMark,
  checked,
  children,
}: PageViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const scale = use(PageScale);
  const { highlighted, selected } = focus;
  const { found, crosses, pointer, shown } = useTargets({ page, pageText, marks, focus, review, tool, text, onMark });
  const keys = useKeyboardMarking({ page, tool: markingTool(tool), frameRef, onMark, text });
  useSharpImage(frameRef, page, image, scale, onVisible);

  return (
    <div
      ref={frameRef}
      id={pageFrameId(page.index)}
      // The page's width in points, so tests can turn points into places on screen at any zoom.
      data-points-wide={page.width}
      className="page-sheet relative shrink-0 shadow-[0_1px_3px_rgb(31_27_22/0.18)]"
      style={{ width: `${page.width * scale}px`, height: `${page.height * scale}px` }}
    >
      <PageFace page={page} image={image} sheet={sheet} />
      <MarkLayer
        page={page}
        text={pageText}
        marks={marks}
        visible={focus.visibleIds}
        pending={pending}
        strong={marksOf(highlighted, selected)}
        outlined={focus.outlined}
        picked={focus.merging.picked}
        drawing={[...pointer.drawn, ...keys.draft]}
        selected={text.selected}
        focusBox={keys.focusBox}
        checked={checked}
      />
      <MarkingSurface tool={tool} pointer={pointer} keys={keys} page={page} marks={marks} visible={focus.visibleIds} shown={crosses} onSelect={focus.select} onPress={focus.press} />
      <FoundValues page={page} found={found} shown={shown} crosses={crosses} onPress={focus.press} />
      {children}
    </div>
  );
}
