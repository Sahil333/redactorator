import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { modelStageRunning } from "../engine/model/detection";
import type { PageIndex } from "../engine/model/geometry";
import type { Places } from "../engine/model/places";
import { isRemoved } from "../engine/model/removals";
import { useRestoreOpen, useSignedIn } from "./account/AccountGate";
import { AccountMenu } from "./account/AccountMenu";
import { PlanNotice } from "./account/PlanNotice";
import { countLimit } from "./account/steps";
import { useCleanedResult } from "./account/useCleanedResult";
import { ApproveDialog } from "./ApproveDialog";
import { download } from "./download";
import { DocumentTabs, DOCUMENT_PANEL_ID, tabId } from "./DocumentTabs";
import { DropZone } from "./DropZone";
import { Explorer, explorerWidth, type ExplorerProps } from "./Explorer";
import type { DocumentFacts } from "../engine/model/groundTruth";
import { LabelExport } from "./LabelExport";
import type { Tool } from "./marks";
import { notAddedMessages } from "./NotAdded";
import { choicesOf, everyDocument, joined, phaseOf, shownPhaseOf, type DocumentId, type OcrSetting, type Phase, type Project, type ProjectDocument, type Settings } from "../engine/model/project";
import type { EngineError, Refusal } from "../engine/api/errors";
import type { Added, IncomingFile, Session } from "../engine/api/facade";
import type { DocumentHandle, EngineState, SessionState, UndoStep } from "../engine/api/state";
import { withoutEnding, type Appearance, type Mode } from "../engine/model/document";
import { useChoicesCard } from "./AutoChoices";
import { RunButton, useAutoStarting, type Auto, type ModelControls } from "./AutoControls";
import { modelKinds } from "../engine/model/kinds";
import { modelSpec } from "../engine/model/modelSpec";
import type { AutoSettings } from "./SettingsPanel";
import { TopBar, type Editing, type History, type Restoring, type Versions } from "./TopBar";
import { AskDialog } from "./AskDialog";
import { autoRan, isAtAuto, PhaseBand, TabLine, type BandFacts } from "./PhaseBand";
import { BandActions, type Band } from "./BandActions";
import type { CopyText } from "./CopyText";
import { PasteDialog } from "./PasteDialog";
import { RemoveDocumentDialog, type Removing } from "./RemoveDocumentDialog";
import { Splitter } from "./Splitter";
import { useModelReady } from "./ModelDownload";
import { RestoreDialog } from "./RestoreDialog";
import { RestoreTab } from "./RestoreTab";
import { useRestore, type RestoreResult } from "./useRestore";
import { engineStatus } from "./engineStatus";
import { useDocumentInEngine } from "./useDocumentInEngine";
import type { useEngineError } from "./useEngineError";
import { makingText, useCleanedView, type Checked, type DownloadChoice, type SaveProblem } from "./useCleanedView";
import { useCopying, type CopyChoice } from "./useCopying";
import { useImages } from "./useImages";
import { incomingFiles, pastedFile, type ChosenFile } from "./incomingFiles";
import { useMarks } from "./useMarks";
import { earlierStepsText, errorText, passwordWaitsText, textMarkLost, valuesOnOriginal, waitingRefusalText } from "./errors";
import { useDownloadRules } from "./DownloadWarning";
import { focusGate } from "./ProposalGate";
import { useFindBar } from "./useFindBar";
import { Notifications } from "./Notifications";
import { useFindings, type Findings } from "./useFindings";
import { showStepped, steppedText, stepText } from "./undoSteps";
import { useMessages, type RemovalNotice } from "./useMessages";
import { withShared } from "../engine/model/acrossFiles";
import type { OutOfDate } from "./OutOfDate";
import { useMerging, type LeftApart } from "./useMerging";
import { reviewOf, type OpenValues } from "./useReview";
import { useSelected } from "./useSelected";
import { useFileWarnings, useWarnings } from "./useWarnings";
import type { FileWarnings } from "../engine/model/check";
import { useTabs, type Tab } from "./useTabs";
import { StandInsTab } from "./StandInsTab";
import { isRemoval } from "../engine/model/stretches";
import type { StandInsShown } from "./PageList";
import { useSaid } from "./useSaid";
import { useUndoKeys } from "./useUndoKeys";
import { focusSidePanel } from "./pageGeometry";
import { usePasswords, type Passwords } from "./usePasswords";
import { WaitingFiles } from "./WaitingFiles";
import { initialWidths, Workspace, type Gate, type PanelWidths } from "./Workspace";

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
  readonly onAutoSettings: AutoSettings["onChange"];
  readonly onOcrSetting: (ocr: OcrSetting) => void;
  readonly model: ModelControls;
  readonly labelling: boolean;
  /** Why something outside this project failed, such as saving the settings. */
  readonly problem: string | undefined;
  /** Whether that problem is the notice that the project's stand-ins file can't be read. */
  readonly problemUnreadable: boolean;
  readonly onClose: () => void;
}

interface Panels {
  readonly documents: boolean;
  readonly pages: boolean;
}

function statusText(worker: EngineState["worker"], operation: SessionState["operation"], shown: DocumentHandle | undefined, currentPage: PageIndex | undefined, isText: boolean): string {
  if (worker.status !== "ready" && worker.status !== "applying") return engineStatus(worker) ?? "";
  if (operation === "updating") return "Updating documents…";
  if (shown === undefined || isText) return "";
  return `Page ${(currentPage ?? 0) + 1} of ${shown.pages.length}`;
}

function saveLabels(session: Session, document: ProjectDocument, facts: DocumentFacts) {
  const truth = session.labelling.exportGroundTruth(document.id, facts);
  if (truth.ok) download(new Blob([JSON.stringify(truth.value, null, 2)], { type: "application/json" }), `${withoutEnding(document.file)}.truth.json`);
}

const EXPLORER_ID = "documents-list";

const panelButtons: readonly { readonly id: keyof Panels; readonly label: string; readonly icon: string }[] = [
  { id: "documents", label: "Documents", icon: "M4 3h8l4 4v10H4z M12 3v4h4" },
  { id: "pages", label: "Pages", icon: "M3 3h6v8H3z M11 3h6v8h-6z M3 13h6v4H3z M11 13h6v4h-6z" },
];

