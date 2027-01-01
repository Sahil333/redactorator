import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Appearance, Mode } from "../engine/model/document";
import { ChoicesButton } from "./AutoChoices";
import { RunButton, type Auto } from "./AutoControls";
import { DownloadAnnouncement } from "./ModelDownload";
import { ModeSwitch } from "./ModeSwitch";
import { PickFiles } from "./PickFiles";
import { Logo } from "./Logo";
import { SettingsPanel, type AutoSettings, type ReadingSetting } from "./SettingsPanel";
import type { Tool } from "./marks";
import type { DownloadChoice } from "./useCleanedView";
import { projectName, type Phase, type ProjectDocument } from "../engine/model/project";
import type { SessionState } from "../engine/api/state";
import { restoreIcon } from "./RestoreTab";
import { VersionsMenu } from "./VersionsMenu";

// A text cursor and a dashed square.
const tools: readonly { readonly id: Tool; readonly label: string; readonly icon: string; readonly dashed: boolean }[] = [
  { id: "text", label: "Select text", icon: "M10 4v12 M7 3.5h6 M7 16.5h6", dashed: false },
  { id: "box", label: "Draw box", icon: "M4 5h12v10H4z", dashed: true },
];

/** The open document's controls, in the same places on its original and its cleaned pages. */
export interface Editing {
  readonly tool: Tool;
  readonly onTool: (tool: Tool) => void;
  /** The document is a text, on which text is always selected and no box drawn, so it needs no tools. */
  readonly isText: boolean;
  /** While the document's cleaned pages show, or another kind of tab is in front, hand marking is off. */
  readonly markingOff: boolean;
  /** Another kind of tab is in front of the document: its eye, Download and Approve are dimmed. */
  readonly away: boolean;
  /** A new mark waits for its type, or the engine is at work: nothing can be applied or exported. */
  readonly busy: boolean;
  readonly cleaned: CleanedView;
  /** Its phase as the band shows it (docs/designs/phased-workbench.md, section 2). */
  readonly phase: Phase;
  /** Auto runs on it. */
  readonly isRunning: boolean;
  /** Labelling mode only. */
  readonly onExportLabels: () => void;
}

/** The eye's switch to the cleaned pages, and Download of the cleaned file. */
interface CleanedView {
  readonly shown: boolean;
  /** The cleaned file is being made and checked: the eye, while off, waits for it and keeps focus. */
  readonly making: boolean;
  /** A download is being saved: Download waits for it, and keeps focus. */
  readonly saving: boolean;
  readonly onToggle: () => void;
}

/** Restore's button, and Download of the restore result whose tab is in front. */
export interface Restoring {
  /** Whether the engine takes a restore: not while the project's stand-ins file can't be read. */
  readonly can: boolean;
  readonly onOpen: () => void;
  /** Saves the result in front, with its button's name; undefined while no restore tab is in front. */
  readonly download: { readonly label: string; readonly onClick: () => void } | undefined;
}

/** The open document's versions: New version on an approved one, and the menu of its versions, which shows also when it can't be opened. */
export interface Versions {
  readonly document: Pick<ProjectDocument, "versions" | "file">;
  /** Present on an approved document. */
  readonly onNewVersion?: (() => void) | undefined;
  readonly onDownload: (version: number, choice: DownloadChoice) => void;
}

export interface History {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** What undo takes back, or redo puts back: "mark Jane Roe", "untick 7788 2211". */
  readonly undoStep?: string;
  readonly redoStep?: string;
  /** Why undo stops here though there are earlier steps; absent when there are none, or it does not stop. */
  readonly undoWaits?: string;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}

