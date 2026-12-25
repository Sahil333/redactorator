import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Appearance, Mode } from "../engine/model/document";
import { AutoControls, type Auto } from "./AutoControls";
import { ModeSwitch } from "./ModeSwitch";
import { PickFiles } from "./PickFiles";
import { Logo } from "./Logo";
import { SettingsPanel, type AutoSettings, type ReadingSetting } from "./SettingsPanel";
import type { Tool } from "./marks";
import type { DownloadChoice } from "./useCleanedView";
import { projectName, type Phase, type ProjectDocument } from "../engine/model/project";
import type { SessionState } from "../engine/api/state";
import { checkedFile } from "./useCleanedView";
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
  /** While the document's cleaned pages show, or another kind of tab is in front, hand marking is off. */
  readonly markingOff: boolean;
  /** Another kind of tab is in front of the document: its eye, Download and Approve are dimmed. */
  readonly away: boolean;
  /** A new mark waits for its type, or the engine is at work: nothing can be applied or exported. */
  readonly busy: boolean;
  readonly cleaned: CleanedView;
  /** Its phase, from its record (docs/designs/phased-workbench.md, section 2). */
  readonly phase: Phase;
  /** Whether it is a draft of a later version: its own Download is in the band's ⋯ menu then. */
  readonly laterDraft: boolean;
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
  /** Why Download is off: a file not yet approved shows values hidden in other documents, or is still checked for them. */
  readonly off: string | undefined;
  readonly onToggle: () => void;
  readonly onDownload: () => void;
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
  /** What undo takes back, or redo puts back: "mark Jane Roe", "untick 7788 2211"; absent for a run's Accept. */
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
  /** Undefined while no document is open. */
  readonly history: History | undefined;
  readonly editing: Editing | undefined;
  readonly versions: Versions | undefined;
  readonly auto: Auto;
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
const outputPages: Record<Mode, { readonly show: string; readonly showing: string }> = {
  redact: { show: "Show cleaned pages", showing: "Showing the cleaned pages." },
  pseudonymise: { show: "Show pseudonymised pages", showing: "Showing the pseudonymised pages." },
};

/**
 * Says which pages show once the eye has switched them, by a press, a refusal or a change: a
 * screen reader hears it however focus sits.
 */
function ViewAnnouncement({ shown, mode }: { readonly shown: boolean; readonly mode: Mode }) {
  const [first] = useState(shown);
  const [switched, setSwitched] = useState(false);
  if (!switched && shown !== first) setSwitched(true);
  return (
    <p aria-live="polite" className="sr-only">
      {switched && (shown ? outputPages[mode].showing : "Showing the original pages.")}
    </p>
  );
}

// While the file is made, the eye and Download stay enabled so that they keep focus; the eye, while off, ignores presses.
const waits = ({ busy, cleaned }: Editing) => busy && !cleaned.making;

/** The eye, which switches between the original and the cleaned pages, named for the mode. */
function EyeButton({ editing, mode }: { readonly editing: Editing; readonly mode: Mode }) {
  const { cleaned, away } = editing;
  return (
    <>
      <IconButton
        label={cleaned.shown ? "Show original pages" : outputPages[mode].show}
        icon="eye"
        aria-pressed={cleaned.shown}
        data-tour="eye"
        aria-disabled={(cleaned.making && !cleaned.shown) || undefined}
        disabled={away || (!cleaned.shown && waits(editing))}
        onClick={cleaned.onToggle}
      />
      <ViewAnnouncement shown={cleaned.shown} mode={mode} />
    </>
  );
}

/**
 * Download: of the restore result in front, else of the open document's preview, named for the
 * mode. An approved document's Download, and a later draft's, are in the band.
 */
