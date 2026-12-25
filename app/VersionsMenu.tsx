import { useId } from "react";
import type { ProjectDocument, Version } from "../engine/model/project";
import { downloadIcon } from "./BandActions";
import { MenuItem, MenuPopover } from "./Menu";

/** "20 Dec 2026, 09:12". */
const when = (approved: string) => new Date(approved).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** "412 KB", "1.2 MB". */
function sizeOf(bytes: number): string {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${(bytes / (1000 * 1000)).toFixed(1)} MB`;
}

/** The redacted file's size, the one every version has. */
const redactedSize = (version: Version) => version.files.find(({ kind }) => kind === "redacted")?.size ?? 0;

/** What a version's line says beside its date: replaced by the latest, when it is not the latest (owner, 25 December 2026). */
const versionLabel = (document: Pick<ProjectDocument, "versions">, version: Version): string | undefined => {
  const latest = document.versions.at(-1);
  return latest !== undefined && latest.number !== version.number ? `Replaced by version ${latest.number}` : undefined;
};

/**
 * The top bar's menu of a document's versions, newest first: each downloads, with its date and
 * size, an older one labelled "Replaced by version 2". It shows also for a document that can't be
 * opened, whose kept files can still be had (docs/designs/phased-workbench.md, section 8).
 */
export function VersionsMenu({ document, onDownload }: { readonly document: Pick<ProjectDocument, "versions" | "file">; readonly onDownload: (version: number) => void }) {
  const menuId = useId();
  if (document.versions.length === 0) return null;
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        className="flex h-8 items-center gap-1.5 rounded-md border border-rule px-2.5 text-ink hover:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <path d="M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M10 6.5V10l2.5 1.5" />
        </svg>
        Versions
      </button>
      <MenuPopover id={menuId} label={`Versions of ${document.file}`}>
        {[...document.versions].reverse().map((version) => {
          const label = versionLabel(document, version);
          return (
            <MenuItem
              key={version.number}
              label={`Download version ${version.number}`}
              icon={downloadIcon}
              detail={[`${when(version.approved)} · ${sizeOf(redactedSize(version))}`, ...(label === undefined ? [] : [label])]}
              onSelect={() => onDownload(version.number)}
            />
          );
        })}
      </MenuPopover>
    </>
  );
}