/** The thin strip at the far left that shows and hides the side panels, as in a code editor, with the account at its foot. */
function PanelStrip({ panels, isText, onToggle }: { readonly isText: boolean; readonly panels: Panels; readonly onToggle: (id: keyof Panels) => void }) {
  return (
    <div className="flex w-10 shrink-0 flex-col items-center gap-1.5 border-r border-rule bg-paper-sunk py-2">
      {panelButtons.filter(({ id }) => id !== "pages" || !isText).map((button) => (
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
      <div className="mt-auto">
        <AccountMenu placement="beside" />
      </div>
    </div>
  );
}

/** The panels beside the pages: which of those at the left show, and every one's width. */
function usePanels() {
  const [panels, setPanels] = useState<Panels>({ documents: true, pages: false });
  const [widths, setWidths] = useState(initialWidths);
  const togglePanel = (id: keyof Panels) => setPanels((current) => ({ ...current, [id]: !current[id] }));
  return { panels, togglePanel, widths, setWidths };
}

/** The gate of the open document; undefined at Auto, where what Auto finds answers many of its questions. */
function gateOf(session: Session, { detection, proposals, can }: SessionState, document: ProjectDocument | undefined): Gate | undefined {
  if (document === undefined || isAtAuto(document, detection.get(document.id))) return undefined;
  return {
    proposals: proposals.get(document.id),
    canAnswer: can.answer,
    onAnswer: (keys, answer) => void session.proposals.answer(document.id, keys, answer),
  };
}

const approvedText = (file: string) => `${file} is approved.`;

const documentOf = (project: Project, id: DocumentId | undefined) => joined(project).find((document) => document.id === id);

/**
 * Undo and redo on the tab's record, which need no document open, or on its open findings review.
 * `held`: a mark waits for its type, or the cleaned pages show. A step, once undone or redone, is
 * passed to `onStepped`.
 */
function historyOf(
  session: Session,
  { can, detection }: Pick<SessionState, "can" | "detection">,
  active: DocumentId,
  held: boolean,
  onStepped: (step: UndoStep, direction: "undo" | "redo") => void,
): History {
  const { nextUndo: undoing, nextRedo: redoing, earlierSteps = false } = detection.get(active) ?? {};
  const canUndo = !held && can.undo.has(active);
  const canRedo = !held && can.redo.has(active);
  const stepped = (direction: "undo" | "redo", step: UndoStep | undefined) => {
    if (session.history[direction](active).ok && step !== undefined) onStepped(step, direction);
  };
  return {
    canUndo,
    canRedo,
    ...(canUndo && undoing !== undefined && { undoStep: stepText(undoing) }),
    ...(canRedo && redoing !== undefined && { redoStep: stepText(redoing) }),
    ...(undoing === undefined && earlierSteps && { undoWaits: earlierStepsText }),
    onUndo: () => stepped("undo", undoing),
    onRedo: () => stepped("redo", redoing),
  };
}

/**
 * Undo and redo of the open document, from the top bar and the keys. `say` tells a screen reader of
 * each step, whose row or mark `shows` then selects.
 */
function useHistory(
  session: Session,
  state: Pick<SessionState, "can" | "detection">,
  active: DocumentId | undefined,
  held: boolean,
  { say, ...shows }: Parameters<typeof showStepped>[2] & { readonly say: (text: string) => void },
) {
  const onStepped = (step: UndoStep, direction: "undo" | "redo") => {
    say(steppedText(step, direction));
    showStepped(step, direction, shows);
  };
  const history = active && historyOf(session, state, active, held, onStepped);
  useUndoKeys(history);
  return history;
}

/** The last step on the open document, when it removed a value: what the message says of it, and takes back. */
function removalOf(session: Session, { detection }: Pick<SessionState, "detection">, active: DocumentId | undefined, history: History | undefined): RemovalNotice | undefined {
  const step = active === undefined ? undefined : detection.get(active)?.nextUndo;
  if (active === undefined || history === undefined || step?.kind !== "edit" || step.change !== "removed") return undefined;
  return { step, canUndo: history.canUndo, onUndo: history.onUndo, onOnlyHere: () => void session.review.onlyHere(active) };
}

/** Labelling mode's export of the open document's ground truth: its dialog, while it is open, and what opens it. */
function useLabelExport(session: Session, document: ProjectDocument | undefined, shown: DocumentHandle | undefined) {
  const [exporting, setExporting] = useState(false);
  const [lastFacts, setLastFacts] = useState<DocumentFacts | undefined>(undefined);
  const dialog = exporting && shown !== undefined && document !== undefined && (
    <LabelExport
      last={lastFacts}
      onExport={(facts) => {
        setLastFacts(facts);
        setExporting(false);
        saveLabels(session, document, facts);
      }}
      onClose={() => setExporting(false)}
    />
  );
  return { dialog, open: () => setExporting(true) };
}

const noPlaces: Places = { marks: [], visible: [] };

/** A document's places that its list has: a removed one is in none of its rows, and not drawn. */
const listedPlaces = ({ marks, visible }: ProjectDocument): Places => ({ marks, visible: visible.filter((mark) => !isRemoved(mark)) });

/**
 * The open document's values: its findings review and its marks, of which one is selected at a time,
 * the list they make, and what a screen reader is told of the marks and of undo.
 */
function useValues(
  { session, opened }: Pick<ProjectViewProps, "session" | "opened">,
  document: ProjectDocument | undefined,
  shown: DocumentHandle | undefined,
  settings: Settings,
) {
  const { project, detection, documentStatus } = opened;
  const selecting = useSelected();
  const { said, say } = useSaid();
  const findings = useFindings(session, detection, document?.id, joined(project), selecting);
  const marking = useMarks(session, shown, document === undefined ? noPlaces : listedPlaces(document), settings.customTypes, selecting, say);
  const lost = new Set(document && documentStatus.get(document.id)?.lost);
  const review = reviewOf(session, document && withShared(project, document), lost, marking, findings);
  // Approved, a document has nothing to pick.
  const pickable = document !== undefined && phaseOf(document) !== "approved" ? document.id : undefined;
  const merging = useMerging({ session, document: pickable, state: opened, review, select: marking.select, refuse: findings.refuse });
  const values: OpenValues = { findings, marking, review, merging };
  return { values, said, say };
}

const downloadAnyway = "Download anyway";

/** Why Approve is off, in the few words its button gives (docs/designs/phased-workbench.md, section 2). */
function approveReason(code: string, isText: boolean): string | undefined {
  if (code === "mark-lost") return isText ? textMarkLost : "A place no longer matches the page.";
  return code === "waiting-for-auto" || code === "proposals-open" || code === "search-running" ? errorText({ code }) : undefined;
}

/** Why a text can't be copied yet: a copy has to start within a press, so none waits for the check, or for the engine to show a file. */
function copyWaitsFor(searching: boolean, making: boolean, mode: Mode): string | undefined {
  if (searching) return errorText({ code: "search-running" });
  return making ? makingText(mode) : undefined;
}

/**
 * The open document's proposals at its downloads and Approve: the line before an approved file's
 * download or copy, and before a later draft's Download of its last version (CUJ 6), and why Approve is
 * refused. An approval refused for a proposal its own search found, and Check in the line, bring
 * the gate forward with the focus. A refusal of the approval shows through `refuse`.
 */
function useProposals(
  session: Session,
  { project, proposals, approveRefused, mode }: Pick<SessionState, "project" | "proposals" | "approveRefused" | "mode">,
  active: DocumentId | undefined,
  { cleaned, refuse }: {
    readonly cleaned: Pick<ReturnType<typeof useCleanedView>, "saving" | "making" | "download" | "downloadVersion" | "latestFile">;
    readonly refuse: (error: EngineError) => void;
  },
) {
  const document = documentOf(project, active);
  const found = active === undefined ? undefined : proposals.get(active);
  const onRetry = () => {
    if (active !== undefined) void session.proposals.search(active);
  };
  const approved = document !== undefined && phaseOf(document) === "approved";
  const copying = useCopying(active, cleaned.latestFile, useCleanedResult(session.projectId));
  const rules = useDownloadRules<DownloadChoice>({ document: active, approved, proposals: found, anyway: downloadAnyway, download: cleaned.download, onCheck: focusGate, onRetry });
  const copyRules = useDownloadRules<CopyChoice>({ document: active, approved, proposals: found, anyway: "Copy anyway", download: copying.copy, onCheck: focusGate, onRetry });
  const last = document?.versions.at(-1)?.number;
  const version = useDownloadRules<DownloadChoice>({
    document: active,
    approved: true,
    proposals: found && { search: found.search, values: found.inVersion ?? [] },
    anyway: downloadAnyway,
    download: (choice) => {
      if (last !== undefined) cleaned.downloadVersion(last, choice);
    },
    onCheck: focusGate,
    onRetry,
  });
  // Download waits, as while a save runs, for the approved document's check.
  const downloading = { saving: cleaned.saving || rules.waiting, onDownload: rules.onDownload };
  const copy: CopyText | undefined = document?.format === "text" ? { state: copying.state, why: copyWaitsFor(copyRules.searching, cleaned.making, mode), onCopy: copyRules.onDownload } : undefined;
  const refused = approveRefused === undefined ? undefined : approveReason(approveRefused, document?.format === "text");
  const onApprove = () => {
    if (active === undefined) return;
    void session.approval.plan(active).then((planned) => {
      if (planned.ok) return;
      if (planned.error.code === "proposals-open") focusGate();
      else refuse(planned.error);
    });
  };
  return { warnings: [rules.dialog, copyRules.dialog, version.dialog], approveWhy: refused, onApprove, copy, copyProblem: copying.problem, downloading, versionDownload: { saving: cleaned.saving || version.waiting, onDownload: version.onDownload } };
}

/**
 * Marking the open document: its findings review, its marks, undo and redo, its cleaned pages,
 * approving, and the controls the top bar shows. `away`: another kind of tab is in front of it, and
 * they are dimmed.
 */
function useEditing(
  { session, opened }: Pick<ProjectViewProps, "session" | "opened">,
  { active, shown, away, tabs, refuse }: {
    readonly active: DocumentId | undefined;
    readonly shown: DocumentHandle | undefined;
    readonly away: boolean;
    readonly tabs: readonly DocumentId[];
    /** Shows why a command the band sent was refused. */
    readonly refuse: (error: EngineError) => void;
  },
  settings: Settings,
  onFailure: ReturnType<typeof useEngineError>,
) {
  const { project, can, open, output, shownVersion, detection, mode } = opened;
  const [tool, setTool] = useState<Tool>("text");
  const activeDocument = documentOf(project, active);
  const { values, said, say } = useValues({ session, opened }, activeDocument, shown, settings);
  const { findings, marking } = values;
  const waiting = marking.pending !== undefined;
  const labels = useLabelExport(session, activeDocument, shown);
  const cleaned = useCleanedView(session, { open, output, shownVersion, can, mode }, activeDocument, { tabs, away, held: waiting }, onFailure, useCleanedResult(session.projectId));
  const images = useImages(session, active);
  const busy = waiting || !can.apply;
  // Nothing changes under the cleaned pages but an approval.
  const history = useHistory(session, { can, detection }, active, waiting || cleaned.shown || away, { say, review: findings.review, select: marking.select });
  const find = useFindBar(active, { away, shown: shown !== undefined });
  const proposing = useProposals(session, opened, active, { cleaned, refuse });
  const { downloading } = proposing;
  const isRunning = findings.lock?.kind === "running";
  const editing = editingOf(activeDocument, { tool, onTool: setTool, away, busy, isRunning, onExportLabels: labels.open }, { shown: cleaned.shown, making: cleaned.making, onToggle: cleaned.toggle, saving: downloading.saving });
  const band = activeDocument && bandOf(session, activeDocument, { isRunning, isWaiting: findings.lock?.kind === "waiting", proposing, making: cleaned.making, off: busy || away || !can.approve });
  // The top bar shows the document's controls once its pages show.
  return {
    values,
    history,
    // From the start, so no control shows that its phase takes away once its pages do.
    standing: editing,
    editing: shown && editing,
    tool,
    cleaned,
    copyProblem: proposing.copyProblem,
    labels: labels.dialog,
    warning: proposing.warnings,
    band,
    said,
    images,
    autoOff: cleaned.shown || away,
    find,
    locked: lockedWhy(cleaned, activeDocument),
  };
}

/** Why the values of `document` can't be changed, while its cleaned pages show. */
const lockedWhy = ({ shown }: Pick<ReturnType<typeof useCleanedView>, "shown">, document: ProjectDocument | undefined) => (shown ? valuesOnOriginal(document?.format === "text") : undefined);

/** The top bar's controls for `document`: its tools, off while another tab is in front or the cleaned pages show, and its phase. */
function editingOf(
  document: ProjectDocument | undefined,
  controls: Pick<Editing, "tool" | "onTool" | "away" | "busy" | "isRunning" | "onExportLabels">,
  cleaned: Editing["cleaned"],
): Editing | undefined {
  if (document === undefined) return undefined;
  return {
    ...controls,
    isText: document.format === "text",
    markingOff: controls.away || cleaned.shown,
    cleaned,
    phase: shownPhaseOf(document),
  };
}

/** The band's buttons for `document`: Skip; Approve off while `off`, with the proposals' reason; Copy of a text; and Download. */
function bandOf(
  session: Session,
  document: ProjectDocument,
  { isRunning, isWaiting, proposing, making, off }: { readonly isRunning: boolean; readonly isWaiting: boolean; readonly proposing: ReturnType<typeof useProposals>; readonly making: boolean; readonly off: boolean },
): Band {
  const { approveWhy: why, copy, downloading } = proposing;
  return {
    phase: shownPhaseOf(document),
    isRunning,
    isWaiting,
    onSkip: () => void session.review.skip(document.id),
    last: document.versions.at(-1)?.number,
    laterDraft: document.draft?.from !== undefined,
    approve: { off, ...(why !== undefined && { why }), onApprove: proposing.onApprove },
    copy,
    download: { ...downloading, making },
    versionDownload: proposing.versionDownload,
  };
}

/**
 * What Auto looks for in the project, the card that changes it, and starting a run
 * (docs/designs/phased-workbench.md, section 2). "Run without the model" leaves the model out where
 * the choice in force was saved: in the project's own, else in the user's for all projects.
 */
function useAuto(
  { session, opened: { project, detection }, settings, model, onAutoSettings }: Pick<ProjectViewProps, "session" | "opened" | "settings" | "model" | "onAutoSettings">,
  document: ProjectDocument | undefined,
  findings: Findings,
  off: boolean,
) {
  const saved = choicesOf(project, settings);
  const card = useChoicesCard(saved);
  const onPatternsOnly = () => {
    if (project.model === undefined) onAutoSettings({ auto: "patterns" });
    else session.choices.save({ ...saved, auto: "patterns" });
  };
  const starting = useAutoStarting({ findings, model, onPatternsOnly });
  const auto: Auto = { findings, off, model, asksForModel: modelKinds(modelSpec, saved) !== undefined, card, starting, hasRun: document !== undefined && autoRan(document, detection.get(document.id)) };
  const run = findings.here?.can.run;
  const choices = {
    saved,
    // A run the model alone holds back can start with choices that leave it out, and else asks about it.
    canRun: !off && findings.lock?.kind !== "waiting" && (run === true || run?.startsWith("model-") === true),
    onRunOnce: (once: typeof saved) => void starting.runOnce(once),
    onSave(chosen: typeof saved) {
      const kept = session.choices.save(chosen);
      return kept.ok ? undefined : (errorText(kept.error) ?? "");
    },
  };
  return { auto, choices, dialog: starting.dialog };
}

interface DocumentPanelProps extends Omit<Parameters<typeof Workspace>[0], "handle" | "currentPage" | "onCurrentPage"> {
  readonly front: Tab | undefined;
  /** The result of the restore tab in front, if one is. */
  readonly result: RestoreResult | undefined;
  /** Copies a restored text to the clipboard; whether it was copied. */
  readonly onCopy: (text: string) => Promise<boolean>;
  readonly active: DocumentId | undefined;
  readonly standInRows: SessionState["standIns"];
  readonly shown: DocumentHandle | undefined;
  readonly pageInView: PageInView | undefined;
  readonly onPageInView: (pageInView: PageInView) => void;
  /** What the panel says while no document is in front. */
  readonly emptyText: string;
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
 * The content of the tab in front: the Stand-ins tab; a restore result; a document's pages and
 * marks once the engine has it, or why it can't be shown.
 */
function TabContent({ front, result, onCopy, active, standInRows, shown, pageInView, onPageInView, emptyText, ...workspace }: Omit<DocumentPanelProps, "children">) {
  if (front?.kind === "stand-ins") return <StandInsTab rows={standInRows} session={workspace.session} />;
  if (front?.kind === "restore") return result === undefined ? null : <RestoreTab key={result.id} session={workspace.session} result={result} onCopy={onCopy} />;
  if (shown !== undefined && active !== undefined) {
    return (
      <Workspace
        key={active}
        {...workspace}
        handle={shown}
        currentPage={pageOf(pageInView, active)}
        onCurrentPage={(page) => onPageInView({ document: active, page })}
      />
    );
  }
  return (
    <DropZone onFiles={workspace.onFiles}>
      {active === undefined && <p className="m-auto p-8 text-ink-muted">{emptyText}</p>}
    </DropZone>
  );
}

/** What to do with no document in front; a project of waiting files alone has none to open, but a password may open one. */
function emptyTextOf({ project, waiting }: SessionState, passwords: Passwords) {
  if (waiting.length === 0 || everyDocument(project).length > 0) return "Open a document from the list, or drop PDFs, images or text files here to add them.";
  return waiting.some(passwords.isOpen) ? "Type a password in the list to open a file, or drop PDFs, images or text files here to add them." : "Drop PDFs, images or text files here to add them.";
}

/** The panel of the tab in front, with the notification area over it. */
function DocumentPanel({ children, ...content }: DocumentPanelProps) {
  return (
    <div
      id={DOCUMENT_PANEL_ID}
      role="tabpanel"
      aria-labelledby={content.front === undefined ? undefined : tabId(content.front)}
      className="relative flex min-h-0 min-w-0 flex-1"
    >
      {children}
      <TabContent {...content} />
    </div>
  );
}

/** "Paste text": its dialog while it is open, and what opens it, empty or with a text already in it, which can't be while nothing can be added. */
function usePasting({ project, can }: Pick<SessionState, "project" | "can">, onAdd: ComponentProps<typeof PasteDialog>["onAdd"]) {
  const [text, setText] = useState<string | undefined>(undefined);
  const dialog = text !== undefined && <PasteDialog projectName={project.name} initialText={text} onAdd={onAdd} onClose={() => setText(undefined)} />;
  return { dialog, start: () => setText(""), open: can.add ? setText : undefined };
}

/**
 * Adds chosen files to the project, and keeps the "files not added" notice: an add replaces it
 * with its own refusals, and one refused as a whole lists each file under the notice already shown.
 * With it, the passwords of the files that need one, whose messages the next add takes away; and
 * "Paste text", whose dialog shows its own refusals.
 */
function useAddFiles({ session, opened, initialRefused }: Pick<ProjectViewProps, "session" | "opened" | "initialRefused">, onAdded: (added: readonly DocumentId[]) => void) {
  const { user } = useSignedIn();
  const passwords = usePasswords(session, opened);
  const [refused, setRefused] = useState(initialRefused);
  /** Takes what an add answered: its refusals, which replace those shown, and its documents. */
  function landed({ refused: left, added, reading }: Added) {
    setRefused(left);
    // A document still being read can't be opened, so it gets no tab (docs/designs/ocr-and-images.md, T4).
    const unopened = new Set(reading);
    onAdded(added.filter((id) => !unopened.has(id)));
  }
  async function addAll(incoming: readonly IncomingFile[]) {
    passwords.clear();
    const result = await session.documents.add(incoming);
    if (result.ok) countLimit(user, result.value.refused);
    return result;
  }
  function add(files: readonly ChosenFile[]) {
    const incoming = incomingFiles(files);
    void addAll(incoming).then((result) => {
      if (result.ok) landed(result.value);
      else if (errorText(result.error) !== undefined) {
        // A refusal the app shows no sentence for came from a control it had disabled.
        setRefused((current) => [...current, ...incoming.map(({ name }) => ({ file: name, error: result.error }))]);
      }
    });
  }
  async function paste(text: string, name: string): Promise<EngineError | undefined> {
    const result = await addAll([pastedFile(text, name)]);
    if (!result.ok) return result.error;
    const [refusal] = result.value.refused;
    if (refusal === undefined) landed(result.value);
    return refusal?.error;
  }
  /** Forgets `dismissed`, whose message was put away. */
  const forget = (dismissed: readonly Refusal[]) => {
    const gone = new Set(dismissed);
    setRefused((current) => current.filter((each) => !gone.has(each)));
  };
  return { notAdded: notAddedMessages(user, refused, forget), add, pasting: usePasting(opened, paste), passwords };
}

function openInTabs(tabs: Pick<ReturnType<typeof useTabs>, "open">, documents: readonly DocumentId[]) {
  for (const document of documents) tabs.open(document);
  const [first] = documents;
  if (first !== undefined) tabs.open(first);
}

/**
 * Removing a document or a waiting file, which asks first: its dialog while it asks, and what asks.
 * Once removed, a document's tab closes; a refusal shows through `refuse` (docs/designs/ocr-and-images.md, T40).
 */
function useRemoveDocument(session: Session, closeTab: (tab: Tab) => void, refuse: (text: string | undefined) => void) {
  const [asking, setAsking] = useState<Removing | undefined>(undefined);
  async function remove(removing: Removing) {
    const removed = await ("waiting" in removing ? session.waiting.remove(removing.waiting.id) : session.documents.remove(removing.document.id));
    if (!removed.ok) refuse("waiting" in removing ? waitingRefusalText(removed.error) : errorText(removed.error));
    else if ("document" in removing) closeTab({ kind: "document", document: removing.document });
  }
  const dialog = asking && (
    <RemoveDocumentDialog
      removing={asking}
      onRemove={() => {
        setAsking(undefined);
        void remove(asking);
      }}
      onCancel={() => setAsking(undefined)}
    />
  );
  return { ask: setAsking, dialog };
}

/**
 * The notification area's messages for the open project, the way back from Razorpay's first, and
 * the top bar's rename and the removal of a document, whose refusals are among them; `closeTab`
 * closes a removed document's tab.
 */
function useProjectMessages(
  { session, opened, failure, problem, problemUnreadable, model }: Pick<ProjectViewProps, "session" | "opened" | "failure" | "problem" | "problemUnreadable" | "model">,
  { missing, activeDocument, findings, cleaned, copyProblem, unreadableRefusals, restore, closeTab, approved, removed, kept }: {
    /** Why the document in front can't be shown. */
    readonly missing: string | undefined;
    readonly activeDocument: ProjectDocument | undefined;
    readonly findings: Findings;
    /** Why the last Download saved nothing, and what the check found in the version's file shown. */
    readonly cleaned: { readonly saveProblem: SaveProblem | undefined; readonly versionWarnings: FileWarnings | undefined };
    readonly copyProblem: SaveProblem | undefined;
    readonly unreadableRefusals: number;
    readonly restore: Parameters<typeof useMessages>[0]["restore"];
    readonly closeTab: (tab: Tab) => void;
    readonly approved: Parameters<typeof useMessages>[0]["approved"];
    readonly removed: RemovalNotice | undefined;
    readonly kept: Parameters<typeof useMessages>[0]["kept"];
  },
) {
  const [refusal, setRefusal] = useState<{ readonly text: string } | undefined>(undefined);
  const { paymentMessages } = useSignedIn();
  const { output } = opened;
  const isText = activeDocument?.format === "text";
  const warnings = useWarnings(opened.warnings, activeDocument?.id, isText);
  const versionWarnings = useFileWarnings(cleaned.versionWarnings, isText);
  const modelReady = useModelReady(model.state);
  const messages = useMessages({
    findings,
    warnings: [...warnings.messages, ...versionWarnings.messages],
    error: failure.error === undefined ? undefined : { error: failure.error, onDismiss: failure.clear },
    making: opened.operation === "applying",
    mode: opened.mode,
    // The line that every check passed is not said of a file the check found anything in: the output's own document's.
    // The engine's output is always a preview: an approved document shows its version's kept file.
    checked: output && !opened.warnings.has(output.document) ? { output, from: isText ? textChecked(opened, output.document) : checkedFrom(opened) } : undefined,
    missing,
    saveProblem: cleaned.saveProblem,
    copyProblem,
    saveFailed: opened.save === "failed",
    problem,
    // Each refusal because the stand-ins file can't be read shows that notice again.
    problemAgain: problemUnreadable ? unreadableRefusals : 0,
    refusal,
    newMarks: newMarksOf(activeDocument),
    removal: removed,
    kept,
    approved,
    restore,
    modelReady,
    waiting: opened.waiting,
    notRun: opened.notRun,
    reading: {
      unread: opened.unread,
      ocr: opened.ocr,
      files: new Map(everyDocument(opened.project).map(({ id, file }) => [id, file])),
      onRetry: () => void session.documents.retryReading(),
    },
  });
  const refuse = (text: string | undefined) => setRefusal(text === undefined ? undefined : { text });
  function rename(name: string) {
    const renamed = session.project.rename(name);
    refuse(renamed.ok ? undefined : errorText(renamed.error));
  }
  const removal = useRemoveDocument(session, closeTab, refuse);
  return { messages: [...paymentMessages, ...messages], warned: warnings.places, rename, removal };
}

/** What a checked text was written from: its hidden values as the band counts them, and the places they stand at. */
const textChecked = ({ toApprove, writtenMarks = [] }: SessionState, document: DocumentId): Checked => ({ mode: "text", values: toApprove.get(document)?.values ?? 0, places: writtenMarks.length });

/** What the open document's checked file was written from, for the line after the check. */
function checkedFrom({ mode, writtenMarks: marks = [], writtenStandIns = [] }: SessionState): Checked {
  return mode === "redact" ? { mode, marks: marks.length } : { mode, replaced: writtenStandIns.length, boxes: marks.filter(isRemoval).length };
}

/** The stand-ins of the pseudonymised file shown, to underline on its pages, with their rows. */
/** The stand-ins the cleaned pages on show write, the preview's or an approved document's kept file's, with their table rows, to explain on the pages. */
function standInsShown({ writtenStandIns, standIns }: SessionState, { shown, versionStandIns }: Pick<ReturnType<typeof useCleanedView>, "shown" | "versionStandIns">): StandInsShown | undefined {
  const written = versionStandIns.length > 0 ? versionStandIns : writtenStandIns;
  if (!shown || written === undefined || written.length === 0) return undefined;
  return { written, rows: new Map(standIns === "unreadable" ? [] : standIns.map((row) => [row.standIn, row])) };
}

/** The open document's marks still flagged new, for the notification area. */
function newMarksOf(document: ProjectDocument | undefined) {
  const count = document?.marks.filter((mark) => mark.isNew).length ?? 0;
  return document === undefined || count === 0 ? undefined : { document: document.id, count };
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

/** How far the notification area keeps from the right: clear of the side panel, while a document's pages show. */
const notificationsRight = (shown: DocumentHandle | undefined, widths: PanelWidths) => (shown === undefined ? 0 : widths.values + 1);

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

/**
 * Restore: its dialog while it is open, the result of the restore tab in front, and what the top
 * bar's Restore and Download do. A restored result opens in a tab of its own, in front.
 */
function useRestoreView({ project, can }: Pick<SessionState, "project" | "can">, tabs: ReturnType<typeof useTabs>, restoring: ReturnType<typeof useRestore>, onPaste: ((text: string) => void) | undefined) {
  const [asking, setAsking] = useState(false);
  const { front } = tabs;
  // A restore's results are held in memory only, so leaving for sign-out or payment asks first.
  useRestoreOpen(restoring.results.length > 0);
  const result = front?.kind === "restore" ? restoring.results.find(({ id }) => id === front.id) : undefined;
  const dialog = asking && (
    <RestoreDialog
      projectName={project.name}
      onRestore={async (reply) => {
        const restored = await restoring.restore(reply);
        if (!restored.ok) return restored.refusal;
        const { id, name } = restored.result;
        tabs.select({ kind: "restore", id, name });
        return undefined;
      }}
      onPaste={
        onPaste &&
        ((text) => {
          setAsking(false);
          onPaste(text);
        })
      }
      onClose={() => setAsking(false)}
    />
  );
  const download = result && { label: result.kind === "pdf" ? "Download restored PDF" : "Download restored text", onClick: () => restoring.download(result) };
  const bar: Restoring = { can: can.restore, onOpen: () => setAsking(true), download };
  /** Closes a tab; a restore tab's result goes with it. */
  const close = (tab: Tab) => (tab.kind === "restore" ? restoring.discard(tab.id) : tabs.close(tab));
  return { result, dialog, bar, close };
}

/** Discard draft, which asks first, as it can't be undone: its dialog while it asks, and what asks. */
function useDiscard(session: Session, document: ProjectDocument | undefined, refuse: (error: EngineError) => void) {
  const [asking, setAsking] = useState(false);
  const last = document?.versions.at(-1)?.number;
  const dialog = asking && document !== undefined && last !== undefined && (
    <AskDialog
      title="Discard this draft?"
      action="Discard draft"
      tone="delete"
      onAgree={() => {
        setAsking(false);
        const discarded = session.versions.discard(document.id);
        if (!discarded.ok) refuse(discarded.error);
      }}
      onCancel={() => setAsking(false)}
    >
      <p>Changes since version {last} are lost for good.</p>
    </AskDialog>
  );
  return { ask: () => setAsking(true), dialog };
}

/** The line that a document was approved, said once its approval lands. */
function useApprovedNotice(documents: readonly ProjectDocument[]) {
  const [approved, setApproved] = useState<{ readonly text: string } | undefined>(undefined);
  const onApproved = (document: DocumentId) => {
    const file = documents.find(({ id }) => id === document)?.file;
    if (file !== undefined) setApproved({ text: approvedText(file) });
  };
  return { approved, onApproved };
}

/** The phase band of the document in front, with its buttons once its pages show. */
function DocumentBand({
  document,
  opened,
  band,
  auto,
  shown,
  front,
  onDiscard,
}: {
  readonly document: ProjectDocument | undefined;
  readonly opened: Pick<SessionState, "detection" | "proposals" | "toApprove" | "standIns">;
  readonly band: Band | undefined;
  readonly auto: Auto;
  /** Its pages show, so its buttons do. */
  readonly shown: boolean;
  /** The tab in front: another kind than a document's has its own line in the band's place. */
  readonly front: Tab | undefined;
  readonly onDiscard: () => void;
}) {
  if (front !== undefined && front.kind !== "document") return <TabLine tab={front} standIns={opened.standIns} />;
  if (document === undefined || band === undefined) return null;
  return (
    <PhaseBand document={document} facts={bandFacts(opened, document.id)}>
      {shown && <BandActions band={band} runAuto={<RunButton place="band" auto={auto} />} onDiscard={onDiscard} />}
    </PhaseBand>
  );
}

/** What the band knows of the document beyond its record. */
const bandFacts = ({ detection, proposals, toApprove }: Pick<SessionState, "detection" | "proposals" | "toApprove">, id: DocumentId): BandFacts => ({
  detection: detection.get(id),
  proposals: proposals.get(id),
  toApprove: toApprove.get(id) ?? { values: 0, lost: 0 },
});

/** The top bar's versions menu of `document`, once it has a version: New version in Approved, and each version's download, the latest asking first as the band's Download does. */
function versionsOf(
  session: Session,
  document: ProjectDocument | undefined,
  { band, cleaned }: { readonly band: Band | undefined; readonly cleaned: { readonly showOriginal: () => void; readonly downloadVersion: (number: number, choice: DownloadChoice) => void } },
): Versions | undefined {
  if (document === undefined || document.versions.length === 0) return undefined;
  const onDownload = (number: number, choice: DownloadChoice) => {
    if (band === undefined || number !== band.last) cleaned.downloadVersion(number, choice);
    else if (band.phase === "approved") band.download.onDownload(choice);
    else band.versionDownload.onDownload(choice);
  };
  if (phaseOf(document) !== "approved") return { document, onDownload };
  const onNewVersion = () => {
    if (session.versions.start(document.id).ok) cleaned.showOriginal();
  };
  return { document, onNewVersion, onDownload };
}

/** The open approved document's last version where it is outdated, with the top bar's New version. */
function outOfDateOf({ outOfDate }: Pick<SessionState, "outOfDate">, versions: ReturnType<typeof versionsOf>): OutOfDate | undefined {
  const version = versions?.document.versions.at(-1)?.number;
  if (version === undefined || versions?.onNewVersion === undefined || !outOfDate.has(versions.document.id)) return undefined;
  return { version, onNewVersion: versions.onNewVersion };
}

/** The files the last merge left with another stand-in, but for those a new version of is under way, and what starts one and opens it. */
function keptOf(session: Session, documents: readonly ProjectDocument[], left: LeftApart | undefined, open: (document: DocumentId) => void): Parameters<typeof useMessages>[0]["kept"] {
  if (left === undefined) return undefined;
  const approved = new Set(documents.filter((each) => phaseOf(each) === "approved").map(({ id }) => id));
  return {
    of: left,
    files: left.keeps.flatMap(({ standIn, files }) => files.filter(({ document }) => approved.has(document)).map(({ document, file }) => ({ document, file, standIn }))),
    onNewVersion(document) {
      if (session.versions.start(document).ok) open(document);
    },
  };
}

/** The open document's phase; Auto's while none is open. */
const phaseIn = (band: Band | undefined): Phase => band?.phase ?? "auto";

/** The appearance is changed on the original pages only. */
const appearanceSwitch = ({ onAppearance }: Pick<ProjectViewProps, "onAppearance">, { shown }: { readonly shown: boolean }) => (shown ? {} : { onAppearance });

interface DocumentsPaneProps extends Pick<ExplorerProps, "active" | "onOpen"> {
  readonly session: Session;
  readonly opened: SessionState;
  readonly worker: EngineState["worker"];
  readonly passwords: Passwords;
  readonly onRemove: (removing: Removing) => void;
  readonly width: number;
  readonly onWidth: (width: number) => void;
}

/** The document list at the left, and the splitter that resizes it. */
function DocumentsPane({ session, opened, worker, passwords, onOpen, onRemove, width, onWidth, active }: DocumentsPaneProps) {
  /** The next thing the user does here takes the last password's messages away. */
  const next =
    <T,>(act: (on: T) => void) =>
    (on: T) => {
      passwords.clear();
      act(on);
    };
  return (
    <>
      <Explorer
        id={EXPLORER_ID}
        width={width}
        documents={everyDocument(opened.project)}
        ocr={opened.ocr}
        onReadNext={(id) => void session.documents.readNext(id)}
        onTakeOut={(id) => session.detection.stop(id)}
        detection={opened.detection}
        proposals={opened.proposals}
        outOfDate={opened.outOfDate}
        onCheckAgain={(id) => void session.proposals.search(id)}
        adding={opened.adding}
        waiting={<WaitingFiles files={opened.waiting} passwords={passwords} waits={opened.can.add ? undefined : passwordWaitsText(worker)} onRemove={next((waiting) => onRemove({ waiting }))} />}
        onRemove={next((document) => onRemove({ document }))}
        canOpen={opened.can.switchDocument}
        active={active}
        onOpen={next(onOpen)}
      >
        <PlanNotice className="mt-auto border-t border-rule px-3 py-2 text-xs text-ink-muted" />
      </Explorer>
      <Splitter label="Resize the document list" panel={EXPLORER_ID} width={width} limits={explorerWidth} grows={1} onResize={onWidth} />
    </>
  );
}

/** An open project: its documents in the explorer and tabs, the open document's pages and marks. */
export function ProjectView(props: ProjectViewProps) {
  const { session, worker, failure, settings, labelling, onClose } = props;
  const { project, output, save, can, adding } = props.opened;
  useFlushOnLeave(session);
  const restoring = useRestore(session);
  const documents = joined(project);
  const tabs = useTabs(project.id, documents, props.opened.mode, restoring.results);
  const adder = useAddFiles(props, (added) => openInTabs(tabs, added));
  const restoreView = useRestoreView(props.opened, tabs, restoring, adder.pasting.open);
  const { active, front, away } = tabs;
  const activeDocument = documentOf(project, active);
  const isText = activeDocument?.format === "text";
  const { shown, missing } = useDocumentInEngine(session, props.opened.open, activeDocument, can.switchDocument, failure);
  const shownInFront = away ? undefined : shown;
  const { approved, onApproved } = useApprovedNotice(documents);
  const { values, history, standing, editing, tool, cleaned, copyProblem, labels, warning, said, images, autoOff, find, locked, band } = useEditing(
    props,
    { active, shown, away, tabs: tabs.documents, refuse: failure.failed },
    settings,
    failure,
  );
  const { findings } = values;
  const { auto, choices, dialog: downloadQuestion } = useAuto(props, activeDocument, findings, autoOff);
  const discarding = useDiscard(session, activeDocument, failure.failed);
  const versions = versionsOf(session, activeDocument, { band, cleaned });
  const { panels, togglePanel, widths, setWidths } = usePanels();
  const [pageInView, setPageInView] = useState<PageInView | undefined>(undefined);
  const { messages, warned, rename, removal } = useProjectMessages(props, {
    approved,
    missing,
    activeDocument,
    findings,
    cleaned,
    copyProblem,
    unreadableRefusals: cleaned.unreadable,
    restore: { notice: restoring.notice, problem: restoring.problem },
    closeTab: tabs.close,
    removed: removalOf(session, props.opened, active, history),
    kept: keptOf(session, documents, values.merging.left, tabs.open),
  });

  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)]">
      <TopBar
        labelling={labelling}
        projectName={project.name}
        onRename={rename}
        onProjects={onClose}
        saveState={save}
        status={statusText(worker, props.opened.operation, shownInFront, pageOf(pageInView, active), isText)}
        canAdd={can.add}
        onAdd={adder.add}
        onPaste={adder.pasting.start}
        history={history}
        standing={standing}
        editing={editing}
        versions={versions}
        auto={auto}
        choices={choices}
        appearance={settings.appearance}
        {...appearanceSwitch(props, cleaned)}
        autoSettings={{ choices: choicesOf(undefined, settings), onChange: props.onAutoSettings, modelInUse: modelStageRunning(props.opened.detection.values()) }}
        reading={{ ocr: settings.ocr, onChange: props.onOcrSetting }}
        mode={props.opened.mode}
        onMode={(mode) => session.output.setMode(mode)}
        restoring={restoreView.bar}
      />
      <div>
        <DocumentBand document={activeDocument} opened={props.opened} band={band} auto={auto} shown={shownInFront !== undefined} front={front} onDiscard={discarding.ask} />
      </div>
      <AddingStatus count={adding.length} />
      {/* Mounted before any run, so its first announcement is read out. */}
      <p aria-live="polite" className="sr-only">
        {findings.announcement}
      </p>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      {restoreView.dialog}
      {adder.pasting.dialog}
      {labels}
      {removal.dialog}
      {discarding.dialog}
      {downloadQuestion}
      {warning}
      <ApproveDialog
        session={session}
        approval={props.opened.approval}
        documents={documents}
        onApproved={onApproved}
      />
      <div className="flex min-h-0">
        <PanelStrip panels={panels} isText={isText} onToggle={togglePanel} />
        {panels.documents && (
          <DocumentsPane
            session={session}
            opened={props.opened}
            worker={worker}
            passwords={adder.passwords}
            active={tabs.inFront}
            onOpen={tabs.open}
            onRemove={removal.ask}
            width={widths.explorer}
            onWidth={(explorer) => setWidths((current) => ({ ...current, explorer }))}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <DocumentTabs
            tabs={tabs.row}
            front={front}
            canSwitch={can.switchDocument}
            onSelect={(tab) => {
              adder.passwords.clear();
              tabs.select(tab);
            }}
            onClose={restoreView.close}
          />
          <DocumentPanel
            front={front}
            result={restoreView.result}
            onCopy={restoring.copy}
            active={active}
            standInRows={props.opened.standIns}
            standIns={standInsShown(props.opened, cleaned)}
            shown={shown}
            pageInView={pageInView}
            onPageInView={setPageInView}
            emptyText={emptyTextOf(props.opened, adder.passwords)}
            session={session}
            output={cleaned.pages}
            outdated={cleaned.outdated}
            outOfDate={outOfDateOf(props.opened, versions)}
            canMark={can.mark}
            error={failure.error}
            warned={warned}
            onFailure={failure.failed}
            values={values}
            gate={gateOf(session, props.opened, activeDocument)}
            images={images}
            tool={tool}
            labelling={labelling}
            onFiles={adder.add}
            showPages={panels.pages}
            widths={widths}
            onWidths={setWidths}
            find={find}
            locked={locked}
            phase={phaseIn(band)}
          >
            <Notifications
              messages={[...messages, ...adder.notAdded]}
              opening={active}
              right={notificationsRight(shownInFront, widths)}
              onEmpty={focusSidePanel}
            />
          </DocumentPanel>
        </div>
      </div>
    </div>
  );
}
