import type { Phase } from "../engine/model/project";
import { useId } from "react";
import { MenuItem, MenuPopover } from "./Menu";
import type { DownloadChoice } from "./useCleanedView";

/** What the band's buttons do for the open document, and why each is off while it is. */
export interface Band {
  readonly phase: Phase;
  /** The number of its last version, if it has one. */
  readonly last: number | undefined;
  /** It is a draft of a later version. */
  readonly laterDraft: boolean;
  readonly approve: { readonly off: boolean; readonly why?: string; readonly onApprove: () => void };
  /** The approved file's Download, or the preview's; `off` says why the preview's is off. */
  readonly download: { readonly saving: boolean; readonly making: boolean; readonly off: string | undefined; readonly onDownload: (choice: DownloadChoice) => void };
  /** Why Discard draft waits, while it does: a run going on the draft. */
  readonly discardWhy: string | undefined;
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

/** The approved document's Download: a menu of its last version's files. */
function ApprovedDownload({ download }: Pick<Band, "download">) {
  const menuId = useId();
  return (
    <>
      <button
        type="button"
        data-tour="download"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-disabled={download.saving || download.making || undefined}
        className={`${button} border-ink bg-ink text-paper hover:bg-ink/85`}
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

/**
 * The band's end (docs/designs/phased-workbench.md, section 2, and the owner's decisions of 25
 * December 2026): in Approved, Download, always on; otherwise Approve, off with its reason while
 * values wait or a check runs; and in a later draft, Discard draft beside it, off with its reason
 * while Auto runs. A later draft's earlier versions download from the Versions menu.
 */
export function BandActions({ band, onDiscard }: { readonly band: Band; readonly onDiscard: () => void }) {
  const { phase, last, download, approve } = band;
  if (phase === "approved") return <ApprovedDownload download={download} />;
  return (
    <>
      {band.laterDraft && last !== undefined && (
        <button
          type="button"
          aria-description={band.discardWhy}
          title={band.discardWhy}
          disabled={band.discardWhy !== undefined}
          onClick={onDiscard}
          className={`${button} border-rule enabled:hover:bg-paper-sunk`}
        >
          Discard draft
        </button>
      )}
      <button
        type="button"
        data-tour="approve"
        aria-description={approve.why}
        title={approve.why}
        disabled={approve.off}
        onClick={approve.onApprove}
        className={`${button} border-ink bg-ink text-paper enabled:hover:bg-ink/85`}
      >
        Approve
      </button>
    </>
  );
}
