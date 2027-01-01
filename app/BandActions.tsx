import { useId, type ReactNode } from "react";
import type { Phase } from "../engine/model/project";
import { CopyNote, CopyTextButton, type CopyText } from "./CopyText";
import { MenuItem, MenuPopover } from "./Menu";
import type { DownloadChoice } from "./useCleanedView";

/** What the band's buttons do for the open document, and why each is off while it is. */
export interface Band {
  /** Its phase as the band shows it. */
  readonly phase: Phase;
  /** Auto runs on it. */
  readonly isRunning: boolean;
  /** It waits in the Auto queue. */
  readonly isWaiting: boolean;
  readonly onSkip: () => void;
  /** The number of its last version, if it has one. */
  readonly last: number | undefined;
  /** It is a draft of a later version. */
  readonly laterDraft: boolean;
  readonly approve: { readonly off: boolean; readonly why?: string; readonly onApprove: () => void };
  /** The approved text's Copy; absent on any other document. */
  readonly copy?: CopyText | undefined;
  /** The approved document's Download. */
  readonly download: { readonly saving: boolean; readonly making: boolean; readonly onDownload: (choice: DownloadChoice) => void };
  /** A later draft's Download of its last version, always usable. */
  readonly versionDownload: { readonly saving: boolean; readonly onDownload: (choice: DownloadChoice) => void };
}

const downloadIcon = "M10 3.5v9 M6.25 9 10 12.75 13.75 9 M4 16.5h12";

function DownloadIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={downloadIcon} />
    </svg>
  );
}

/** What each choice of a version's Download is called. */
const choiceWords: Record<DownloadChoice, string> = { redacted: "Redacted", pseudonymised: "Pseudonymised", both: "Both (.zip)" };

/**
 * The three files a version's Download offers, whatever the switch shows: the redacted file, the
 * pseudonymised one, or both in one .zip (owner, 25 December 2026). `of` names them for a screen reader.
 */
export function DownloadChoices({ of, onPick }: { readonly of: string; readonly onPick: (choice: DownloadChoice) => void }) {
  return (["redacted", "pseudonymised", "both"] as const).map((choice) => (
    <MenuItem key={choice} label={choiceWords[choice]} name={`${of} ${choiceWords[choice].toLowerCase()}`} icon={downloadIcon} onSelect={() => onPick(choice)} />
  ));
}

/** The approved document's Download: a menu of its last version's files. `tone`: its colours, which a text gives to Copy. */
function ApprovedDownload({ download, tone }: Pick<Band, "download"> & { readonly tone: string }) {
  const menuId = useId();
  return (
    <>
      <button
        type="button"
        data-tour="download"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-disabled={download.saving || download.making || undefined}
        className={tone}
      >
        <DownloadIcon />
        Download
      </button>
      <MenuPopover id={menuId} label="Download">
        <DownloadChoices of="Download" onPick={download.onDownload} />
      </MenuPopover>
    </>
  );
}

const button = "flex h-8 items-center gap-1.5 rounded-md border px-3 disabled:opacity-40 aria-disabled:cursor-progress";

const quiet = `${button} border-rule enabled:hover:bg-paper-sunk`;

const mainButton = `${button} border-done bg-done font-semibold text-white enabled:hover:bg-done/85`;

/** The approved document's buttons: Download, or for a text Copy with Download beside it. */
function ApprovedActions({ download, copy }: Pick<Band, "download" | "copy">) {
  if (copy === undefined) return <ApprovedDownload download={download} tone={mainButton} />;
  return (
    <>
      <CopyTextButton copy={copy} className={mainButton} />
      <ApprovedDownload download={download} tone={quiet} />
      <CopyNote state={copy.state} />
    </>
  );
}

/**
 * The buttons beside the band's steps (docs/designs/phased-workbench.md, section 2), of which one
 * is the phase's main button: in Auto, `runAuto` with Skip; while a run goes, `runAuto` alone, which
 * is Stop, and so while a document at Auto waits for one, when it takes it out of the queue; in review Approve, off with its reason while values wait or a check runs, with Discard
 * draft in a later draft; and in Approved, Download, always on, or for a text Copy.
 */
export function BandActions({ band, runAuto, onDiscard }: { readonly band: Band; readonly runAuto: ReactNode; readonly onDiscard: () => void }) {
  const { phase, last, download, approve } = band;
  if (band.isRunning || (band.isWaiting && phase === "auto")) return runAuto;
  if (phase === "approved") return <ApprovedActions download={download} copy={band.copy} />;
  if (phase === "auto") {
    return (
      <>
        {runAuto}
        <button type="button" onClick={band.onSkip} className={quiet}>
          Skip
        </button>
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        data-tour="approve"
        aria-description={approve.why}
        title={approve.why}
        disabled={approve.off}
        onClick={approve.onApprove}
        className={mainButton}
      >
        Approve
      </button>
      {band.laterDraft && last !== undefined && (
        <button type="button" onClick={onDiscard} className={quiet}>
          Discard draft
        </button>
      )}
    </>
  );
}
