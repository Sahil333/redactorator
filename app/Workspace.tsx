import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { PageModel, PlacedImage } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { DropZone } from "./DropZone";
import type { ChosenFile } from "./incomingFiles";
import { byPlace, markPages, type Mark } from "../engine/model/marks";
import type { Tool } from "./marks";
import { explorerWidth } from "./Explorer";
import { MarksPanel, marksPanelWidth } from "./MarksPanel";
import { pageFrameId, PageScale, showMark } from "./pageGeometry";
import type { CheckedPlace } from "./PageView";
import { PageList, type StandInsShown } from "./PageList";
import type { ProposalAnswer } from "../engine/model/proposals";
import { Splitter } from "./Splitter";
import { Thumbnails, thumbnailsWidth } from "./Thumbnails";
import type { EngineError } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, DocumentProposals } from "../engine/api/state";
import { useProposed, type ProposedStep } from "./ProposedPlaces";
import { ProposalGate } from "./ProposalGate";
import { FindingsPanel } from "./FindingsPanel";
import { PanelTabs } from "./PanelTabs";
import { NewMarksStrip } from "./NewMarks";
import { usePageImages } from "./usePageImages";
import { useZoom } from "./useZoom";
import { ZoomControls } from "./ZoomControls";
import { SearchBar, shownOf, useSearch } from "./SearchBar";
import type { FindBar } from "./useFindBar";
import type { OpenReview, ReviewPanel } from "./useFindings";
import type { Marks } from "./useMarks";
import type { PanelTabs as Tabs } from "./usePanelTab";
import { marksOnOriginal } from "./errors";

const THUMBNAILS_ID = "thumbnails";
const SIDE_PANEL_ID = "side-panel";
const FINDINGS_PANEL_ID = "findings-panel";
const MARKS_PANEL_ID = "marks-panel";

/** Moves focus to the heading of the panel shown at the right, so a screen reader names it. */
export const focusSidePanel = () => document.querySelector<HTMLElement>(`#${SIDE_PANEL_ID} > aside:not([hidden]) h2`)?.focus();

/** The side panels' widths in CSS pixels. They outlast one document, so the app keeps them. */
export interface PanelWidths {
  readonly explorer: number;
  readonly pages: number;
  readonly marks: number;
}

export const initialWidths: PanelWidths = { explorer: explorerWidth.initial, pages: thumbnailsWidth.initial, marks: marksPanelWidth.initial };

/** The open document's place in the project's review. */
export interface Review {
  /** Its marks that no longer match the page, which the user marks again. */
  readonly lost: ReadonlySet<Mark["id"]>;
  /** The values hidden in other documents that it shows, for the gate. */
  readonly proposals: DocumentProposals | undefined;
  readonly onAnswer: (keys: readonly string[], answer: ProposalAnswer) => void;
  /** Whether the engine takes an answer now: an approved document's too, whose Hide starts a draft. */
  readonly canAnswer: boolean;
}

const newInOrder = (marks: readonly Mark[]) => marks.filter((mark) => mark.isNew).toSorted(byPlace);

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
  readonly marks: Marks;
  /** The document's findings panel, shown beside the marks panel, each under its tab, while it has one. */
  readonly panel: ReviewPanel | undefined;
  /** Which of those two tabs is in front. */
  readonly tabs: Tabs;
  /** That panel's findings review, whose findings the pages show. */
  readonly findings: OpenReview | undefined;
  readonly review: Review;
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
  /** Why marks can't be changed now, while the cleaned pages show. */
  readonly locked: string | undefined;
  /** The document is approved: its marks wait for New version, so the controls that change them are hidden. */
  readonly approved: boolean;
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

/** The marks the cleaned pages show: none. */
const noMarks: Pick<WorkspaceProps["marks"], "marks" | "places"> = { marks: [], places: [] };

