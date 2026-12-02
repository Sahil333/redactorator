import { useEffect, useState, type ReactNode } from "react";
import type { PageIndex } from "../engine/model/geometry";
import { ApproveDialog } from "./ApproveDialog";
import { baseName, download } from "./download";
import { DocumentTabs, DOCUMENT_PANEL_ID, tabId } from "./DocumentTabs";
import { DropZone } from "./DropZone";
import { Explorer } from "./Explorer";
import type { DocumentFacts } from "../engine/model/groundTruth";
import { LabelExport } from "./LabelExport";
import type { Tool } from "./marks";
import { NotAdded } from "./NotAdded";
import type { DocumentId, Project, ProjectDocument, Settings } from "../engine/model/project";
import type { Refusal } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, DocumentHandle, EngineState, SessionState } from "../engine/api/state";
import type { Appearance } from "../engine/model/document";
import { TopBar, type Editing, type History } from "./TopBar";
import { engineStatus } from "./engineStatus";
import { useDocumentInEngine } from "./useDocumentInEngine";
import type { useEngineError } from "./useEngineError";
import { useCleanedView, type Checked, type SaveProblem } from "./useCleanedView";
import { useImages } from "./useImages";
import { incomingFiles } from "./incomingFiles";
import { useMarks } from "./useMarks";
import { errorText } from "./errors";
import { Notifications } from "./Notifications";
import { useFindings, type Findings } from "./useFindings";
import { useMessages } from "./useMessages";
import { useTabs, type Tab } from "./useTabs";
import { StandInsTab } from "./StandInsTab";
import { isRemoval } from "../engine/model/stretches";
import type { StandInsShown } from "./PageList";
import { UndoFindingsDialog } from "./UndoFindingsDialog";
import { useUndoKeys } from "./useUndoKeys";
import { focusMarksPanel, initialWidths, Workspace, type Review } from "./Workspace";

interface ProjectViewProps {
  readonly session: Session;
  /** The Session's part of the engine's state. */
  readonly opened: SessionState;
  /** Files that could not be added when the project was made, still to be shown. */
  readonly initialRefused: readonly Refusal[];
  readonly worker: EngineState["worker"];
  /** What went wrong with the PDF worker, which opening a document or applying clears. */
  readonly failure: ReturnType<typeof useEngineError>;
  readonly settings: Settings;
  readonly onAppearance: (appearance: Appearance) => void;
  readonly labelling: boolean;
  /** Why something outside this project failed, such as saving the settings. */
  readonly problem: string | undefined;
  readonly onClose: () => void;
}

interface Panels {
  readonly documents: boolean;
  readonly pages: boolean;
}

function statusText(worker: EngineState["worker"], operation: SessionState["operation"], shown: DocumentHandle | undefined, currentPage: PageIndex | undefined): string {
  if (worker.status !== "ready" && worker.status !== "applying") return engineStatus(worker) ?? "";
  if (operation === "updating") return "Updating documents…";
  if (shown === undefined) return "";
  return `Page ${(currentPage ?? 0) + 1} of ${shown.pages.length}`;
}

function saveLabels(session: Session, document: ProjectDocument, facts: DocumentFacts) {
  const truth = session.labelling.exportGroundTruth(document.id, facts);
  if (truth.ok) download(new Blob([JSON.stringify(truth.value, null, 2)], { type: "application/json" }), `${baseName(document.file)}.truth.json`);
}

const panelButtons: readonly { readonly id: keyof Panels; readonly label: string; readonly icon: string }[] = [
  { id: "documents", label: "Documents", icon: "M4 3h8l4 4v10H4z M12 3v4h4" },
  { id: "pages", label: "Pages", icon: "M3 3h6v8H3z M11 3h6v8h-6z M3 13h6v4H3z M11 13h6v4h-6z" },
];

