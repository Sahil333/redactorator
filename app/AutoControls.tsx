import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Result } from "../engine/api/errors";
import type { DocumentDetection, ModelState } from "../engine/api/state";
import type { Profile } from "../engine/model/detection";
import { DownloadModelDialog } from "./DownloadModelDialog";
import { downloadProgress, lockText } from "./errors";
import { DownloadAnnouncement, DownloadLine, DownloadPopover, type ProgressSource } from "./ModelDownload";
import { keepStorage } from "./useProjectsFolder";
import { chipText, PatternsPopover } from "./Patterns";
import type { Findings } from "./useFindings";

/** The model of Auto mode's model stage, as the Auto button shows it, its download question acts on it and Settings removes it. */
export interface ModelControls {
  readonly state: ModelState;
  /** Whether the settings ask for the model: Auto runs the model, with at least one kind on. */
  readonly asked: boolean;
  /** The download's bytes as they arrive, read only by what shows them. */
  readonly progress: ProgressSource;
  /** Agrees to the download and starts it. */
  readonly onDownload: () => void;
  /** Sets Auto to run the pattern stage alone. */
  readonly onPatternsOnly: () => void;
  /** Deletes the stored model and the agreement, from Settings. */
  readonly onRemove: () => void;
}

/** What the Auto mode controls need: the project's profile, how to set it, the runs, and the model. */
export interface Auto {
  /** Undefined until the user chooses. */
  readonly profile: Profile | undefined;
  readonly onSetProfile: (profile: Profile) => Result<void>;
  readonly findings: Findings;
  /** While the cleaned pages show, or another kind of tab is in front of the document, no run starts from here; Stop still ends one under way. */
  readonly off: boolean;
  readonly model: ModelControls;
}

/**
 * Auto mode's controls in the top bar: the Auto button, and the chip that names the patterns and
 * opens their popover. The first run on a project with no profile opens the popover, whose Save
 * then stores the choice and starts the run.
 */
export function AutoControls({ profile, onSetProfile, findings, off, model }: Auto) {
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const { asking } = findings;
  const text = chipText(profile);

  useEffect(() => {
    // With the chip as its source, the chip reads as expanded while the popover is open.
    if (asking && chipRef.current !== null) popoverRef.current?.showPopover({ source: chipRef.current });
  }, [asking]);

  return (
    <div className="flex items-center gap-2">
      <RunButton findings={findings} off={off} model={model} />
      <DownloadAnnouncement state={model.state} />
      <button
        ref={chipRef}
        type="button"
        popoverTarget={popoverId}
        aria-haspopup="dialog"
        aria-label={`Patterns: ${text}`}
        className="patterns-anchor flex items-center gap-1.5 rounded-md border border-rule bg-paper-raised py-1 pr-2 pl-2.5 text-xs text-ink-muted hover:bg-paper-sunk hover:text-ink"
      >
        {text}
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d="m6 8 4 4 4-4" />
        </svg>
      </button>
      <PatternsPopover
        id={popoverId}
        popoverRef={popoverRef}
        chipRef={chipRef}
        profile={profile}
        onSave={(chosen) => {
          const set = onSetProfile(chosen);
          if (set.ok && asking) findings.run();
          return set;
        }}
        canRun={!off && findings.here?.can.run === true}
        onRunOnce={findings.run}
        onClosed={() => {
          if (asking) findings.onAsked();
        }}
      />
    </div>
  );
}

const icons = {
  auto: "M8 4.5 9.6 9.4 14.5 11 9.6 12.6 8 17.5 6.4 12.6 1.5 11 6.4 9.4Z M15 1.5 15.8 3.7 18 4.5 15.8 5.3 15 7.5 14.2 5.3 12 4.5 14.2 3.7Z M16 12.5 16.6 14.4 18.5 15 16.6 15.6 16 17.5 15.4 15.6 13.5 15 15.4 14.4Z",
  stop: "M6.5 5h7A1.5 1.5 0 0 1 15 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 13.5v-7A1.5 1.5 0 0 1 6.5 5Z",
} as const;

/**
 * The download question, once a press of Auto has opened it: Download starts the download and
 * opens its popover; "Run without the model" runs the pattern stage.
 */
function useDownloadQuestion(model: ModelControls, run: () => void, showProgress: () => void) {
  const [asking, setAsking] = useState(false);
  const dialog = asking && (
    <DownloadModelDialog
      onDownload={() => {
        // The question, a modal dialog, goes first: a popover opened under it would be left behind it, and focus with it.
        flushSync(() => setAsking(false));
        model.onDownload();
        showProgress();
      }}
      onPatternsOnly={() => {
        model.onPatternsOnly();
        run();
      }}
      onClose={() => setAsking(false)}
    />
  );
  return { ask: () => setAsking(true), dialog };
}

/** Auto, or Stop during a run, in one cell as wide as the wider of them. */
function AutoOrStop({ idle }: { readonly idle: boolean }) {
  return (
    <span className="grid">
      <span className={`[grid-area:1/1] ${idle ? "" : "invisible"}`}>Auto</span>
      <span className={`[grid-area:1/1] ${idle ? "invisible" : ""}`}>Stop</span>
    </span>
  );
}

