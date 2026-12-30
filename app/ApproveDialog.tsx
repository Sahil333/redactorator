import { useEffect, useId, useRef, useState } from "react";
import type { Session } from "../engine/api/facade";
import type { ApprovalPlan } from "../engine/api/state";
import { removalKinds, type RemovalKind } from "../engine/model/document";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { errorText, moreWarningsText, warningText } from "./errors";
import { plural } from "./marks";
import { Spinner } from "./Spinner";

/** One line per kind of content preparing a document removes, as the design's Appendix A.3 words it. */
const removalLines: Record<RemovalKind, string> = {
  metadata: "Document information and metadata: removed",
  "image-metadata": "Image camera data: removed",
  annotations: "Comments and annotations: visible ones made part of the page, the rest removed",
  "form-data": "Form data: made part of the page",
  signatures: "Digital signature: removed; the cleaned file is not signed",
  "pending-redactions": "Unapplied redaction marks from another app: removed (their text is not redacted unless you mark it)",
  attachments: "Attachments: removed",
  "scripts-actions": "Scripts and actions: removed",
  links: "Links: removed",
  bookmarks: "Bookmarks: removed",
  "page-labels": "Page labels and article threads: removed",
  "accessibility-tags": "Accessibility tags: removed",
  "marked-content": "Hidden alternative text: removed",
  "hidden-layers": "Hidden layer content: removed",
  "outside-page": "Content outside the page: removed",
  "unshown-image-pixels": "Hidden parts of images: blanked",
  thumbnails: "Page thumbnails: removed",
  "app-data": "Private application data: removed",
  "old-revisions": "Earlier versions of the file: removed",
  "foreign-text-layer": "Text another program read from the picture: removed",
  "text-over-foreign-layer": "Visible text printed over that text: removed",
};

/**
 * What approving changes, in one line of counts (owner, 25 December 2026): for a first version the
 * values it hides; otherwise those newly hidden and no longer hidden, a part that is zero left out.
 */
function changesText({ first, hidden, shown }: ApprovalPlan["changes"]): string {
  if (first) return hidden === 0 ? "Nothing is hidden." : `${plural(hidden, "value")} hidden`;
  const parts = [...(hidden > 0 ? [`${hidden} newly hidden`] : []), ...(shown > 0 ? [`${shown} no longer hidden`] : [])];
  return parts.length === 0 ? "Nothing has changed." : parts.join(", ");
}

/** The other documents that will ask about the approved document's values. */
const askingText = (asking: number) => `${asking === 1 ? "1 other document" : `${asking} other documents`} will need checking.`;

interface ApproveDialogProps {
  readonly session: Session;
  /** The approval whose dialog is open, from the state. */
  readonly approval: ApprovalPlan;
  readonly documents: readonly ProjectDocument[];
  /** Once the approval has landed, with its document. */
  readonly onApproved: (document: DocumentId) => void;
}

/**
 * The approval's dialog, while one is open (docs/designs/phased-workbench.md, section 7): what it
 * changes, the other documents that will ask, what preparing the document removed, and the file
 * being made and checked behind it. Its Approve works once the file is ready; Cancel until the
 * project record is being written. Approving can't be undone.
 */
export function ApproveDialog({ approval, ...props }: Omit<ApproveDialogProps, "approval"> & { readonly approval: ApprovalPlan | undefined }) {
  return approval && <HeadsUp key={approval.planId} approval={approval} {...props} />;
}

/** The kinds of content preparing the document removed, in the design's order, one line each. */
function Removed({ removed }: { readonly removed: readonly RemovalKind[] }) {
  const headingId = useId();
  const listed = new Set(removed);
  return (
    removed.length > 0 && (
      <section aria-labelledby={headingId} className="flex flex-col gap-1">
        <h3 id={headingId} className="font-semibold">
          Removed from this file
        </h3>
        <ul className="flex flex-col gap-0.5 text-sm text-ink-muted">
          {removalKinds
            .filter((kind) => listed.has(kind))
            .map((kind) => (
              <li key={kind}>{removalLines[kind]}</li>
            ))}
        </ul>
      </section>
    )
  );
}

/** The file behind the dialog: being made, with no amount, as the PDF worker reports none; ready, or what its check found; or why it couldn't be written. */
function FileLine({ file, saveFailed, isText }: { readonly file: ApprovalPlan["file"]; readonly saveFailed: boolean; readonly isText: boolean }) {
  const box = "rounded-md border px-3 py-2 text-sm";
  if (saveFailed) return <p role="alert" className={`${box} border-mark/40 bg-mark-wash text-mark`}>{errorText({ code: "save-failed" })}</p>;
  if (file.state === "writing")
    return (
      <p role="status" className={`${box} flex items-center gap-2 border-rule`}>
        <Spinner />
        Making the file…
      </p>
    );
  if (file.state === "failed") return <p role="alert" className={`${box} border-mark/40 bg-mark-wash text-mark`}>{errorText(file.error) ?? "The file couldn't be written."}</p>;
  const { findings, more } = file.warnings;
  if (findings.length === 0 && more === 0) return <p role="status" className={`${box} border-pass/40 bg-pass-wash text-pass`}>The file is ready.</p>;
  return (
    <div role="status" className={`${box} flex flex-col gap-1 border-warn/40 bg-warn-wash text-ink`}>
      {findings.map((finding) => (
        <p key={warningText(finding, "redact", isText)}>{warningText(finding, "redact", isText)}</p>
      ))}
      {more > 0 && <p>{moreWarningsText(more)}</p>}
    </div>
  );
}

function HeadsUp({ session, approval, documents, onApproved }: ApproveDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const approveRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [saveFailed, setSaveFailed] = useState(false);
  const { file: name = "", format } = documents.find((document) => document.id === approval.document) ?? {};
  const { file, committing } = approval;
  const ready = file.state === "ready" && !committing;
  const onApprove = () => {
    setSaveFailed(false);
    void session.approval.confirm(approval.planId).then((confirmed) => {
      if (confirmed.ok) onApproved(approval.document);
      else if (confirmed.error.code === "save-failed") setSaveFailed(true);
    });
  };
  const onCancel = () => session.approval.cancel(approval.planId);
  useEffect(() => {
    dialogRef.current?.showModal();
    // Opening a modal dialog focuses its first control, Cancel; approving is what the user came to do, and Enter does it once the file is ready.
    approveRef.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!committing) onCancel();
      }}
      className="m-auto w-[30rem] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
    >
      <div className="flex flex-col gap-3">
        <h2 id={titleId} className="font-display font-semibold text-lg wrap-anywhere">
          Approve “{name}” as version {approval.version}?
        </h2>
        <p>{changesText(approval.changes)}</p>
        {approval.asks.length > 0 && <p>{askingText(approval.asks.length)}</p>}
        <Removed removed={approval.removed} />
        <FileLine file={file} saveFailed={saveFailed} isText={format === "text"} />
        <div className="flex justify-end gap-2">
          <button type="button" disabled={committing} onClick={onCancel} className="rounded-md border border-rule px-3 py-1.5 enabled:hover:bg-paper-sunk disabled:opacity-40">
            Cancel
          </button>
          {file.state !== "failed" && (
            <button
              ref={approveRef}
              type="button"
              aria-disabled={!ready}
              aria-description={ready ? undefined : "Works once the file is ready."}
              onClick={() => {
                if (ready) onApprove();
              }}
              className="rounded-md bg-done px-3.5 py-1.5 text-white hover:bg-done/85 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
            >
              Approve
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
