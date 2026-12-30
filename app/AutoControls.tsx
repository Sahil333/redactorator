import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { DocumentDetection, ModelState } from "../engine/api/state";
import type { AutoChoices } from "../engine/model/project";
import type { ChoicesCard } from "./AutoChoices";
import { DownloadModelDialog } from "./DownloadModelDialog";
import { autoLockText, downloadProgress } from "./errors";
import { autoLine, DownloadLine, DownloadPopover, type ProgressSource } from "./ModelDownload";
import { keepStorage } from "./useProjectsFolder";
import type { Findings } from "./useFindings";

/** The model of Auto mode's model stage, as the Auto button shows it, its download question acts on it and Settings removes it. */
export interface ModelControls {
  readonly state: ModelState;
  /** The download's bytes as they arrive, read only by what shows them. */
  readonly progress: ProgressSource;
  /** Agrees to the download and starts it. */
  readonly onDownload: () => void;
  /** Deletes the stored model and the agreement, from Settings. */
  readonly onRemove: () => void;
}

/** What Run Auto, or Stop, needs: the runs, the model, and the card whose boxes a press may take. */
export interface Auto {
  readonly findings: Findings;
  /** While the cleaned pages show, or another kind of tab is in front of the document, no run starts from here; Stop still ends one under way. */
  readonly off: boolean;
  readonly model: ModelControls;
  /** Whether the choices in force ask for the model: Auto runs the model, with at least one kind on. */
  readonly asksForModel: boolean;
  readonly card: ChoicesCard;
  readonly starting: AutoStarting;
  /** Whether Auto has run on the document: the button in the top bar then says "Run Auto again". */
  readonly hasRun: boolean;
}

const icons = {
  auto: "M8 4.5 9.6 9.4 14.5 11 9.6 12.6 8 17.5 6.4 12.6 1.5 11 6.4 9.4Z M15 1.5 15.8 3.7 18 4.5 15.8 5.3 15 7.5 14.2 5.3 12 4.5 14.2 3.7Z M16 12.5 16.6 14.4 18.5 15 16.6 15.6 16 17.5 15.4 15.6 13.5 15 15.4 14.4Z",
  stop: "M6.5 5h7A1.5 1.5 0 0 1 15 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 13.5v-7A1.5 1.5 0 0 1 6.5 5Z",
  takeOut: "M6.1 4.7 10 8.6l3.9-3.9 1.4 1.4L11.4 10l3.9 3.9-1.4 1.4L10 11.4l-3.9 3.9-1.4-1.4L8.6 10 4.7 6.1Z",
} as const;

export type AutoStarting = ReturnType<typeof useAutoStarting>;

/**
 * Starting a run from Run Auto, wherever it stands, or from the card: the question whether to
 * download the model, asked while the run needs one that is not stored. Download starts the
 * download and opens its popover under the button; "Run without the model" runs the pattern stage,
 * and leaves the model out of the choices in force from then on (`onPatternsOnly`), but for a run
 * given choices of its own, which stores nothing.
 */
