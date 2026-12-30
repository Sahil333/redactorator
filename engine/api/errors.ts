import type { Box } from "../model/geometry";
import type { DetectionErrorCode, ReaderErrorCode, RestoreErrorCode, WriterErrorCode } from "../model/errors";
import type { LinkRefusal } from "../model/standIns";

/** Codes the PDF-worker client gives on its own; the worker never sends them. The first five are where the wire's `bad-message` arose. */
export type PdfClientErrorCode = "worker-stopped" | "worker-not-running" | "unexpected-reply" | "unreadable-reply" | "unknown-request" | "stale-handle";

/** Why a command failed, or what went wrong: the app maps each code, with its data, to a sentence (app/errors.ts). */
export type ErrorCode =
  | ReaderErrorCode
  | WriterErrorCode
  // An AI's PDF could not be restored.
  | RestoreErrorCode
  // A link or a split the table refuses.
  | LinkRefusal
  // The PDF worker could not read a request, passed on with the worker's own sentence.
  | "bad-message"
  | PdfClientErrorCode
  // The Library's.
  | "projects-read-failed"
  | "open-elsewhere"
  | "project-gone"
  | "settings-damaged"
  | "settings-newer"
  | "left-behind"
  | "not-moved"
  | "one-project"
  | "folder-not-chosen"
  | "folder-not-allowed"
  | "settings-save-failed"
  | "change-failed"
  | "import-projects"
  | "import-missing"
  | "import-damaged"
  | "import-newer"
  | "import-failed"
  // An import a free account's allowance can't cover; its data holds `needed`, the documents the account has not added before, and `left`.
  | "import-over-limit"
  // Why a chosen file was not added: it is not a PDF, PNG, JPEG, WebP or text file.
  | "unsupported-file"
  // A text: over the most characters, its data holding `characters` when they were counted, and `most`; not UTF-8, or with a NUL; with nothing to read in it; or inside a chosen folder.
  | "text-too-long"
  | "text-not-plain"
  | "text-empty"
  | "text-in-folder"
  | "unreadable-file"
  | "add-save-failed"
  | "add-while-approving"
  | "add-while-applying"
  // A free account's: the allowance is used up, or the server that counts documents did not answer.
  | "free-limit"
  | "count-unreachable"
  // The open document's original is not in the project's folder.
  | "original-missing"
  // The project's latest changes could not be saved: `close`'s result while the Session stays open.
  | "save-failed"
  // The project's table of stand-ins can't be used: a notice that names its file, raised once the
  // project opens; and the refusal of what would give, link or restore a stand-in.
  | "stand-ins-unreadable"
  // The documents' readings could not be had or searched, so nothing was approved.
  | "approval-failed"
  // The document has values hidden in other documents that it has not answered, so it is not approved.
  | "proposals-open"
  // Where the project's hidden values stand in a document could not be found: it is not checked.
  | "search-failed"
  // The document is still being checked for the project's hidden values, so it is not approved yet.
  | "search-running"
  // A notice as a project opens: a newer release keeps a record of it that this one does not read.
  | "newer-release"
  // Versions (docs/designs/phased-workbench.md, sections 2, 7 and 8): the document has a version and
  // no draft, so it is not changed or approved; it has a draft already; it has no version to start
  // from or go back to; it has no draft to discard; the approval's file is still being made; the
  // approval's record is being written, so it can't be cancelled; a version's kept file is missing
  // or not the one recorded.
  | "approved"
  | "has-draft"
  | "no-version"
  | "no-draft"
  | "not-checked-yet"
  | "committing"
  | "version-file-changed"
  // A notice as a project opens: an earlier release changed it on its own since this one took it
  // over; and one taken over now with approved documents, each to be approved once more
  // (docs/designs/phased-workbench.md, section 10).
  | "earlier-release"
  | "approve-again"
  // The other places of a new mark's value in its document could not be found, so only the mark itself stands.
  | "spread-failed"
  // A run of Auto mode ended as failed.
  | DetectionErrorCode
  // Another operation runs. The app shows these where no state disables the control, as when saving what Auto looks for.
  | "busy-adding"
  | "busy-approving"
  | "busy-applying"
  // Documents are being prepared again for this build.
  | "busy-updating"
  // A document still being read, and one joining the project's work (docs/designs/ocr-and-images.md, section 16).
  | "still-reading"
  | "busy-joining"
  // A document is not removed while work runs on it (docs/designs/ocr-and-images.md, T40).
  | "remove-while-busy"
  // Refusals the app never shows: it disables the control from the state, or never sends the command.
  | "busy-moving"
  | "busy-creating"
  | "no-store"
  | "open-here"
  | "session-open"
  | "session-closed"
  | "unknown-project"
  | "unknown-document"
  | "unknown-waiting-file"
  | "unknown-mark"
  | "unknown-row"
  | "unknown-proposal"
  | "page-text-missing"
  | "empty-target"
  | "empty-box"
  | "worker-not-ready"
  | "no-plan"
  | "empty-name"
  // Auto mode's.
  | "busy-detecting"
  // The document waits in the Auto queue.
  | "waiting-for-auto"
  | "no-findings"
  | "unknown-finding"
  | "findings-dropped"
  // A run that needs the model, refused for the model's state; and the model's removal, refused while it is in use.
  | "model-checking"
  | "model-absent"
  | "model-downloading"
  | "model-failed"
  | "model-in-use";

export interface EngineError {
  readonly code: ErrorCode;
  /** Values the sentence names, such as a project's or a folder's name, and where a refusal applies: a 0-based page and boxes on it. */
  readonly data?: Readonly<Record<string, string | number | readonly Box[]>>;
  /** A sentence the PDF worker composed, passed through unchanged. */
  readonly message?: string;
}

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: EngineError };

/** A chosen file that was not added, and why. DOC-4: nothing is left out silently. */
export interface Refusal {
  readonly file: string;
  readonly error: EngineError;
}