interface TopBarProps {
  readonly labelling: boolean;
  readonly projectName: string;
  /** Renames the open project to the name typed, without spaces at either end. */
  readonly onRename: (name: string) => void;
  readonly onProjects: () => void;
  readonly saveState: SessionState["save"];
  readonly status: string;
  readonly canAdd: boolean;
  readonly onAdd: (files: readonly File[]) => void;
  readonly onPaste: () => void;
  /** Undefined while no document is open. */
  readonly history: History | undefined;
  readonly editing: Editing | undefined;
  /** The open document's, also before its pages show, which says which controls do; undefined while none is open. */
  readonly standing: Pick<Editing, "phase" | "isRunning" | "away"> | undefined;
  readonly versions: Versions | undefined;
  readonly auto: Auto;
  readonly choices: Omit<ComponentProps<typeof ChoicesButton>, "card" | "belowBand">;
  readonly appearance: Appearance;
  /** Absent while the cleaned pages show, where the appearance can't be changed. */
  readonly onAppearance?: (appearance: Appearance) => void;
  readonly autoSettings: AutoSettings;
  readonly reading: ReadingSetting;
  /** The mode files are made in, as the engine holds it. */
  readonly mode: Mode;
  readonly onMode: (mode: Mode) => void;
  readonly restoring: Restoring;
}

const saveText: Record<SessionState["save"], string> = { saved: "Saved", saving: "Saving…", failed: "Not saved" };

function ToolPicker({ tool, onTool, markingOff }: Pick<Editing, "tool" | "onTool" | "markingOff">) {
  return (
    <div role="group" aria-label="Tool" className="flex gap-0.5 rounded-md border border-rule bg-paper-raised p-0.5">
      {tools.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-label={option.label}
          title={option.label}
          aria-pressed={tool === option.id}
          disabled={markingOff}
          onClick={() => onTool(option.id)}
          className="grid h-7 w-8 place-items-center rounded text-ink enabled:hover:bg-paper-sunk disabled:opacity-40 aria-pressed:bg-paper-sunk aria-pressed:shadow-[inset_0_0_0_1px_var(--color-field)]"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] ${option.dashed ? "[stroke-dasharray:2.5_2]" : ""}`}>
            <path d={option.icon} />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** The project's name, which a click or Enter turns into a field: Enter renames, Escape or leaving the field keeps the name. */
function ProjectName({ name, onRename }: { readonly name: string; readonly onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Enter and Escape give focus back to the name; leaving the field leaves it where it went.
  const refocus = useRef(false);
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    buttonRef.current?.focus();
  }, [editing]);

  if (!editing) {
    return (
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Rename ${name}`}
        title="Rename"
        aria-current="page"
        onClick={() => setEditing(true)}
        className="min-w-0 truncate rounded px-1 text-ink hover:bg-paper-sunk"
      >
        {name}
      </button>
    );
  }
  return (
    <input
      aria-label="Project name"
      autoFocus
      defaultValue={name}
      size={Math.max(12, name.length + 2)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        // Focus goes back to the name at once; Enter's keypress would then click it open again.
        event.preventDefault();
        const typed = event.key === "Enter" ? projectName(event.currentTarget.value) : undefined;
        refocus.current = true;
        setEditing(false);
        if (typed !== undefined && typed !== name) onRename(typed);
      }}
      onBlur={() => {
        if (!refocus.current) setEditing(false);
      }}
      className="h-7 min-w-0 rounded border border-field bg-field-fill px-1.5 text-ink"
    />
  );
}

const historyIcons = {
  undo: "M7.5 4.5 4 8l3.5 3.5 M4 8h7.5a4.25 4.25 0 0 1 0 8.5H9",
  redo: "M12.5 4.5 16 8l-3.5 3.5 M16 8H8.5a4.25 4.25 0 0 0 0 8.5H11",
} as const;