export function useAutoStarting({ findings, model, onPatternsOnly }: Pick<Auto, "findings" | "model"> & { readonly onPatternsOnly: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<{ readonly once: AutoChoices | undefined } | undefined>(undefined);
  const waited = useRef(false);
  // After the button's own effect, which so reads whether the document waited until this very change.
  useEffect(() => {
    waited.current = findings.lock?.kind === "waiting";
  });
  function showProgress() {
    if (buttonRef.current === null) return;
    popoverRef.current?.showPopover({ source: buttonRef.current });
    buttonRef.current.focus();
  }
  return {
    buttonRef,
    popoverRef,
    /** Whether the open document waited in the queue when last drawn: the run that then starts is no press of the user's. */
    waited,
    ask: () => setAsking({ once: undefined }),
    /** Runs once with `once`, storing nothing. */
    async runOnce(once: AutoChoices) {
      const refused = await findings.run(once);
      if (refused === "model-absent") setAsking({ once });
      else if (refused === "model-downloading" || refused === "model-failed") showProgress();
    },
    dialog: asking && (
      <DownloadModelDialog
        onDownload={() => {
          // The question, a modal dialog, goes first: a popover opened under it would be left behind it, and focus with it.
          flushSync(() => setAsking(undefined));
          model.onDownload();
          showProgress();
        }}
        onPatternsOnly={() => {
          if (asking.once === undefined) onPatternsOnly();
          void findings.run(asking.once && { ...asking.once, auto: "patterns" });
        }}
        onClose={() => setAsking(undefined)}
      />
    ),
  };
}

/** Where focus goes as Run Auto gives way to Stop, which can stand elsewhere, and as the button is disabled. */
function useButtonFocus({ buttonRef: ref, waited }: Pick<AutoStarting, "buttonRef" | "waited">, idle: boolean, disabled: boolean) {
  // The button that started the run, in the top bar or a notification, goes with it, and focus with that
  // button. A queued run starts by itself: taking the focus then would have the next key the user presses stop it.
  useEffect(() => {
    if (!idle && !waited.current && document.activeElement === document.body) ref.current?.focus();
  }, [ref, waited, idle]);
  // Disabled under focus, as when the model is found missing, the button lets focus go, so a panel's heading can take it.
  useEffect(() => {
    if (disabled && document.activeElement === ref.current) ref.current?.blur();
  }, [ref, disabled]);
}

type Run = DocumentDetection["can"]["run"] | undefined;

/**
 * The download the Auto button shows: as the open document's run says; with no document open, as
 * the model's state says while the choices in force ask for the model, so the popover can still be opened
 * (owner, 19 December 2026).
 */
function downloadOf(run: Run, { state }: ModelControls, asked: boolean): "downloading" | "failed" | undefined {
  if (run === "model-downloading") return "downloading";
  if (run === "model-failed") return "failed";
  if (run !== undefined || !asked) return undefined;
  return state.is === "downloading" || state.is === "failed" ? state.is : undefined;
}

/**
 * What a press of the Auto button does: stop the run on the document, or take a waiting one out of the queue; while the model downloads or
 * its download failed, open the download's popover, whatever tab is in front or with none open;
 * run; or, while the model is not stored, ask about the download; or nothing, while it is disabled.
 */
function pressOf(lock: Findings["lock"], off: boolean, run: Run, download: ReturnType<typeof downloadOf>): "stop" | "progress" | "run" | "ask" | "none" {
  if (lock?.kind === "running" || lock?.kind === "waiting") return "stop";
  if (download !== undefined) return "progress";
  if (off) return "none";
  if (run === true) return "run";
  return run === "model-absent" ? "ask" : "none";
}

/** How much of the document the stage running has read, from 0 to 1: its pages, and of a text the parts of its one page; none while the model starts. */
function readShare({ page, pages, parts }: NonNullable<Findings["running"]>): number {
  const inPage = parts === undefined ? 0 : parts.read / parts.of;
  return (Math.max(0, page - 1) + inPage) / pages;
}

/** The line along the Auto button's bottom edge: what the stage running has read, or the model's download. */
function Line({ findings, idle, model, download }: { readonly findings: Findings; readonly idle: boolean; readonly model: ModelControls; readonly download: ReturnType<typeof downloadOf> }) {
  const { running } = findings;
  if (!idle) {
    const searched = running === undefined ? 0 : readShare(running);
    return <span aria-hidden="true" className={autoLine} style={{ width: `${searched * 100}%` }} />;
  }
  return download === "downloading" ? <DownloadLine source={model.progress} /> : null;
}

const looks = {
  band: "border-pass bg-pass-wash text-pass enabled:hover:shadow-[inset_0_0_0_1px_var(--color-pass)]",
  bar: "border-rule enabled:hover:bg-paper-sunk",
} as const;

/** What the Auto button says and draws: Stop, "Take out of queue", or Run Auto, by what `lock` says of the document. */
function faceOf(lock: Findings["lock"], download: ReturnType<typeof downloadOf>, isAgain: boolean): { readonly label: string; readonly icon: keyof typeof icons } {
  if (lock?.kind === "running") return { label: "Stop", icon: "stop" };
  if (lock?.kind === "waiting") return { label: "Take out of queue", icon: "takeOut" };
  return { label: download === "failed" ? "Download failed" : isAgain ? "Run Auto again" : "Run Auto", icon: "auto" };
}

/**
 * Run Auto, or during a run on the document Stop: in the band, the phase's main button; in the top
 * bar, "Run Auto again" once Auto has run. A line along its bottom edge grows with the pages the
 * stage running has read; the panel's sections say which stage, and which page. During a run on
 * another document it says where the run is, as its description and hover text, and a press puts the
 * document in the queue; it then takes it out again (docs/designs/auto-queue.md).
 * While the choices ask for the model (docs/designs/model-stage.md, section 13 and appendix D):
 * while it is not stored a press asks whether to download it, and agreeing opens the download's
 * popover; while it downloads the line along the bottom edge grows with it and a press opens the
 * popover; after a download failed it says so, and a press opens the popover, which offers to
 * download again. Pressed with boxes changed in the open card, it runs once with those.
 */
export function RunButton({ place, auto }: { readonly place: keyof typeof looks; readonly auto: Auto }) {
  const { findings, off, model, card, starting } = auto;
  const { here } = findings;
  const idle = findings.lock?.kind !== "running";
  const isWaiting = findings.lock?.kind === "waiting";
  const popoverId = useId();
  const download = isWaiting ? undefined : downloadOf(here?.can.run, model, auto.asksForModel);
  const press = pressOf(findings.lock, off, here?.can.run, download);
  const { label, icon } = faceOf(findings.lock, download, place === "bar" && auto.hasRun);
  // What the lock means for Auto: its description and its hover text, not a line in the message area (owner, 11 December 2026).
  const why = idle ? (autoLockText(findings.lock) ?? (download === "downloading" ? downloadProgress.downloading : undefined)) : undefined;
  const actions = { stop: findings.stop, progress: undefined, run: () => void findings.run(), ask: starting.ask, none: undefined };

  useButtonFocus(starting, idle, press === "none");

  return (
    <>
      <button
        ref={starting.buttonRef}
        type="button"
        aria-description={why}
        title={why}
        disabled={press === "none"}
        popoverTarget={press === "progress" ? popoverId : undefined}
        onPointerDown={card.onRunPressed}
        onClick={(event) => {
          // The second click of a double-click on Run Auto, which queued the document at the first.
          if (isWaiting && event.detail > 1) return;
          // A click from the keyboard counts no presses.
          const once = card.takeOnce(event.detail > 0);
          card.close();
          if (once === undefined || press === "stop") {
            actions[press]?.();
            return;
          }
          // Not the popover of the download that the saved choices wait for.
          event.preventDefault();
          void starting.runOnce(once);
        }}
        data-tour="auto"
        className={`auto-anchor relative flex h-8 items-center gap-1.5 overflow-hidden rounded-md border px-3 font-semibold whitespace-nowrap disabled:opacity-40 ${looks[isWaiting ? "bar" : place]}`}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-current">
          <path d={icons[icon]} />
        </svg>
        {label}
        <Line findings={findings} idle={idle} model={model} download={download} />
      </button>
      <DownloadPopover
        id={popoverId}
        popoverRef={starting.popoverRef}
        source={model.progress}
        state={model.state}
        onDownloadAgain={() => {
          keepStorage();
          model.onDownload();
          // Download again goes with the failure it answered; the popover stays open, and focus goes back to Run Auto.
          starting.buttonRef.current?.focus();
        }}
      />
    </>
  );
}