/** An open document: page list, pages, and marks, or its checked cleaned pages. */
export function Workspace(props: WorkspaceProps) {
  const { session, handle, output, marks, widths, onWidths } = props;
  const { pages } = output ?? handle;
  const viewer = usePageImages(session, handle, output, props.onFailure);
  const source = output === undefined ? "original" : "output";
  const editing = output === undefined && props.canMark;
  const shown = output === undefined ? marks : noMarks;
  const zoom = useZoom(pages);
  const checked = [...(output === undefined ? refusedBoxes(props.error) : []), ...props.warned];
  const search = useSearch(props.find, handle.pages, viewer, marks.marks);
  const { proposed, step } = useProposed(props.review.proposals, output === undefined);
  /** Selects a mark on its page, which brings the marks to the front of the side panel, or nothing. */
  function selectOnPage(mark: Mark["id"] | undefined) {
    if (mark !== undefined) props.tabs.show("marks");
    marks.select(mark);
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {props.showPages && (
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
                texts={viewer.texts}
                marks={shown.places}
                review={output === undefined ? props.findings : undefined}
                onFindingShown={() => props.tabs.show("findings")}
                pending={marks.pending}
                focus={{ ...marks, select: selectOnPage }}
                tool={editing ? props.tool : undefined}
                typeOptions={marks.typeOptions}
                lastType={marks.lastType}
                onVisible={(page, detail) => viewer.show(source, page, detail)}
                onMark={marks.propose}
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
      <SidePanel {...props} editable={editing} pageImages={viewer.images.original} step={step} reading={{ texts: viewer.texts, onNeedText: viewer.readText }} />
    </div>
  );
}

/**
 * Once the document's findings panel has gone, confirmed or closed, its button that held focus has
 * gone with it: focus moves to the marks panel, which then stands alone. Opening a document moves none.
 */
function useFocusAfterFindings(open: boolean) {
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (closed && document.activeElement === document.body) focusSidePanel();
  }, [open]);
}

/** Focus left in the panel now behind the other goes to the heading of the one in front. */
function useFocusInFront(front: Tabs["front"]) {
  useEffect(() => {
    if (document.activeElement?.closest(`#${SIDE_PANEL_ID} > [hidden]`)) focusSidePanel();
  }, [front]);
}

/** The side panel's splitter name, and the tab in front, while there is a findings panel beside the marks. */
const sideOf = (panel: ReviewPanel | undefined, tabs: Tabs) =>
  panel === undefined ? { label: "Resize the marks panel", front: undefined } : { label: "Resize the findings panel", front: tabs.front };

/**
 * What stands under the Marks panel's heading: why nothing can be changed while the cleaned pages
 * show, the gate of values hidden in other documents, and the strip through the new marks.
 */
function MarksPanelHead({ cleaned, review, marks, pageImages, pages, step }: {
  readonly cleaned: boolean;
  readonly step: ProposedStep;
  readonly review: Review;
  readonly marks: Marks;
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  readonly pages: DocumentHandle["pages"];
}) {
  return (
    <>
      {cleaned && <p className="px-4 pb-2 text-xs text-ink-muted">{marksOnOriginal}</p>}
      <ProposalGate proposals={review.proposals} canAnswer={!cleaned && review.canAnswer} onAnswer={review.onAnswer} pageImages={pageImages} pages={pages} {...step} />
      <NewMarksStrip
        marks={newInOrder(marks.marks)}
        onShow={(mark) => {
          marks.highlight(mark.id);
          showMark(mark.id);
        }}
      />
    </>
  );
}

