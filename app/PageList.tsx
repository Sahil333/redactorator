import { useState, type KeyboardEvent } from "react";
import type { StandInRow } from "../engine/api/state";
import type { PageModel, PageText, WrittenStandIn } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { markPages, type Mark, type MarkTarget } from "../engine/model/marks";
import { markingTool, type Pending, type PageTool } from "./marks";
import type { MarkType, MarkTypeOption } from "../engine/model/markTypes";
import { EdgeHandles, type EdgePlace, type OnEdgeMoving } from "./EdgeHandles";
import { PageView, type CheckedPlace } from "./PageView";
import type { StandIn } from "../engine/model/standIns";
import { StandInMarks } from "./StandInMarks";
import { ProposedPlaces, type Proposed } from "./ProposedPlaces";
import { SearchMatches, type Shown } from "./SearchMatches";
import { PICKER_WIDTH, TypePicker, type PickHere } from "./TypePicker";
import type { RenderDetail } from "./usePageImages";
import type { OpenReview } from "./useFindings";
import type { PageFocus } from "./useReview";
import { useTextSelection } from "./useTextSelection";

interface PageListProps {
  readonly pages: readonly PageModel[];
  readonly images: ReadonlyMap<PageIndex, ImageData>;
  /** A page waiting for its image asks again when this changes (usePageImages). */
  readonly round: number;
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  /** A text document's cleaned sheet, while it shows. */
  readonly cleaned: PageText | undefined;
  /** Every place of the document's rows: its marks, and the places left visible, which `focus.visibleIds` names. */
  readonly marks: readonly Mark[];
  /** The open findings review, whose values are drawn apart from the marks; undefined while none is open. */
  readonly review: OpenReview | undefined;
  readonly pending: Pending | undefined;
  readonly focus: PageFocus;
  /** Undefined while the pages take no marks: on the cleaned pages, or while the engine takes none. */
  readonly tool: PageTool | undefined;
  readonly typeOptions: readonly MarkTypeOption[];
  readonly lastType: MarkType;
  readonly onVisible: (page: PageIndex, detail: RenderDetail) => void;
  readonly onMark: (pending: Pending) => void;
  /** A type picked for the new mark, which hides every place of its value. */
  readonly onPick: (type: MarkTypeOption) => void;
  /** What the picker needs to offer hiding the new mark's one place. */
  readonly pickHere: PickHere;
  readonly onCancel: () => void;
  /** Where a refused cleaned file, and each warning of the check not dismissed, point. */
  readonly checked: readonly CheckedPlace[];
  /** On the pseudonymised pages: the stand-ins written, each underlined with its row's details. */
  readonly standIns: StandInsShown | undefined;
  /** The find bar's matches by page; none while it is closed. */
  readonly search: Shown;
  /** The open document's proposed places, on the original pages while there are any. */
  readonly proposed: Proposed | undefined;
}

export interface StandInsShown {
  readonly written: readonly WrittenStandIn[];
  readonly rows: ReadonlyMap<StandIn, StandInRow>;
}

/** The space around the pages, in CSS pixels. Fitting a page to the pane leaves it free. */
export const PAGE_LIST_PADDING = 24;

// The type picker keeps this many CSS pixels clear of the page's right edge.
const PICKER_MARGIN = 13;

function PickerAt({ page, box, ...picker }: { readonly page: PageModel; readonly box: Box } & Parameters<typeof TypePicker>[0]) {
  return (
    <div
      className="app-theme absolute z-10 mt-1.5"
      style={{
        left: `max(0px, min(${(box.x0 / page.width) * 100}%, 100% - ${PICKER_WIDTH + PICKER_MARGIN}px))`,
        top: `${(box.y1 / page.height) * 100}%`,
      }}
    >
      <TypePicker {...picker} />
    </div>
  );
}

/** Where a new mark ends: the type picker opens under its last box. */
function lastBox(target: MarkTarget): { readonly page: PageIndex; readonly box: Box } | undefined {
  if (target.kind === "box") return target;
  const piece = target.pieces.at(-1);
  const box = piece?.boxes.at(-1);
  return piece && box && { page: piece.page, box };
}

