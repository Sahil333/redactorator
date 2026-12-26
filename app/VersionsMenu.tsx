import { useId, type ReactNode } from "react";
import type { ProjectDocument, Version } from "../engine/model/project";
import { DownloadChoices } from "./BandActions";
import { MenuPopover } from "./Menu";
import type { DownloadChoice } from "./useCleanedView";

/** "20 Dec 2026, 09:12". */
const when = (approved: string) => new Date(approved).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** "412 KB", "1.2 MB". */
function sizeOf(bytes: number): string {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${(bytes / (1000 * 1000)).toFixed(1)} MB`;
}

/** The redacted file's size, the one every version has. */
const redactedSize = (version: Version) => version.files.find(({ kind }) => kind === "redacted")?.size ?? 0;

/** A menu's few words above its items, saying what they are for; a screen reader has the menu's name. */
function MenuHeading({ children }: { readonly children: ReactNode }) {
  return (
    <p aria-hidden="true" className="px-3 pt-1.5 pb-1 text-xs font-semibold text-ink-muted">
      {children}
    </p>
  );
}

/** A version's row: its number, date and size, opening beside it the menu of its files (owner, 25 December 2026). */
function VersionRow({ version, onDownload }: { readonly version: Version; readonly onDownload: (choice: DownloadChoice) => void }) {
  const filesId = useId();
  const name = `Version ${version.number}`;
  return (
    <div>
      <button
        type="button"
        role="menuitem"
        popoverTarget={filesId}
        aria-haspopup="menu"
        onClick={(event) => event.stopPropagation()}
        onPointerEnter={(event) => event.currentTarget.focus()}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight") return;
          event.preventDefault();
          // Opened through the row, as a click does, so the menu is placed beside it.
          if (!window.document.getElementById(filesId)?.matches(":popover-open")) event.currentTarget.click();
        }}
        className="flex w-full items-center gap-3 rounded px-3 py-1.5 text-left hover:bg-paper-sunk focus:bg-paper-sunk"
      >
        <span className="flex flex-1 flex-col">
          <span>{name}</span>
          <span className="text-xs text-ink-muted">
            {when(version.approved)} · {sizeOf(redactedSize(version))}
          </span>
        </span>
        <span aria-hidden="true" className="text-ink-muted">
          ›
        </span>
      </button>
      <MenuPopover id={filesId} label={`Files of version ${version.number}`} placement="side">
        <MenuHeading>Download version {version.number}</MenuHeading>
        <DownloadChoices of={name} onPick={onDownload} />
      </MenuPopover>
    </div>
  );
}

/**
 * The top bar's menu of a document's versions, newest first: a row each, with its number, date and
 * size, whose files, redacted, pseudonymised or both, open in a menu beside it. It shows also for a
 * document that can't be opened, whose kept files can still be had (docs/designs/phased-workbench.md, section 8).
 * `isTight`: a draft's bar, full of controls, shows its icon alone on a narrow window.
 */
export function VersionsMenu({ document, isTight, onDownload }: { readonly document: Pick<ProjectDocument, "versions" | "file">; readonly isTight: boolean; readonly onDownload: (version: number, choice: DownloadChoice) => void }) {
  const menuId = useId();
  if (document.versions.length === 0) return null;
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        title={isTight ? "Versions" : undefined}
        className="flex h-8 items-center gap-1.5 rounded-md border border-rule px-2.5 text-ink hover:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M10 6.5V10l2.5 1.5" />
        </svg>
        <span className={isTight ? "max-[1400px]:sr-only" : undefined}>Versions</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d="M6 8l4 4 4-4" />
        </svg>
      </button>
      <MenuPopover id={menuId} label={`Versions of ${document.file}`}>
        <MenuHeading>Download a version</MenuHeading>
        {[...document.versions].reverse().map((version) => (
          <VersionRow key={version.number} version={version} onDownload={(choice) => onDownload(version.number, choice)} />
        ))}
      </MenuPopover>
    </>
  );
}