/** The thin strip at the far left that shows and hides the side panels, as in a code editor. */
function PanelStrip({ panels, onToggle }: { readonly panels: Panels; readonly onToggle: (id: keyof Panels) => void }) {
  return (
    <div className="flex w-10 shrink-0 flex-col items-center gap-1.5 border-r border-rule bg-paper-sunk pt-2">
      {panelButtons.map((button) => (
        <button
          key={button.id}
          type="button"
          aria-label={button.label}
          title={button.label}
          aria-pressed={panels[button.id]}
          onClick={() => onToggle(button.id)}
          className="grid size-8 place-items-center rounded-md text-ink-muted hover:text-ink aria-pressed:bg-paper-raised aria-pressed:text-ink aria-pressed:shadow-[0_0_0_1px_var(--color-rule)]"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5]">
            <path d={button.icon} />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** The open document's place in the project's review, for the workspace. */
function reviewOf(session: Session, { project, reach, documentStatus }: SessionState, document: ProjectDocument | undefined): Review {
  return {
    hidden: project.hidden,
    reach,
    lost: new Set(document && documentStatus.get(document.id)?.lost),
    onKeepHere: (mark) => {
      if (document !== undefined) session.marks.keepHere(document.id, mark.id);
    },
  };
}

const documentOf = (project: Project, id: DocumentId | undefined) => project.documents.find((document) => document.id === id);

/** An undo that would remove the marks a confirmed findings review made, waiting for its dialog. */
type FindingsUndo = Extract<DocumentDetection["nextUndo"], { kind: "findings" }> & { readonly document: DocumentId };

/**
 * Undo and redo on the tab's record, which need no document open. `held`: a mark waits for its
 * type, or the cleaned pages show. An undo of a confirmed findings review asks first, through `onAsk`.
 */
function historyOf(
  session: Session,
  { can, detection }: Pick<SessionState, "can" | "detection">,
  active: DocumentId,
  held: boolean,
  onAsk: (undo: FindingsUndo) => void,
): History {
  const next = detection.get(active)?.nextUndo;
  return {
    canUndo: !held && can.undo.has(active),
    canRedo: !held && can.redo.has(active),
    onUndo: () => (next?.kind === "findings" ? onAsk({ ...next, document: active }) : session.history.undo(active)),
    onRedo: () => session.history.redo(active),
  };
}

/** The undo of a confirmed findings review, which asks first: whether it asks, and its dialog while it does. */
function useFindingsUndo(session: Session) {
  const [undoing, setUndoing] = useState<FindingsUndo | undefined>(undefined);
  const dialog = undoing && (
    <UndoFindingsDialog
      values={undoing.values}
      marks={undoing.marks}
      onUndo={() => {
        setUndoing(undefined);
        session.history.undo(undoing.document);
      }}
      onCancel={() => setUndoing(undefined)}
    />
  );
  return { asking: undoing !== undefined, ask: setUndoing, dialog };
}

/** Undo and redo of the open document, from the top bar and the keys, and the dialog an undo of a confirmed findings review asks with. */
function useHistory(session: Session, state: Pick<SessionState, "can" | "detection">, active: DocumentId | undefined, held: boolean) {
  const findingsUndo = useFindingsUndo(session);
  const history = active && historyOf(session, state, active, held, findingsUndo.ask);
  // While the undo dialog asks, the keys would act on the record behind it.
  useUndoKeys(findingsUndo.asking ? undefined : history);
  return { history, dialog: findingsUndo.dialog };
}

/**
 * Marking the open document: its marks, undo and redo, its cleaned pages, approving, and the
 * controls the top bar shows. `away`: another kind of tab is in front of it, and they are dimmed.
 */
function useEditing(
  { session, opened: { project, can, output, detection, mode } }: Pick<ProjectViewProps, "session" | "opened">,
  { active, shown, away }: { readonly active: DocumentId | undefined; readonly shown: DocumentHandle | undefined; readonly away: boolean },
  settings: Settings,
  onFailure: ReturnType<typeof useEngineError>,
) {
  const [tool, setTool] = useState<Tool>("text");
  const [exporting, setExporting] = useState(false);
  const [lastFacts, setLastFacts] = useState<DocumentFacts | undefined>(undefined);
  const activeDocument = documentOf(project, active);
  const cleaned = useCleanedView(session, { output, can, mode }, activeDocument, onFailure);
  const images = useImages(session, active);
  const marking = useMarks(session, shown, activeDocument?.marks ?? [], settings.customTypes);
  const waiting = marking.pending !== undefined;
  const busy = waiting || !can.apply;
  // Nothing changes under the cleaned pages but an approval.
  const { history, dialog: undo } = useHistory(session, { can, detection }, active, waiting || cleaned.shown || away);

  const editing: Editing = {
    tool,
    onTool: setTool,
    markingOff: away || cleaned.shown || (active !== undefined && detection.get(active)?.findings !== undefined),
    away,
    busy,
    cleaned: { shown: cleaned.shown, making: cleaned.making, saving: cleaned.saving, onToggle: cleaned.toggle, onDownload: cleaned.download },
    review: activeDocument?.review ?? "not-started",
    canApprove: can.approve,
    onApprove: () => {
      if (active !== undefined) void session.approval.plan(active);
    },
    onExportLabels: () => setExporting(true),
  };
  /** Labelling mode's dialog, while it is open. */
  const labels = exporting && shown !== undefined && activeDocument !== undefined && (
    <LabelExport
      last={lastFacts}
      onExport={(facts) => {
        setLastFacts(facts);
        setExporting(false);
        saveLabels(session, activeDocument, facts);
      }}
      onClose={() => setExporting(false)}
    />
  );
  return { marking, history, editing, tool, cleaned, labels, undo, images, autoOff: cleaned.shown || away };
}

interface DocumentPanelProps extends Omit<Parameters<typeof Workspace>[0], "handle" | "currentPage" | "onCurrentPage"> {
  readonly front: Tab | undefined;
  readonly active: DocumentId | undefined;
  readonly standInRows: SessionState["standIns"];
  readonly shown: DocumentHandle | undefined;
  readonly missing: string | undefined;
  readonly pageInView: PageInView | undefined;
  readonly onPageInView: (pageInView: PageInView) => void;
  /** The notification area, over the pages. */
  readonly children: ReactNode;
}

interface PageInView {
  readonly document: DocumentId;
  readonly page: PageIndex | undefined;
}

const pageOf = (pageInView: PageInView | undefined, active: DocumentId | undefined) =>
  pageInView !== undefined && pageInView.document === active ? pageInView.page : undefined;

/**
 * The content of the tab in front: the Stand-ins tab; a document's pages and marks once the engine
 * has it, or why it can't be shown. A restore result shows nothing yet.
 */
function DocumentPanel({ front, active, standInRows, shown, missing, pageInView, onPageInView, children, ...workspace }: DocumentPanelProps) {
  return (
    <div
      id={DOCUMENT_PANEL_ID}
      role="tabpanel"
      aria-labelledby={front === undefined ? undefined : tabId(front)}
      className="relative flex min-h-0 min-w-0 flex-1"
    >
      {children}
      {front?.kind === "stand-ins" ? (
        <StandInsTab rows={standInRows} />
      ) : front?.kind === "restore" ? null : shown !== undefined && active !== undefined ? (
        <Workspace
          key={active}
          {...workspace}
          handle={shown}
          currentPage={pageOf(pageInView, active)}
          onCurrentPage={(page) => onPageInView({ document: active, page })}
        />
      ) : (
        <DropZone error={missing ?? errorText(workspace.error)} onFiles={workspace.onFiles}>
          {active === undefined && <p className="m-auto p-8 text-ink-muted">Open a document from the list, or drop PDFs here to add them.</p>}
        </DropZone>
      )}
    </div>
  );
}

/**
 * Adds chosen files to the project, and keeps the "files not added" notice: an add replaces it
 * with its own refusals, and one refused as a whole lists each file under the notice already shown.
 */
function useAddFiles(session: Session, initialRefused: readonly Refusal[], onAdded: (added: readonly DocumentId[]) => void) {
  const [refused, setRefused] = useState(initialRefused);
  function add(files: readonly File[]) {
    void session.documents.add(incomingFiles(files)).then((result) => {
      if (result.ok) {
        setRefused(result.value.refused);
        onAdded(result.value.added);
      } else if (errorText(result.error) !== undefined) {
        // A refusal the app shows no sentence for came from a control it had disabled.
        setRefused((current) => [...current, ...files.map(({ name }) => ({ file: name, error: result.error }))]);
      }
    });
  }
  return { refused, add, dismiss: () => setRefused([]) };
}

function openInTabs(tabs: Pick<ReturnType<typeof useTabs>, "open">, documents: readonly DocumentId[]) {
  for (const document of documents) tabs.open(document);
  const [first] = documents;
  if (first !== undefined) tabs.open(first);
}

/**
 * The notification area's messages for the open project, and the top bar's rename, whose refusal
 * is one of them.
 */
function useProjectMessages(
  { session, opened, failure, problem }: Pick<ProjectViewProps, "session" | "opened" | "failure" | "problem">,
  { shown, activeDocument, findings, saveProblem, unreadableRefusals }: {
    readonly shown: DocumentHandle | undefined;
    readonly activeDocument: ProjectDocument | undefined;
    readonly findings: Findings;
    readonly saveProblem: SaveProblem | undefined;
    readonly unreadableRefusals: number;
  },
) {
  const [renameRefusal, setRenameRefusal] = useState<{ readonly text: string } | undefined>(undefined);
  const { output } = opened;
  const messages = useMessages({
    findings,
    error: shown === undefined || failure.error === undefined ? undefined : { error: failure.error, onDismiss: failure.clear },
    making: opened.operation === "applying",
    mode: opened.mode,
    checked: output && { output, from: checkedFrom(opened, activeDocument), approved: activeDocument?.review === "approved" },
    saveProblem,
    saveFailed: opened.save === "failed",
    problem,
    unreadableRefusals,
    renameRefusal,
    newMarks: newMarksOf(activeDocument, opened.newFrom),
  });
  function rename(name: string) {
    const renamed = session.project.rename(name);
    const text = renamed.ok ? undefined : errorText(renamed.error);
    setRenameRefusal(text === undefined ? undefined : { text });
  }
  return { messages, rename };
}

/** What the open document's checked file was written from, for the line after the check. */
function checkedFrom({ mode, writtenStandIns = [] }: SessionState, document: ProjectDocument | undefined): Checked {
  const marks = document?.marks ?? [];
  return mode === "redact" ? { mode, marks: marks.length } : { mode, replaced: writtenStandIns.length, boxes: marks.filter(isRemoval).length };
}

/** The stand-ins of the pseudonymised file shown, to underline on its pages, with their rows. */
function standInsShown({ writtenStandIns, standIns }: SessionState, cleanedShown: boolean): StandInsShown | undefined {
  if (!cleanedShown || writtenStandIns === undefined || writtenStandIns.length === 0) return undefined;
  return { written: writtenStandIns, rows: new Map(standIns === "unreadable" ? [] : standIns.map((row) => [row.standIn, row])) };
}

/** The open document's new marks for the notification area: how many, and the documents whose approval brought them. */
function newMarksOf(document: ProjectDocument | undefined, from: readonly string[]) {
  const count = document?.marks.filter((mark) => mark.isNew).length ?? 0;
  return document === undefined || count === 0 ? undefined : { document: document.id, count, from };
}

/**
 * "Preparing 2 documents…" for a screen reader. Mounted before any add, and apart from the
 * documents list, which can be hidden, so each add is announced as it starts.
 */
function AddingStatus({ count }: { readonly count: number }) {
  return (
    <p aria-live="polite" className="sr-only">
      {count > 0 && `Preparing ${count === 1 ? "1 document" : `${count} documents`}…`}
    </p>
  );
}

/** Saves every change so far when the page is left. */
function useFlushOnLeave(session: Session) {
  useEffect(() => {
    const flush = () => void session.flush();
    addEventListener("pagehide", flush);
    return () => {
      removeEventListener("pagehide", flush);
      flush();
    };
  }, [session]);
}

/** An open project: its documents in the explorer and tabs, the open document's pages and marks. */
export function ProjectView(props: ProjectViewProps) {
  const { session, worker, failure, settings, labelling, onClose } = props;
  const { project, output, save, can, adding } = props.opened;
  useFlushOnLeave(session);
  const tabs = useTabs(project.id, project.documents, props.opened.mode);
  const { active, front, away } = tabs;
  const activeDocument = documentOf(project, active);
  const { shown, missing } = useDocumentInEngine(session, props.opened.open, activeDocument, can.switchDocument, failure);
  const shownInFront = away ? undefined : shown;
  const adder = useAddFiles(session, props.initialRefused, (added) => openInTabs(tabs, added));
  const { marking, history, editing, tool, cleaned, labels, undo, images, autoOff } = useEditing(props, { active, shown, away }, settings, failure);
  const findings = useFindings(session, props.opened.detection, active);
  const [panels, setPanels] = useState<Panels>({ documents: true, pages: false });
  const [pageInView, setPageInView] = useState<PageInView | undefined>(undefined);
  const [widths, setWidths] = useState(initialWidths);
  const { messages, rename } = useProjectMessages(props, { shown, activeDocument, findings, saveProblem: cleaned.saveProblem, unreadableRefusals: cleaned.unreadable });

  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)]">
      <TopBar
        labelling={labelling}
        projectName={project.name}
        onRename={rename}
        onProjects={onClose}
        saveState={save}
        status={statusText(worker, props.opened.operation, shownInFront, pageOf(pageInView, active))}
        canAdd={can.add}
        onAdd={adder.add}
        history={history}
        editing={shown === undefined ? undefined : editing}
        auto={{ profile: project.profile, onSetProfile: (profile) => session.profile.set(profile), findings, off: autoOff }}
        appearance={settings.appearance}
        {...(!cleaned.shown && { onAppearance: props.onAppearance })}
        mode={props.opened.mode}
        onMode={(mode) => session.output.setMode(mode)}
      />
      <AddingStatus count={adding.length} />
      {labels}
      {undo}
      <ApproveDialog session={session} approval={props.opened.approval} documents={project.documents} />
      <div className="flex min-h-0">
        <PanelStrip panels={panels} onToggle={(id) => setPanels((current) => ({ ...current, [id]: !current[id] }))} />
        {panels.documents && <Explorer documents={project.documents} adding={adding} active={tabs.inFront} canOpen={can.switchDocument} onOpen={tabs.open} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <NotAdded refused={adder.refused} onDismiss={adder.dismiss} />
          <DocumentTabs tabs={tabs.row} front={front} canSwitch={can.switchDocument} onSelect={tabs.select} onClose={tabs.close} />
          <DocumentPanel
            front={front}
            active={active}
            standInRows={props.opened.standIns}
            standIns={standInsShown(props.opened, cleaned.shown)}
            shown={shown}
            missing={missing}
            pageInView={pageInView}
            onPageInView={setPageInView}
            session={session}
            output={cleaned.pages}
            ready={worker.status === "ready"}
            canMark={can.mark}
            error={failure.error}
            onFailure={failure.failed}
            marks={marking}
            findings={findings.review}
            review={reviewOf(session, props.opened, activeDocument)}
            images={images}
            tool={tool}
            labelling={labelling}
            onFiles={adder.add}
            showPages={panels.pages}
            widths={widths}
            onWidths={setWidths}
          >
            <Notifications messages={messages} opening={active} right={shownInFront === undefined ? 0 : widths.marks + 1} onEmpty={focusMarksPanel} />
          </DocumentPanel>
        </div>
      </div>
    </div>
  );
}