/** Undo or Redo: `step`, what it acts on, is its description; otherwise `why`, the reason it is disabled. */
function HistoryButton({
  action,
  enabled,
  onClick,
  step,
  why,
}: {
  readonly action: keyof typeof historyIcons;
  readonly enabled: boolean;
  readonly onClick: () => void;
  readonly step: string | undefined;
  readonly why?: string | undefined;
}) {
  const label = action === "undo" ? "Undo" : "Redo";
  return (
    <button
      type="button"
      aria-label={label}
      title={step !== undefined ? `${label}: ${step}` : why !== undefined ? `${label}. ${why}` : label}
      aria-description={step ?? why}
      disabled={!enabled}
      onClick={onClick}
      className="grid size-8 place-items-center text-ink hover:bg-paper-sunk disabled:cursor-not-allowed disabled:text-field disabled:hover:bg-transparent"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-[18px] fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={historyIcons[action]} />
      </svg>
    </button>
  );
}

function HistoryButtons({ history }: { readonly history: History }) {
  return (
    <div role="group" aria-label="History" className="flex divide-x divide-rule overflow-hidden rounded-md border border-rule bg-paper-raised">
      <HistoryButton action="undo" enabled={history.canUndo} onClick={history.onUndo} step={history.undoStep} why={history.undoWaits} />
      <HistoryButton action="redo" enabled={history.canRedo} onClick={history.onRedo} step={history.redoStep} />
    </div>
  );
}

const viewIcons = {
  eye: "M2.5 10s2.75-5 7.5-5 7.5 5 7.5 5-2.75 5-7.5 5-7.5-5-7.5-5Z M10 12.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z",
  download: "M10 3.5v9 M6.25 9 10 12.75 13.75 9 M4 16.5h12",
  restore: restoreIcon,
  paste: "M7.25 4H5v13.25h10V4h-2.25 M7.25 2.75h5.5v2.75h-5.5z M7.75 9.25h4.5 M7.75 12.75h4.5",
} as const;

/** An icon's button, named `label`; `why` it is off, when it is, is its description and its hover text. */
function IconButton({ label, icon, why, ...button }: { readonly label: string; readonly icon: keyof typeof viewIcons; readonly why?: string | undefined } & Omit<ComponentProps<"button">, "type" | "aria-label" | "title" | "className" | "aria-description">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={why ?? label}
      aria-description={why}
      {...button}
      className="grid size-8 place-items-center rounded-md border border-rule text-ink enabled:hover:bg-paper-sunk disabled:opacity-40 aria-disabled:cursor-progress aria-pressed:border-accent aria-pressed:bg-accent-wash aria-pressed:text-accent"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={viewIcons[icon]} />
      </svg>
    </button>
  );
}

/** What the eye shows in each mode, in its name and in what a screen reader hears once it switches. */
const cleanedAs: Record<Mode, string> = { redact: "cleaned", pseudonymise: "pseudonymised" };

/** What the eye shows of a document: its pages, or a text. */
const shownOf = (isText: boolean) => (isText ? "text" : "pages");

/**
 * Says which pages show once the eye has switched them, by a press, a refusal or a change: a
 * screen reader hears it however focus sits.
 */
function ViewAnnouncement({ shown, mode, isText }: { readonly shown: boolean; readonly mode: Mode; readonly isText: boolean }) {
  const [first] = useState(shown);
  const [switched, setSwitched] = useState(false);
  if (!switched && shown !== first) setSwitched(true);
  return (
    <p aria-live="polite" className="sr-only">
      {switched && `Showing the ${shown ? cleanedAs[mode] : "original"} ${shownOf(isText)}.`}
    </p>
  );
}

// While the file is made, the eye and Download stay enabled so that they keep focus; the eye, while off, ignores presses.
const waits = ({ busy, cleaned }: Editing) => busy && !cleaned.making;

/** The eye, which switches between the original and the cleaned pages, named for the mode. */
function EyeButton({ editing, mode }: { readonly editing: Editing; readonly mode: Mode }) {
  const { cleaned, away, isText } = editing;
  return (
    <>
      <IconButton
        label={`Show ${cleaned.shown ? "original" : cleanedAs[mode]} ${shownOf(isText)}`}
        icon="eye"
        aria-pressed={cleaned.shown}
        data-tour="eye"
        aria-disabled={(cleaned.making && !cleaned.shown) || undefined}
        disabled={away || (!cleaned.shown && waits(editing))}
        onClick={cleaned.onToggle}
      />
      <ViewAnnouncement shown={cleaned.shown} mode={mode} isText={isText} />
    </>
  );
}