/** The edge handles of the value selected on `page`, once its text is read. */
interface SelectedEdgesProps {
  readonly page: PageModel;
  readonly text: PageText | undefined;
  readonly focus: Pick<PageFocus, "edges" | "moveEdges" | "focused">;
  readonly onMoving: OnEdgeMoving;
}

/** The parts on `page` of the places of the row selected, each with the edges it has there. */
function edgePlaces(page: PageIndex, { edges, moveEdges, focused }: SelectedEdgesProps["focus"]): EdgePlace[] {
  if (edges === undefined) return [];
  const { row, places } = edges;
  return places.flatMap(({ place, pieces, at, of, focus }) => {
    const [first, last] = [pieces[0], pieces.at(-1) ?? pieces[0]];
    return pieces.flatMap((piece): EdgePlace[] => {
      const own = [...(piece === first ? (["start"] as const) : []), ...(piece === last ? (["end"] as const) : [])];
      if (piece.page !== page || own.length === 0) return [];
      return [
        {
          id: place.id,
          name: `of the ${"mark" in place.of ? "mark" : "finding"}, place ${at + 1} of ${of}`,
          span: piece,
          edges: own,
          ...(focus !== undefined && own.includes(focus) && { takesFocus: { edge: focus, done: focused } }),
          // A value over a page's end is named by both its parts, and one of a merged row by the whole text: those wait until the edge is let go.
          ...(pieces.length === 1 && !("mark" in place.of && place.of.mark.merge !== undefined) && { liveRow: row.key }),
          onEdges: ({ start, end }, nudged, keeps) => moveEdges(place, piece === first ? start : first.start, piece === last ? end : last.end, nudged, keeps),
        },
      ];
    });
  });
}

function SelectedEdges({ page, text, focus, onMoving }: SelectedEdgesProps) {
  if (text === undefined) return null;
  return <EdgeHandles page={page} text={text} places={edgePlaces(page.index, focus)} onMoving={onMoving} />;
}

/** Every page of the document, the marks on them, the type picker for a new mark, the open findings review's values, the selected found value's edge handles, and the find bar's matches. */
export function PageList(props: PageListProps) {
  const { pages, images, texts, marks, pending, tool, typeOptions, lastType, review } = props;
  // Whether an edge of the value selected is being moved, which hides its cross until it is let go.
  const [moving, onMoving] = useState(false);
  const selecting = useTextSelection({ pages, tool: markingTool(tool), texts, onMark: props.onMark, onNeedText: (page) => props.onVisible(page, 1) });
  const end = pending && lastBox(pending.target);

  return (
    <div className="flex flex-col items-center-safe gap-6" style={{ padding: PAGE_LIST_PADDING }}>
      {pages.map((page) => (
        <PageView
          key={page.index}
          page={page}
          image={{ drawn: images.get(page.index), round: props.round }}
          marks={marks.filter((mark) => markPages(mark.target).includes(page.index))}
          pageText={texts.get(page.index)}
          sheet={props.cleaned ?? (texts.get(page.index)?.size === undefined ? undefined : texts.get(page.index))}
          pending={pending}
          focus={{ ...props.focus, moving }}
          review={review}
          tool={tool}
          text={selecting.onPage(page.index)}
          onVisible={(detail) => props.onVisible(page.index, detail)}
          onMark={(target) => props.onMark({ target, selection: undefined })}
          checked={props.checked.filter((place) => place.page === page.index)}
        >
          <SearchMatches page={page} text={texts.get(page.index)} drawn={props.search.get(page.index) ?? []} />
          {props.proposed && <ProposedPlaces page={page} text={texts.get(page.index)} proposed={props.proposed} />}
          <SelectedEdges page={page} text={texts.get(page.index)} focus={props.focus} onMoving={onMoving} />
          {props.standIns && <StandInMarks page={page} text={texts.get(page.index)} written={props.standIns.written.filter((each) => each.page === page.index)} rows={props.standIns.rows} />}
          {end?.page === page.index && (
            <PickerAt
              page={page}
              box={end.box}
              options={typeOptions}
              initial={lastType}
              onPick={props.onPick}
              here={props.pickHere}
              onCancel={props.onCancel}
              {...(pending?.selection && { onAdjust: (event: KeyboardEvent) => selecting.adjust(pending, event) })}
            />
          )}
        </PageView>
      ))}
    </div>
  );
}
