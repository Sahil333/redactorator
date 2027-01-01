import { useMemo, useState, type ReactNode } from "react";
import type { PageModel, PageText, PlacedImage } from "../engine/model/document";
import { sheetPage } from "../engine/model/textSheet";
import type { PageIndex } from "../engine/model/geometry";
import { DropZone } from "./DropZone";
import type { ChosenFile } from "./incomingFiles";
import { markPages, type Mark } from "../engine/model/marks";
import type { Phase } from "../engine/model/project";
import { createLiveEdge, LiveEdgeContext } from "./liveEdge";
import type { PageTool, Tool } from "./marks";
import { explorerWidth } from "./Explorer";
import { ReviewPanel, reviewPanelWidth } from "./ReviewPanel";
import type { PageTexts } from "./ReviewRow";
import { pageFrameId, PageScale, SIDE_PANEL_ID } from "./pageGeometry";
import type { CheckedPlace } from "./PageView";
import { PageList, type StandInsShown } from "./PageList";
import type { ProposalAnswer } from "../engine/model/proposals";
import { Splitter } from "./Splitter";
import { IsText } from "./TextSheet";
import { Thumbnails, thumbnailsWidth } from "./Thumbnails";
import type { EngineError } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, DocumentProposals } from "../engine/api/state";
import { useProposed, type ProposedStep } from "./ProposedPlaces";
import { ProposalGate } from "./ProposalGate";
import { OutOfDateNotice, type OutOfDate } from "./OutOfDate";
import { usePageImages } from "./usePageImages";
import { useZoom } from "./useZoom";
import { ZoomControls } from "./ZoomControls";
import { SearchBar, shownOf, useSearch } from "./SearchBar";
import type { FindBar } from "./useFindBar";
import type { OpenValues, PageFocus } from "./useReview";

const THUMBNAILS_ID = "thumbnails";

/** The side panels' widths in CSS pixels. They outlast one document, so the app keeps them. */
export interface PanelWidths {
  readonly explorer: number;
  readonly pages: number;
  readonly values: number;
}

export const initialWidths: PanelWidths = { explorer: explorerWidth.initial, pages: thumbnailsWidth.initial, values: reviewPanelWidth.initial };

/** The values hidden in other documents that the open one shows, and what answers them. */
export interface Gate {
  readonly proposals: DocumentProposals | undefined;
  readonly onAnswer: (keys: readonly string[], answer: ProposalAnswer) => void;
  /** Whether the engine takes an answer now: an approved document's too, whose Hide starts a draft. */
  readonly canAnswer: boolean;
}

interface WorkspaceProps {
  readonly session: Session;
  /** The open document. */
  readonly handle: DocumentHandle;
  /** Its cleaned file, while the eye shows it in place of the original. */
  readonly output: DocumentHandle | undefined;
  /** That file is the other mode's, shown dimmed and out of reach while the file of the mode switched to is made. */
  readonly outdated: boolean;
  /** The stand-ins the shown pseudonymised file holds, to underline on its pages. */
  readonly standIns: StandInsShown | undefined;
  /** Whether the Session takes changes to the marks: not while approval works out what spreads, or waits for its heads-up. During a run, a findings review, the making of a file, and once the PDF worker has stopped, it does. */
  readonly canMark: boolean;
  /** What went wrong with the PDF worker; a refused cleaned file's boxes are highlighted on their page. The notification area says it. */
  readonly error: EngineError | undefined;
  /** Where the warnings of the check on the document's last file point, as long as they are not dismissed; highlighted on the original pages and the cleaned ones. */
  readonly warned: readonly CheckedPlace[];
  /** Hears why a page could not be drawn or read. */
  readonly onFailure: (error: EngineError) => void;
  /** The document's values: its marks, its findings and the list they make. */
  readonly values: OpenValues;
  /** The gate; undefined while it does not show: in the Auto phase, and during a first run. */
  readonly gate: Gate | undefined;
  /** The document's images a box can spread over; undefined until they are read. */
  readonly images: readonly PlacedImage[] | undefined;
  readonly tool: Tool;
  readonly labelling: boolean;
  readonly currentPage: PageIndex | undefined;
  readonly onCurrentPage: (page: PageIndex | undefined) => void;
  readonly onFiles: (files: readonly ChosenFile[]) => void;
  /** Whether the page thumbnails are shown. */
  readonly showPages: boolean;
  readonly widths: PanelWidths;
  readonly onWidths: (widths: PanelWidths) => void;
  readonly find: FindBar;
  /** Why values can't be changed now, while the cleaned pages show. */
  readonly locked: string | undefined;
  /** Its last version where that is outdated, while it is approved. */
  readonly outOfDate: OutOfDate | undefined;
  readonly phase: Phase;
}