/** Where focus goes as the Auto button changes between Auto and Stop, and as it is disabled. */
function useButtonFocus(ref: RefObject<HTMLButtonElement | null>, idle: boolean, disabled: boolean) {
  // A run started or ended from elsewhere, such as a notification's Run, can leave focus nowhere when that button goes.
  const wasIdle = useRef(idle);
  useEffect(() => {
    if (wasIdle.current === idle) return;
    wasIdle.current = idle;
    if (document.activeElement === document.body) ref.current?.focus();
  }, [ref, idle]);
  // A run that opens a findings review disables the button under focus: focus is let go, so the panel's heading takes it.
  useEffect(() => {
    if (disabled && document.activeElement === ref.current) ref.current?.blur();
  }, [ref, disabled]);
}

type Run = DocumentDetection["can"]["run"] | undefined;

/**
 * The download the Auto button shows: as the open document's run says; with no document open, as
 * the model's state says while the settings ask for the model, so the popover can still be opened
 * (owner, 19 December 2026).
 */
function downloadOf(run: Run, { state, asked }: ModelControls): "downloading" | "failed" | undefined {
  if (run === "model-downloading") return "downloading";
  if (run === "model-failed") return "failed";
  if (run !== undefined || !asked) return undefined;
  return state.is === "downloading" || state.is === "failed" ? state.is : undefined;
}

/**
 * What a press of the Auto button does: stop the run on the document; while the model downloads or
 * its download failed, open the download's popover, whatever tab is in front or with none open;
 * run; or, while the model is not stored, ask about the download; or nothing, while it is disabled.
 */
function pressOf(idle: boolean, off: boolean, run: Run, download: ReturnType<typeof downloadOf>): "stop" | "progress" | "run" | "ask" | "none" {
  if (!idle) return "stop";
  if (download !== undefined) return "progress";
  if (off) return "none";
  if (run === true) return "run";
  return run === "model-absent" ? "ask" : "none";
}

/** The line along the Auto button's bottom edge: the pages the stage running has read, or the model's download. */
function Line({ findings, idle, model, download }: { readonly findings: Findings; readonly idle: boolean; readonly model: ModelControls; readonly download: ReturnType<typeof downloadOf> }) {
  const { running } = findings;
  if (!idle) {
    // None while the model starts.
    const searched = running === undefined ? 0 : Math.max(0, running.page - 1) / running.pages;
    return <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] bg-pass" style={{ width: `${searched * 100}%` }} />;
  }
  return download === "downloading" && model.state.is === "downloading" ? <DownloadLine source={model.progress} state={model.state} /> : null;
}

/**
 * Auto, or during a run on the document Stop, in one button of one size, so nothing beside it
 * moves. A line along its bottom edge grows with the pages the stage running has read; with the
 * model stage, the findings panel's dots say which stage, and which page. During a run on another
 * document it is Auto, disabled, and says where the run is, as its description and hover text.
 * While the settings ask for the model (docs/designs/model-stage.md, section 13 and appendix D):
 * while it is not stored a press asks whether to download it, and agreeing opens the download's
 * popover; while it downloads the line along the bottom edge grows with it and a press opens the
 * popover; after a download failed it says so, and a press opens the popover, which offers to
 * download again.
 */
function RunButton({ findings, off, model }: { readonly findings: Findings; readonly off: boolean; readonly model: ModelControls }) {
  const { here } = findings;
  const idle = findings.lock?.kind !== "running";
  const ref = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const showProgress = () => {
    if (ref.current === null) return;
    popoverRef.current?.showPopover({ source: ref.current });
    ref.current.focus();
  };
  const question = useDownloadQuestion(model, findings.run, showProgress);
  const download = downloadOf(here?.can.run, model);
  const press = pressOf(idle, off, here?.can.run, download);
  // Why the lock disables Auto: its description and its hover text, not a line in the message area (owner, 11 December 2026).
  const why = idle ? (lockText("auto", findings.lock) ?? (download === "downloading" ? downloadProgress.downloading : undefined)) : undefined;
  const actions = { stop: findings.stop, progress: undefined, run: () => findings.run(), ask: question.ask, none: undefined };

  useButtonFocus(ref, idle, press === "none");

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-description={why}
        title={why}
        disabled={press === "none"}
        popoverTarget={press === "progress" ? popoverId : undefined}
        onClick={actions[press]}
        className="auto-anchor relative flex items-center gap-1.5 overflow-hidden rounded-md border border-pass bg-pass-wash px-2.5 py-1.5 font-semibold text-pass enabled:hover:shadow-[inset_0_0_0_1px_var(--color-pass)] disabled:opacity-40"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-current">
          <path d={icons[idle ? "auto" : "stop"]} />
        </svg>
        {idle && download === "failed" ? <span>Download failed</span> : <AutoOrStop idle={idle} />}
        <Line findings={findings} idle={idle} model={model} download={download} />
      </button>
      <DownloadPopover
        id={popoverId}
        popoverRef={popoverRef}
        source={model.progress}
        state={model.state}
        onDownloadAgain={() => {
          keepStorage();
          model.onDownload();
          // Download again goes with the failure it answered; the popover stays open, and focus goes back to Auto.
          ref.current?.focus();
        }}
      />
      {question.dialog}
    </>
  );
}
