import { useEffect, useId, useRef } from "react";
import type { Result } from "../engine/api/errors";
import type { Profile } from "../engine/model/detection";
import { lockText } from "./errors";
import { chipText, PatternsPopover } from "./Patterns";
import type { Findings } from "./useFindings";

/** What the Auto mode controls need: the project's profile, how to set it, and the runs. */
export interface Auto {
  /** Undefined until the user chooses. */
  readonly profile: Profile | undefined;
  readonly onSetProfile: (profile: Profile) => Result<void>;
  readonly findings: Findings;
  /** While the cleaned pages show, or another kind of tab is in front of the document, no run starts from here; Stop still ends one under way. */
  readonly off: boolean;
}

/**
 * Auto mode's controls in the top bar: the Auto button, and the chip that names the patterns and
 * opens their popover. The first run on a project with no profile opens the popover, whose Save
 * then stores the choice and starts the run.
 */
export function AutoControls({ profile, onSetProfile, findings, off }: Auto) {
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
      <AutoButton findings={findings} off={off} />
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
 * Auto, or during a run on the document Stop, in one button of one size, so nothing beside it
 * moves. A line along its bottom edge grows with the pages searched; the notification area says
 * which page. During a run on another document it is Auto, disabled, and says where the run is.
 */
function AutoButton({ findings, off }: { readonly findings: Findings; readonly off: boolean }) {
  const { here, running } = findings;
  const ref = useRef<HTMLButtonElement>(null);
  const idle = findings.lock?.kind !== "running";

  const disabled = idle && (off || here?.can.run !== true);

  // A run started or ended from elsewhere, such as a notification's Run, can leave focus nowhere when that button goes.
  const wasIdle = useRef(idle);
  useEffect(() => {
    if (wasIdle.current === idle) return;
    wasIdle.current = idle;
    if (document.activeElement === document.body) ref.current?.focus();
  }, [idle]);
  // A run that opens a findings review disables the button under focus: focus is let go, so the panel's heading takes it.
  useEffect(() => {
    if (disabled && document.activeElement === ref.current) ref.current?.blur();
  }, [disabled]);

  const searched = idle || running === undefined ? 0 : (running.page - 1) / running.pages;
  return (
    <button
      ref={ref}
      type="button"
      aria-description={idle ? lockText("auto", findings.lock) : undefined}
      disabled={disabled}
      onClick={idle ? () => findings.run() : findings.stop}
      className="relative flex items-center gap-1.5 overflow-hidden rounded-md border border-pass bg-pass-wash px-2.5 py-1.5 font-semibold text-pass enabled:hover:shadow-[inset_0_0_0_1px_var(--color-pass)] disabled:opacity-40"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-current">
        <path d={icons[idle ? "auto" : "stop"]} />
      </svg>
      {/* Both words take the same cell, the hidden one keeping the button as wide as the wider of them. */}
      <span className="grid">
        <span className={`[grid-area:1/1] ${idle ? "" : "invisible"}`}>Auto</span>
        <span className={`[grid-area:1/1] ${idle ? "invisible" : ""}`}>Stop</span>
      </span>
      {!idle && <span aria-hidden="true" className="absolute bottom-0 left-0 h-[3px] bg-pass" style={{ width: `${searched * 100}%` }} />}
    </button>
  );
}