/** Where a refused cleaned file points, as its error's data gives it: boxes on one page. */
function refusedBoxes(error: EngineError | undefined): CheckedPlace[] {
  const page = error?.data?.page;
  const boxes = error?.data?.boxes;
  return typeof page === "number" && typeof boxes === "object" ? [{ kind: "refused", page, boxes }] : [];
}

/** The page across the middle of the view. */
function pageInMiddle(view: HTMLElement, pages: readonly PageModel[]): PageIndex | undefined {
  const bounds = view.getBoundingClientRect();
  const middle = bounds.top + bounds.height / 2;
  const bottom = (page: PageModel) => document.getElementById(pageFrameId(page.index))?.getBoundingClientRect().bottom ?? 0;
  return pages.find((page) => bottom(page) >= middle)?.index;
}

/** Whether a click on `target` is a page's to take, whose surface says what it selects, rather than beside the pages. */
const onPage = (target: EventTarget) => target instanceof Element && target.closest(".page-sheet") !== null;

/** What the mouse does on the pages: nothing on the cleaned ones, and reads those that take no marks, as an approved document's. On a text it selects, whatever was chosen on a PDF. */
function toolOn({ output, canMark, tool, handle }: Pick<WorkspaceProps, "output" | "canMark" | "tool" | "handle">): PageTool | undefined {
  if (output !== undefined) return undefined;
  if (!canMark) return "read";
  return handle.sheet === undefined ? tool : "text";
}

/** How the pages show the marks and what they do to them: outlined, with handles on the edges of the one selected, but on an approved document or the cleaned pages. */
function focusOn({ output, phase, values: { marking, review, merging } }: Pick<WorkspaceProps, "output" | "phase" | "values">): PageFocus {
  const outlined = phase !== "approved";
  const { press, edges, moveEdges, focused } = review;
  return { ...marking, outlined, merging, press, edges: outlined && output === undefined && !merging.isOn ? edges : undefined, moveEdges, focused };
}

/** The marks the cleaned pages show: none. */
const noMarks: Pick<OpenValues["marking"], "marks" | "places"> = { marks: [], places: [] };

/**
 * The find bar's search, and the text it reads and the pages draw over: the pages' own, with what is marked in it; or
 * `cleaned`, the cleaned text that shows, whose letters stand elsewhere than the original's, with nothing marked in it.
 */
function useSearched(find: FindBar, pages: readonly PageModel[], viewer: ReturnType<typeof usePageImages>, marks: readonly Mark[], cleaned: PageText | undefined) {
  const sheet = useMemo(() => cleaned && new Map([[sheetPage, cleaned]]), [cleaned]);
  const texts = sheet ?? viewer.texts;
  const search = useSearch(find, pages, { ...viewer, texts }, sheet === undefined ? marks : noMarks.marks);
  return { texts, search };
}

