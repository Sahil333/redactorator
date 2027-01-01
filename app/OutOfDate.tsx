/** An approved document's last version that is outdated, and what starts the next one. */
export interface OutOfDate {
  readonly version: number;
  readonly onNewVersion: () => void;
}

/** Over an approved document's values, for as long as it holds: "Version 1 is outdated", with New version (docs/designs/merge-across-files.md, section 2). */
export const OutOfDateNotice = ({ version, onNewVersion }: OutOfDate) => (
  <div className="flex items-center gap-2 border-b border-rule bg-warn-wash px-4 py-2 text-xs text-warn">
    <p className="min-w-0 flex-1">Version {version} is outdated</p>
    <button type="button" onClick={onNewVersion} className="min-h-6 shrink-0 rounded border border-rule bg-paper-raised px-2 text-ink hover:bg-paper-sunk">
      New version
    </button>
  </div>
);
