import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { DocumentProposals } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { errorText } from "./errors";
import { plural } from "./marks";

/** The words of the click before an approved file's download, in one place so they are easy to change. */
const words = {
  readable: (count: number) => `${plural(count, "value")} hidden in other documents ${count === 1 ? "is" : "are"} readable here.`,
  anyway: "Download anyway",
  check: "Check",
  retry: "Try again",
};

/** Why a file not yet approved can't be downloaded: its document is still checked, could not be, or shows a value hidden elsewhere that waits for an answer. */
function offReason(proposals: DocumentProposals | undefined): string | undefined {
  if (proposals === undefined || proposals.search === "searching") return errorText({ code: "search-running" });
  if (proposals.search === "failed") return errorText({ code: "search-failed" });
  return proposals.values.length > 0 ? errorText({ code: "proposals-open" }) : undefined;
}

/** What stands before an approved file's download: values hidden elsewhere that are readable in it, or a check that failed. */
type Asking = { readonly kind: "readable"; readonly count: number } | { readonly kind: "failed" };

function askingOf(proposals: DocumentProposals | undefined): Asking | undefined {
  if (proposals?.search === "failed") return { kind: "failed" };
  const count = proposals?.values.length ?? 0;
  return count > 0 ? { kind: "readable", count } : undefined;
}

/** The small dialog of one line: Download anyway, or Check, which goes to the gate, or after a failed check Try again. Escape closes it. */
function AskFirst({ asking, onAnyway, onOther, onClose }: { readonly asking: Asking; readonly onAnyway: () => void; readonly onOther: () => void; readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const otherRef = useRef<HTMLButtonElement>(null);
  const lineId = useId();
  useEffect(() => {
    dialogRef.current?.showModal();
    otherRef.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={lineId}
      onCancel={onClose}
      className="m-auto w-[25rem] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
    >
      <p id={lineId} className="wrap-anywhere">
        {asking.kind === "failed" ? errorText({ code: "search-failed" }) : words.readable(asking.count)}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onAnyway} className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk">
          {words.anyway}
        </button>
        <button ref={otherRef} type="button" onClick={onOther} className="rounded-md bg-ink px-3.5 py-1.5 text-paper hover:bg-ink/85">
          {asking.kind === "failed" ? words.retry : words.check}
        </button>
      </div>
    </dialog>
  );
}

interface DownloadRules<T> {
  /** The document in front, and whether it is approved. */
  readonly document: DocumentId | undefined;
  readonly approved: boolean;
  readonly proposals: DocumentProposals | undefined;
  /** Downloads the file `choice` names. */
  readonly download: (choice: T) => void;
  /** Brings the gate forward. */
  readonly onCheck: () => void;
  /** Checks the document again, after a check that failed. */
  readonly onRetry: () => void;
}

/**
 * Download and the values hidden in other documents (docs/designs/phased-workbench.md, section 8):
 * a file not yet approved can't be downloaded, the preview too, while its document is still
 * checked, could not be, or shows such a value unanswered; `off` says why. An approved file always
 * downloads, after one line when such values are readable in it or the check failed: Download
 * anyway, or Check, or Try again. While the approved document is still checked, the press waits
 * for the check, then downloads or asks, unless another document comes in front or the document
 * stops being approved first.
 */
export function useDownloadRules<T>({ document, approved, proposals, download, onCheck, onRetry }: DownloadRules<T>) {
  const [asked, setAsked] = useState<{ readonly asking: Asking; readonly choice: T } | undefined>(undefined);
  const [waitingFor, setWaitingFor] = useState<{ readonly document: DocumentId; readonly choice: T } | undefined>(undefined);
  if (waitingFor !== undefined && waitingFor.document !== document) setWaitingFor(undefined);
  const waiting = waitingFor !== undefined && waitingFor.document === document;
  const searching = proposals === undefined || proposals.search === "searching";
  const goOn = useEffectEvent((choice: T) => {
    if (!approved) return;
    const asking = askingOf(proposals);
    if (asking === undefined) download(choice);
    else setAsked({ asking, choice });
  });
  useEffect(() => {
    if (!waiting || searching || waitingFor === undefined) return;
    setWaitingFor(undefined);
    goOn(waitingFor.choice);
  }, [waiting, searching, waitingFor]);
  const dialog = asked !== undefined && (
    <AskFirst
      asking={asked.asking}
      onAnyway={() => {
        setAsked(undefined);
        download(asked.choice);
      }}
      onOther={() => {
        setAsked(undefined);
        if (asked.asking.kind === "failed") onRetry();
        else onCheck();
      }}
      onClose={() => setAsked(undefined)}
    />
  );
  return {
    /** Why Download is off, for a file not yet approved. */
    off: approved ? undefined : offReason(proposals),
    /** Whether a download of the approved file waits for its document's check. */
    waiting,
    onDownload: (choice: T) => {
      if (!approved) download(choice);
      else if (searching && document !== undefined) setWaitingFor({ document, choice });
      else goOn(choice);
    },
    dialog,
  };
}