/** An open document: page list, pages, and values, or its checked cleaned pages. */
export function Workspace(props: WorkspaceProps) {
  const { session, handle, output, values, widths, onWidths } = props;
  const marks = values.marking;
  const [liveEdge] = useState(createLiveEdge);
  const { pages, sheet } = output ?? handle;
  const isText = handle.sheet !== undefined;
  const viewer = usePageImages(session, handle, output, props.onFailure);
  const source = output === undefined ? "original" : "output";
  const editing = output === undefined && props.canMark;
  const shown = output === undefined ? { marks: marks.marks, places: marks.places.filter(({ id }) => !values.review.covered.has(id)) } : noMarks;
  const zoom = useZoom(pages);
  const checked = [...(output === undefined ? refusedBoxes(props.error) : []), ...props.warned];
  const { texts, search } = useSearched(props.find, handle.pages, viewer, marks.marks, output?.sheet);
  const { proposed, step } = useProposed(props.gate?.proposals, output === undefined);
  return (
    <LiveEdgeContext value={liveEdge}>
      <IsText value={isText}>
        <div className="flex min-h-0 min-w-0 flex-1">
          {props.showPages && !isText && (
            <>
              <Thumbnails
                id={THUMBNAILS_ID}
                width={widths.pages}
                pages={pages}
                images={viewer.images[source]}
                currentPage={props.currentPage ?? pages[0].index}
                markedPages={new Set(shown.marks.flatMap((mark) => markPages(mark.target)))}
                onVisible={(page) => viewer.show(source, page)}
              />
              <Splitter
                label="Resize the page list"
                panel={THUMBNAILS_ID}
                width={widths.pages}
                limits={thumbnailsWidth}
                grows={1}
                onResize={(width) => onWidths({ ...widths, pages: width })}
              />
            </>
          )}
          <div className="relative flex min-w-0 flex-1">
            <DropZone
              ref={zoom.ref}
              onFiles={props.onFiles}
              onScroll={(event) => props.onCurrentPage(pageInMiddle(event.currentTarget, pages))}
              onClick={({ target }) => {
                if (!onPage(target)) marks.select(undefined);
              }}
            >
              <PageScale value={zoom.scale}>
                <div inert={props.outdated} className={props.outdated ? "opacity-40" : undefined}>
                  <PageList
                    key={source}
                    pages={pages}
                    images={viewer.images[source]}
                    round={viewer.round}
                    texts={texts}
                    sheet={sheet}
                    marks={shown.places}
                    review={output === undefined ? values.findings.review : undefined}
                    pending={marks.pending}
                    focus={focusOn(props)}
                    tool={toolOn(props)}
                    typeOptions={marks.typeOptions}
                    lastType={marks.lastType}
                    onVisible={(page, detail) => viewer.show(source, page, detail)}
                    onMark={(pending) => {
                      // A new mark begun while values are picked ends the picking.
                      values.merging.cancel();
                      marks.propose(pending);
                    }}
                    onPick={(type) => marks.add(type)}
                    pickHere={marks.pickHere}
                    onCancel={marks.cancel}
                    checked={checked}
                    standIns={props.standIns}
                    search={shownOf(props.find, search)}
                    proposed={proposed}
                  />
                </div>
              </PageScale>
            </DropZone>
            <ZoomControls zoom={zoom} find={props.find} />
            {props.find.open && <SearchBar bar={props.find} locked={props.locked} search={search} marks={marks} canMark={editing} />}
          </div>
          <SidePanel {...props} note={noteOf(props)} editable={editing} pageImages={viewer.images.original} step={step} reading={{ texts: viewer.texts, onNeedText: viewer.readText }} />
        </div>
      </IsText>
    </LiveEdgeContext>
  );
}

/** Whether the gate has any value to ask about. */
const asks = (gate: Gate): gate is Gate & { readonly proposals: DocumentProposals } => (gate.proposals?.values.length ?? 0) > 0;

/** What stands under the heading of the values: that an approved document's last version is outdated, or why the values can't be changed now. */
function noteOf({ phase, locked, outOfDate }: Pick<WorkspaceProps, "phase" | "locked" | "outOfDate">): ReactNode | undefined {
  if (phase === "approved") return outOfDate && <OutOfDateNotice {...outOfDate} />;
  return locked && <p className="border-b border-rule px-4 py-2 text-xs text-ink-muted">{locked}</p>;
}

/** The document's values at the right, with the gate, and the splitter that resizes them. Nothing changes them while the cleaned pages show. */
function SidePanel({ output, handle, values, gate, widths, onWidths, editable, images, labelling, phase, note, pageImages, step, reading }: WorkspaceProps & {
  /** What stands under the list's heading. */
  readonly note: ReactNode | undefined;
  readonly reading: PageTexts;
  /** Whether the values, and the answers at the gate, can be changed now: on the original pages only. */
  readonly editable: boolean;
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  /** The proposed place stepped to from the gate. */
  readonly step: ProposedStep;
}) {
  const isApproved = phase === "approved";
  return (
    <>
      <Splitter label="Resize the values" panel={SIDE_PANEL_ID} width={widths.values} limits={reviewPanelWidth} grows={-1} onResize={(width) => onWidths({ ...widths, values: width })} />
      <div id={SIDE_PANEL_ID} className="flex min-h-0 shrink-0 flex-col bg-paper-raised" style={{ width: widths.values }}>
        <ReviewPanel
          {...values}
          {...reading}
          phase={phase}
          canEdit={editable && !isApproved}
          note={note}
          images={images}
          labelling={labelling}
          gate={gate && asks(gate) ? <ProposalGate values={gate.proposals.values} canAnswer={output === undefined && gate.canAnswer} onAnswer={gate.onAnswer} pageImages={pageImages} pages={handle.pages} {...step} /> : undefined}
        />
      </div>
    </>
  );
}