/**
 * Download of the restore result in front. A document's preview is never downloaded (owner, 25
 * December 2026); an approved document's Download is in the band.
 */
function RestoreDownload({ result }: { readonly result: Restoring["download"] }) {
  return result === undefined ? null : <IconButton label={result.label} icon="download" onClick={result.onClick} />;
}

function ExportLabels({ editing }: { readonly editing: Editing }) {
  return (
    <button type="button" disabled={editing.busy} onClick={editing.onExportLabels} className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk disabled:opacity-40">
      Export labels
    </button>
  );
}

/** New version, on an approved document, and the menu of its versions. */
function VersionButtons({ versions }: { readonly versions: Versions }) {
  return (
    <>
      {versions.onNewVersion !== undefined && (
        <button type="button" onClick={versions.onNewVersion} data-tour="new-version" className="h-8 rounded-md border border-rule px-3 hover:bg-paper-sunk">
          New version
        </button>
      )}
      <VersionsMenu document={versions.document} isTight={versions.onNewVersion === undefined} onDownload={versions.onDownload} />
    </>
  );
}

/** One group of the bar's controls, set closer together than the groups are. */
function Group({ children }: { readonly children: ReactNode }) {
  return <div className="flex shrink-0 items-center gap-2">{children}</div>;
}

/** The thin line between two groups of the bar. */
function Divider() {
  return <span aria-hidden="true" className="h-5 w-px shrink-0 bg-rule" />;
}

/** Which of the bar's controls show. */
interface Shown {
  readonly run: boolean;
  readonly choices: boolean;
  readonly tools: boolean;
  readonly history: boolean;
  /** The Redact and Pseudonymise switch, and the preview's eye. */
  readonly output: boolean;
}

/**
 * The controls the open document's phase can use (docs/designs/phased-workbench.md, section 2): at
 * Auto, what Auto looks for and the marking tools; while a run goes, no choices; in review, all, Run
 * Auto again among them; an approved document's, none that change it. Run Auto and Stop are the
 * band's at Auto and while a run goes. With another kind of tab in front, which has no band's
 * buttons, or none open, the bar holds them, as they can still be pressed or say why not.
 */
function shownIn(standing: TopBarProps["standing"]): Shown {
  const every: Shown = { run: true, choices: true, tools: true, history: true, output: true };
  if (standing === undefined || (standing.away && standing.phase !== "approved")) return every;
  if (standing.phase === "approved") return { run: false, choices: false, tools: false, history: false, output: true };
  if (standing.isRunning) return { ...every, run: false, choices: false };
  return standing.phase === "auto" ? { run: false, choices: true, tools: true, history: false, output: false } : every;
}

/** Whether the project's changes are stored. */
function SaveStatus({ state }: { readonly state: TopBarProps["saveState"] }) {
  return (
    <span className={`flex items-center gap-1.5 ${state === "failed" ? "text-mark" : "text-ink-muted"}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${state === "saved" ? "bg-pass" : state === "saving" ? "bg-field" : "bg-mark"}`} />
      <span>{saveText[state]}</span>
    </span>
  );
}

interface PhaseGroupProps extends TopBarProps {
  readonly shown: Shown;
}

