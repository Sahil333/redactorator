import { useState, type RefObject } from "react";

/** What the checked file is, its download button's label, and the ending of its file name. */
export const checkedFiles = {
  cleaned: { note: "This is the cleaned file.", download: "Download cleaned PDF", ending: "redacted" },
  preview: { note: "This document isn't approved yet, so this is a preview.", download: "Download preview", ending: "preview" },
} as const;

/** REV-6's line once every check passed, for the notification area: what was checked, and what the file is. */
export function checkedText(markCount: number, approved: boolean): string {
  const marks = markCount === 0 ? "nothing is marked" : `no text is left under the ${markCount === 1 ? "mark" : `${markCount} marks`}`;
  return `Checked: ${marks}, and the file's metadata is gone. ${checkedFiles[approved ? "cleaned" : "preview"].note}`;
}

interface CheckedBannerProps {
  /** The checked file's download button's label. */
  readonly download: string;
  /** Download gets focus when the bar appears, so a keyboard user lands on it. */
  readonly downloadRef: RefObject<HTMLButtonElement | null>;
  readonly onBack: () => void;
  /** Saves the file; rejects when the save failed. */
  readonly onDownload: () => Promise<void>;
}

/** Over the preview of the cleaned output once every check passed: back to editing, and Download. The line saying so is a notification. */
export function CheckedBanner({ download, downloadRef, onBack, onDownload }: CheckedBannerProps) {
  // A second save while Chrome's dialog is opening would be refused, so one runs at a time.
  const [save, setSave] = useState<"idle" | "saving" | "failed">("idle");
  return (
    <div className="sticky top-0 z-20 m-4 mb-0 flex flex-wrap items-center justify-end gap-3 rounded-md border border-pass/40 bg-pass-wash px-4 py-2.5 text-pass">
      {save === "failed" && (
        <p role="alert" className="flex-1 text-mark">
          The file could not be saved, so it may be empty or missing where you picked. Try again.
        </p>
      )}
      <button type="button" onClick={onBack} className="rounded-md border border-pass/40 px-3 py-1.5 text-ink hover:bg-paper-raised">
        Back to editing
      </button>
      <button
        ref={downloadRef}
        type="button"
        disabled={save === "saving"}
        onClick={() => {
          setSave("saving");
          onDownload().then(
            () => setSave("idle"),
            () => setSave("failed"),
          );
        }}
        className="rounded-md bg-ink px-3.5 py-1.5 text-paper hover:bg-ink/85"
      >
        {download}
      </button>
    </div>
  );
}