/** The findings panel and the two tabs, Findings and Marks, while a findings review is open or a run with a model stage goes. */
function FindingsSide({ panel, tabs, marks, cleaned, onAccept }: {
  readonly panel: NonNullable<WorkspaceProps["panel"]>;
  readonly tabs: WorkspaceProps["tabs"];
  readonly marks: WorkspaceProps["marks"];
  readonly cleaned: boolean;
  readonly onAccept: () => void;
}) {
  return (
    <>
      <PanelTabs
        tabs={tabs}
        items={[
          { tab: "findings", name: "Findings", panel: FINDINGS_PANEL_ID, count: panel.review.findings.length },
          { tab: "marks", name: "Marks", panel: MARKS_PANEL_ID, count: marks.marks.length },
        ]}
      />
      <FindingsPanel
        id={FINDINGS_PANEL_ID}
        behind={tabs.front !== "findings"}
        panel={panel}
        typeOptions={marks.typeOptions}
        onAccept={onAccept}
        {...(cleaned && { locked: "Findings can be changed on the original pages." })}
      />
    </>
  );
}

/** The text of the pages read so far, and what asks for another's. */
type PageTexts = Pick<ComponentProps<typeof MarksPanel>, "texts" | "onNeedText">;

/** The marks panel, with the gate and the new marks strip under its heading. */
function MarksSide({ marks, review, images, labelling, approved, editable, cleaned, pageImages, step, front, pages, reading }: Pick<WorkspaceProps, "marks" | "review" | "images" | "labelling" | "approved"> & {
  readonly editable: boolean;
  readonly cleaned: boolean;
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  readonly step: ProposedStep;
  readonly front: WorkspaceProps["tabs"]["front"] | undefined;
  readonly pages: DocumentHandle["pages"];
  readonly reading: PageTexts;
}) {
  return (
    <MarksPanel
      id={MARKS_PANEL_ID}
      {...reading}
      front={front}
      marks={marks.places}
      canMark={editable}
      approved={approved}
      images={images}
      typeOptions={marks.typeOptions}
      focus={marks}
      onRetype={marks.retype}
      onTickPlace={marks.tickPlace}
      onTickRow={marks.tickRow}
      onReach={marks.setReach}
      lost={review.lost}
      {...(labelling && { onLink: marks.link })}
    >
      <MarksPanelHead cleaned={cleaned && !approved} review={review} marks={marks} pageImages={pageImages} pages={pages} step={step} />
    </MarksPanel>
  );
}

/**
 * The marks panel at the right, and the splitter that resizes it. While a findings review is open,
 * or a run that has a model stage goes, the findings panel is there too, each under its tab: both
 * stay in the page, so what is folded, picked or open in one is kept while the other is in front.
 * Neither changes anything while the cleaned pages show.
 */
function SidePanel({
  output,
  handle,
  marks,
  review,
  panel,
  tabs,
  widths,
  onWidths,
  editable,
  images,
  labelling,
  approved,
  pageImages,
  step,
  reading,
}: WorkspaceProps & {
  readonly reading: PageTexts;
  /** Whether the marks, and the answers at the gate, can be changed now: on the original pages only. */
  readonly editable: boolean;
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  /** The proposed place stepped to from the gate. */
  readonly step: ProposedStep;
}) {
  useFocusAfterFindings(panel !== undefined);
  useFocusInFront(tabs.front);
  // Counts the presses of Accept, each of which starts the marks panel afresh, behind the findings,
  // so the marks accepted show, whatever fold was chosen before.
  const [accepts, setAccepts] = useState(0);
  const cleaned = output !== undefined;
  const { label, front } = sideOf(panel, tabs);
  return (
    <>
      <Splitter label={label} panel={SIDE_PANEL_ID} width={widths.marks} limits={marksPanelWidth} grows={-1} onResize={(width) => onWidths({ ...widths, marks: width })} />
      <div id={SIDE_PANEL_ID} className="flex min-h-0 shrink-0 flex-col bg-paper-raised" style={{ width: widths.marks }}>
        {panel !== undefined && <FindingsSide panel={panel} tabs={tabs} marks={marks} cleaned={cleaned} onAccept={() => setAccepts((count) => count + 1)} />}
        <MarksSide key={accepts} {...{ marks, review, images, labelling, approved, editable, cleaned, pageImages, step, reading }} front={front} pages={handle.pages} />
      </div>
    </>
  );
}