/** Auto, what it looks for, and marking by hand. */
function MarkingGroup({ shown, auto, choices, standing, editing, history }: PhaseGroupProps) {
  if (!shown.run && !shown.choices && !shown.tools) return null;
  return (
    <>
      <Group>
        {shown.run && <RunButton place="bar" auto={auto} />}
        {shown.choices && <ChoicesButton {...choices} card={auto.card} belowBand={standing?.phase === "auto" && !standing.away} />}
        {editing && shown.tools && !editing.isText && <ToolPicker tool={editing.tool} onTool={editing.onTool} markingOff={editing.markingOff} />}
        {history && shown.history && <HistoryButtons history={history} />}
      </Group>
      <Divider />
    </>
  );
}

/** The output: its mode, the preview's eye, a restore's download, and an approved document's versions. */
function OutputGroup({ shown, mode, onMode, editing, restoring, versions, labelling }: PhaseGroupProps) {
  if (!shown.output && versions === undefined && !labelling) return null;
  return (
    <>
      <Group>
        {/* In a restore tab the switch is dimmed: its result is the same in both modes. */}
        {shown.output && <ModeSwitch mode={mode} onMode={onMode} held={restoring.download !== undefined ? "dimmed" : editing?.cleaned.saving ? "saving" : undefined} />}
        {editing && shown.output && <EyeButton editing={editing} mode={mode} />}
        <RestoreDownload result={restoring.download} />
        {versions && <VersionButtons versions={versions} />}
        {editing && labelling && <ExportLabels editing={editing} />}
      </Group>
      <Divider />
    </>
  );
}

/**
 * The bar, ordered by the steps of the work, with a thin line between the groups: the project; add
 * documents; Auto and marking; the output; restore; settings (docs/designs/pseudonyms-and-restore.md,
 * decision 52). The keyboard's order is the same. It keeps to one line from 1280 pixels: the status,
 * then the project's name, are cut short first.
 */
export function TopBar(props: TopBarProps) {
  const { labelling, restoring, auto } = props;
  const shown = shownIn(props.standing);
  return (
    <header data-tour="bar" className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-paper-raised px-4 py-2.5 max-[1400px]:gap-x-2 ${labelling ? "" : "min-[1280px]:flex-nowrap"}`}>
      <Logo />
      {labelling && (
        <span className="rounded border border-accent/40 bg-accent-wash px-1.5 py-0.5 text-xs text-accent">Labelling</span>
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-16 items-center gap-1.5 text-ink-muted">
        <a
          href="#projects"
          onClick={(event) => {
            event.preventDefault();
            props.onProjects();
          }}
          className="hover:text-ink hover:underline"
        >
          Projects
        </a>
        <span aria-hidden="true">/</span>
        <ProjectName name={props.projectName} onRename={props.onRename} />
      </nav>
      <SaveStatus state={props.saveState} />
      {/* The status takes the bar's spare room and is cut short there, so a longer status moves no control. */}
      <p role="status" className="min-w-0 flex-1 truncate text-ink-muted">
        {props.status}
      </p>
      <Divider />
      <PickFiles
        label="Add documents"
        disabled={!props.canAdd}
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md border border-rule hover:bg-paper-sunk has-disabled:cursor-not-allowed has-disabled:opacity-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        onFiles={props.onAdd}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5]">
          <path d="M5 2.75h6.5l3.5 3.5v11H5z M11.5 2.75v3.5H15 M10 9v6 M7 12h6" />
        </svg>
      </PickFiles>
      <IconButton label="Paste text" icon="paste" aria-haspopup="dialog" disabled={!props.canAdd} onClick={props.onPaste} />
      <Divider />
      <DownloadAnnouncement state={auto.model.state} source={auto.model.progress} />
      <MarkingGroup {...props} shown={shown} />
      <OutputGroup {...props} shown={shown} />
      <IconButton label="Restore" icon="restore" aria-haspopup="dialog" disabled={!restoring.can} onClick={restoring.onOpen} />
      <Divider />
      <SettingsPanel
        appearance={props.appearance}
        {...(props.onAppearance && { onAppearance: props.onAppearance })}
        auto={props.autoSettings}
        model={auto.model}
        reading={props.reading}
      />
    </header>
  );
}