function DownloadButton({ editing, mode, result }: { readonly editing: Editing | undefined; readonly mode: Mode; readonly result: Restoring["download"] }) {
  if (result !== undefined) return <IconButton label={result.label} icon="download" onClick={result.onClick} />;
  if (editing === undefined || editing.phase === "approved" || editing.laterDraft) return null;
  const { cleaned } = editing;
  return (
    <IconButton
      label={checkedFile(mode).download}
      icon="download"
      why={cleaned.off}
      aria-disabled={cleaned.making || cleaned.saving || undefined}
      disabled={editing.away || waits(editing) || cleaned.off !== undefined}
      onClick={cleaned.onDownload}
      data-tour="download"
    />
  );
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
        <button type="button" onClick={versions.onNewVersion} className="h-8 rounded-md border border-rule px-3 hover:bg-paper-sunk">
          New version
        </button>
      )}
      <VersionsMenu document={versions.document} onDownload={versions.onDownload} />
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

/**
 * The bar, ordered by the steps of the work, with a thin line between the groups: the project; add
 * documents; mark; make the file; restore; settings (docs/designs/pseudonyms-and-restore.md,
 * decision 52). The keyboard's order is the same.
 */
export function TopBar(props: TopBarProps) {
  const { labelling, saveState, history, editing, restoring, versions } = props;
  // An approved document takes no marks, undo or run: those controls are not shown (owner, 25 December 2026).
  const marking = editing?.phase !== "approved";
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-paper-raised px-4 py-2.5">
      <Logo />
      {labelling && (
        <span className="rounded border border-accent/40 bg-accent-wash px-1.5 py-0.5 text-xs text-accent">Labelling</span>
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-ink-muted">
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
      <span className={`flex items-center gap-1.5 ${saveState === "failed" ? "text-mark" : "text-ink-muted"}`}>
        <span aria-hidden="true" className={`size-1.5 rounded-full ${saveState === "saved" ? "bg-pass" : saveState === "saving" ? "bg-field" : "bg-mark"}`} />
        <span>{saveText[saveState]}</span>
      </span>
      {/* The status takes the bar's spare room and is cut short there, so a longer status moves no control. */}
      <p role="status" className="min-w-0 flex-1 truncate text-ink-muted">
        {props.status}
      </p>
      <Divider />
      <PickFiles
        label="Add documents"
        disabled={!props.canAdd}
        className="grid size-8 cursor-pointer place-items-center rounded-md border border-rule hover:bg-paper-sunk has-disabled:cursor-not-allowed has-disabled:opacity-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        onFiles={props.onAdd}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5]">
          <path d="M5 2.75h6.5l3.5 3.5v11H5z M11.5 2.75v3.5H15 M10 9v6 M7 12h6" />
        </svg>
      </PickFiles>
      <Divider />
      {marking && (
        <>
          <Group>
            <AutoControls {...props.auto} />
            {editing && <ToolPicker tool={editing.tool} onTool={editing.onTool} markingOff={editing.markingOff} />}
            {history && <HistoryButtons history={history} />}
          </Group>
          <Divider />
        </>
      )}
      <Group>
        {/* In a restore tab the switch is dimmed: its result is the same in both modes. */}
        <ModeSwitch mode={props.mode} onMode={props.onMode} held={restoring.download !== undefined ? "dimmed" : editing?.cleaned.saving ? "saving" : undefined} />
        {editing && <EyeButton editing={editing} mode={props.mode} />}
        <DownloadButton editing={editing} mode={props.mode} result={restoring.download} />
        {versions && <VersionButtons versions={versions} />}
        {editing && labelling && <ExportLabels editing={editing} />}
      </Group>
      <Divider />
      <IconButton label="Restore" icon="restore" aria-haspopup="dialog" disabled={!restoring.can} onClick={restoring.onOpen} />
      <Divider />
      <SettingsPanel
        appearance={props.appearance}
        {...(props.onAppearance && { onAppearance: props.onAppearance })}
        profile={props.auto.profile}
        onSetProfile={props.auto.onSetProfile}
        auto={props.autoSettings}
        model={props.auto.model}
        reading={props.reading}
      />
    </header>
  );
}
