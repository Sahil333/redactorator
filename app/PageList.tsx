import type { KeyboardEvent } from "react";
import type { StandInRow } from "../engine/api/state";
import type { PageModel, PageText, WrittenStandIn } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { markPages, type Mark, type MarkTarget } from "../engine/model/marks";
import type { Pending, Tool } from "./marks";
import type { MarkType, MarkTypeOption } from "../engine/model/markTypes";
import { EdgeHandles, useEdgeMoving, type EdgeMoving } from "./EdgeHandles";
import { PageView, type CheckedPlace } from "./PageView";
import type { StandIn } from "../engine/model/standIns";
import { StandInMarks } from "./StandInMarks";
import { ProposedPlaces, type Proposed } from "./ProposedPlaces";
import { SearchMatches, type Shown } from "./SearchMatches";
import { PICKER_WIDTH, TypePicker } from "./TypePicker";
import type { RenderDetail } from "./usePageImages";
import type { OpenReview } from "./useFindings";
import type { MarkFocus } from "./useMarks";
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
  /** A found value is about to be selected, or picked to merge, on its page: its row's panel comes to the front. */
  readonly onFindingShown: () => void;
  readonly pending: Pending | undefined;
  readonly focus: MarkFocus;
  /** Undefined while the pages take no marks: on the cleaned pages, or while the engine takes none. */
  readonly tool: Tool | undefined;
  readonly typeOptions: readonly MarkTypeOption[];
  readonly lastType: MarkType;
  readonly onVisible: (page: PageIndex, detail: RenderDetail) => void;
  readonly onMark: (pending: Pending) => void;
  /** A type's name in the picker: the new mark hides every place of its value. */
  readonly onPick: (type: MarkTypeOption) => void;
  /** "Only here" beside it: the new mark hides its own place alone. */
  readonly onPickHere: (type: MarkTypeOption) => void;
  /** The picker's foot: what is known of the new mark's other places. */
  readonly foot: string | undefined;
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

/** The edge handles of the findings review's selected finding on `page`, once its text is read. */
interface SelectedEdgesProps {
  readonly page: PageModel;
  readonly text: PageText | undefined;
  readonly review: OpenReview | undefined;
  readonly moving: EdgeMoving;
}

function SelectedEdges({ page, text, review, moving }: SelectedEdgesProps) {
  const finding = review?.selected;
  if (review === undefined || finding === undefined || text === undefined) return null;
  return <EdgeHandles page={page} text={text} finding={finding} shownPlace={review.isAtPlace ? review.selectedPlace : undefined} takesFocus={review.takesFocus} onFocused={review.focused} moving={moving} onEdges={(place, { start, end }, nudged) => review.setEdges(finding.key, place, start, end, nudged)} />;
}

/** Every page of the document, the marks on them, the type picker for a new mark, the open findings review's values, the selected found value's edge handles, and the find bar's matches. */
export function PageList(props: PageListProps) {
  const { pages, images, texts, marks, pending, tool, typeOptions, lastType, review } = props;
  // Kept here, not in the engine's state: it changes with each press of an edge handle.
  const { moving, ...edgeMoving } = useEdgeMoving();
  const selecting = useTextSelection({ pages, tool, texts, onMark: props.onMark, onNeedText: (page) => props.onVisible(page, 1) });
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
          focus={props.focus}
          review={review && { review, moving, onShown: props.onFindingShown }}
          tool={tool}
          text={selecting.onPage(page.index)}
          onVisible={(detail) => props.onVisible(page.index, detail)}
          onMark={(target) => props.onMark({ target, selection: undefined })}
          checked={props.checked.filter((place) => place.page === page.index)}
        >
          <SearchMatches page={page} text={texts.get(page.index)} drawn={props.search.get(page.index) ?? []} />
          {props.proposed && <ProposedPlaces page={page} text={texts.get(page.index)} proposed={props.proposed} />}
          <SelectedEdges page={page} text={texts.get(page.index)} review={review} moving={edgeMoving} />
          {props.standIns && <StandInMarks page={page} text={texts.get(page.index)} written={props.standIns.written.filter((each) => each.page === page.index)} rows={props.standIns.rows} />}
          {end?.page === page.index && (
            <PickerAt
              page={page}
              box={end.box}
              options={typeOptions}
              initial={lastType}
              onPick={props.onPick}
              onPickHere={props.onPickHere}
              foot={props.foot}
              onCancel={props.onCancel}
              {...(pending?.selection && { onAdjust: (event: KeyboardEvent) => selecting.adjust(pending, event) })}
            />
          )}
        </PageView>
      ))}
    </div>
  );
}
