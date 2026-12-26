import type { KeyboardEvent } from "react";
import type { StandInRow } from "../engine/api/state";
import type { PageModel, PageText, WrittenStandIn } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { markPages, type Mark, type MarkTarget } from "../engine/model/marks";
import { markingTool, type Pending, type PageTool } from "./marks";
import type { MarkType, MarkTypeOption } from "../engine/model/markTypes";
import { EdgeHandles, useEdgeMoving, type EdgeMoving, type EdgePlace } from "./EdgeHandles";
import { numberedPlaces } from "./foundPlaces";
import { findingPlaceId } from "./pageGeometry";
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
  readonly review: OpenReview | undefined;
  readonly focus: Pick<PageFocus, "edgeMarks" | "moveMark">;
  readonly moving: EdgeMoving;
}

/** The places on `page` of the finding selected, those Auto did not find too. */
function foundEdges(page: PageIndex, review: OpenReview | undefined): EdgePlace[] {
  const finding = review?.selected;
  if (review === undefined || finding === undefined) return [];
  const places = numberedPlaces(finding);
  return places.flatMap(({ number, place, span }): EdgePlace[] => {
    if (span.page !== page) return [];
    const isShown = review.isAtPlace && review.selectedPlace === number;
    return [
      {
        // By the place before any move, so each handle keeps its own while the spans change.
        id: `${place.start}-${place.end}`,
        name: `of the finding, place ${number + 1} of ${places.length}`,
        span,
        edges: ["start", "end"],
        // An unticked value is not drawn (FoundValues), so its place gone to is kept in view here.
        ...(isShown && !finding.ticked && { drawnAs: findingPlaceId(finding.key, number) }),
        ...(isShown && review.takesFocus && { onFocused: review.focused }),
        onEdges: ({ start, end }, nudged) => review.setEdges(finding.key, number, start, end, nudged),
      },
    ];
  });
}

/** The parts on `page` of the marks of the row selected. */
function markEdges(page: PageIndex, { edgeMarks, moveMark }: SelectedEdgesProps["focus"]): EdgePlace[] {
  return edgeMarks.flatMap(({ mark, pieces }, at) => {
    const [first, last] = [pieces[0], pieces.at(-1) ?? pieces[0]];
    return pieces.flatMap((piece): EdgePlace[] => {
      const edges = [...(piece === first ? (["start"] as const) : []), ...(piece === last ? (["end"] as const) : [])];
      if (piece.page !== page || edges.length === 0) return [];
      return [
        {
          id: `mark-${mark}`,
          name: `of the mark, place ${at + 1} of ${edgeMarks.length}`,
          span: piece,
          edges,
          onEdges: ({ start, end }, nudged) => moveMark(mark, piece === first ? start : first.start, piece === last ? end : last.end, nudged),
        },
      ];
    });
  });
}

function SelectedEdges({ page, text, review, focus, moving }: SelectedEdgesProps) {
  if (text === undefined) return null;
  return <EdgeHandles page={page} text={text} places={[...foundEdges(page.index, review), ...markEdges(page.index, focus)]} moving={moving} />;
}

/** Every page of the document, the marks on them, the type picker for a new mark, the open findings review's values, the selected found value's edge handles, and the find bar's matches. */
export function PageList(props: PageListProps) {
  const { pages, images, texts, marks, pending, tool, typeOptions, lastType, review } = props;
  // Kept here, not in the engine's state: it changes with each press of an edge handle.
  const { moving, ...edgeMoving } = useEdgeMoving();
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
          <SelectedEdges page={page} text={texts.get(page.index)} review={review} focus={props.focus} moving={edgeMoving} />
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
