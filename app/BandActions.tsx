import type { Phase } from "../engine/model/project";
import { Menu, MenuItem } from "./Menu";

/** What the band's buttons do for the open document, and why each is off while it is. */
export interface Band {
  readonly phase: Phase;
  /** The number of its last version, if it has one. */
  readonly last: number | undefined;
  /** It is a draft of a later version. */
  readonly laterDraft: boolean;
  readonly approve: { readonly off: boolean; readonly why?: string; readonly onApprove: () => void };
  /** The approved file's Download, or the preview's; `off` says why the preview's is off. */
  readonly download: { readonly saving: boolean; readonly making: boolean; readonly off: string | undefined; readonly onDownload: () => void };
  /** Why Discard draft waits, while it does: a run going on the draft. */
  readonly discardWhy: string | undefined;
  /** A later draft's Download of its last version, always usable. */
  readonly versionDownload: { readonly saving: boolean; readonly onDownload: () => void };
}

export const downloadIcon = "M10 3.5v9 M6.25 9 10 12.75 13.75 9 M4 16.5h12";

function DownloadIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={downloadIcon} />
    </svg>
  );
}

const button = "flex h-8 items-center gap-1.5 rounded-md border px-3 disabled:opacity-40 aria-disabled:cursor-progress";

/**
 * The band's end (docs/designs/phased-workbench.md, section 2, and the owner's decisions of 25
 * December 2026): in Approved, Download, always on; otherwise Approve, off with its reason while
 * values wait or a check runs; and in a later draft, its last version's Download beside it, always
 * on, and a ⋯ menu with the draft's preview download and Discard draft.
 */
export function BandActions({ band, onDiscard }: { readonly band: Band; readonly onDiscard: () => void }) {
  const { phase, last, download, approve } = band;
  if (phase === "approved")
    return (
      <button
        type="button"
        data-tour="download"
        aria-disabled={download.saving || download.making || undefined}
        onClick={download.onDownload}
        className={`${button} border-ink bg-ink text-paper hover:bg-ink/85`}
      >
        <DownloadIcon />
        Download
      </button>
    );
  return (
    <>
      {band.laterDraft && last !== undefined && (
        <>
          <Menu label="More for this draft" disabled={false}>
            <MenuItem label="Download preview" icon={downloadIcon} why={download.off} onSelect={download.onDownload} />
            <MenuItem label="Discard draft" icon="M5 6h10 M8 6V4h4v2 M6.5 6l.75 10h5.5l.75-10" why={band.discardWhy} onSelect={onDiscard} />
          </Menu>
          <button
            type="button"
            aria-disabled={band.versionDownload.saving || undefined}
            onClick={band.versionDownload.onDownload}
            className={`${button} border-rule hover:bg-paper-sunk`}
          >
            <DownloadIcon />
            Download version {last}
          </button>
        </>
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
