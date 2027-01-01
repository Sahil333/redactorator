import type { CheckReport, FileWarnings } from "../model/check";
import type { Changes } from "../model/versions";
import type { Reach } from "../model/spread";
import type { MergeKind } from "../model/merges";
import type { RowReach } from "../model/places";
import type { Proposal, ProposalAnswer } from "../model/proposals";
import type { DocumentId, Project, Settings } from "../model/project";
import type { Mode, PageModel, PageText, RemovalKind, WrittenStandIn } from "../model/document";
import type { NothingFound, PartsRead, RunRecord, Stage } from "../model/detection";
import type { DownloadErrorCode, OcrStopCode, ReaderErrorCode } from "../model/errors";
import type { DroppedReason, Finding, FindingPlace } from "../model/findings";
import type { Mark } from "../model/marks";
import type { PageIndex } from "../model/geometry";
import type { MarkType } from "../model/markTypes";
import type { Spelling, StandIn } from "../model/standIns";
import type { EngineError, ErrorCode } from "./errors";

/** The engine's state: one immutable value, the same object until something changes. */
export interface EngineState {
  /** Rises on every change. */
  readonly revision: number;
  readonly worker: { readonly status: "unstarted" | "starting" | "ready" | "applying" | "stopped"; readonly error?: EngineError };
  /** What went wrong and still matters, oldest first. */
  readonly problems: readonly Problem[];
  readonly library: LibraryState;
  /** The model of Auto mode's model stage, as this browser keeps it. */
  readonly model: ModelState;
  /** Set while a project is open. */
  readonly session?: SessionState;
}

/**
 * The model, as this browser keeps it (docs/designs/model-stage.md, Technical Plan, section 11, and
 * appendix D): being looked for; not stored, and whether the user has agreed to its download;
 * downloading, whose bytes are `Engine.model.progress`, never this state, so the app does not
 * re-render as they arrive (D-11); stored and checked; or its download failed, with the HTTP status
 * of a fetch that had one and, when the download itself failed, the bytes it kept, which the next
 * download does not fetch again.
 */
export type ModelState =
  | { readonly is: "checking" }
  | { readonly is: "absent"; readonly agreed: boolean }
  | { readonly is: "downloading" }
  | { readonly is: "ready" }
  | { readonly is: "failed"; readonly code: DownloadErrorCode; readonly status?: number; readonly kept?: { readonly done: number; readonly of: number } };

export interface Problem {
  readonly error: EngineError;
  /** The revision it was raised at; problems raised together share it. */
  readonly raisedAt: number;
}

export interface LibraryState {
  readonly place: { readonly kind: "none" } | { readonly kind: "browser" } | { readonly kind: "folder"; readonly name: string };
  /**
   * `none`: no store yet (the remembered folder waits for permission, or is missing). `moving`:
   * projects move into a newly chosen folder. `opening`: the remembered folder opens again.
   */
  readonly phase: "none" | "loading" | "ready" | "moving" | "opening";
  /** Undefined until the first list lands. */
  readonly projects?: readonly ProjectSummary[];
  readonly settings: Settings;
  /** While files chosen on Home are made into a project: its name, and the chosen PDF being prepared, `at` of `of`. */
  readonly creating?: Creating;
  /** What the Library's gate allows now, for the controls that send each command. */
  readonly can: { readonly create: boolean; readonly open: boolean; readonly manage: boolean; readonly import: boolean; readonly switchTo: boolean };
}

export interface Creating {
  readonly name: string;
  readonly at: number;
  readonly of: number;
}

export type ProjectSummary =
  | {
      readonly folder: string;
      readonly id: string;
      readonly name: string;
      readonly archived: boolean;
      readonly marks: number;
      readonly approved: number;
      readonly documents: number;
      /** How many files wait for a password; they are not among `documents`. */
      readonly needPassword: number;
    }
  | { readonly folder: string; readonly unreadable: "damaged" | "newer" };

/**
 * Where a file stands that is listed in the project and is not a document
 * (docs/designs/password-protected-pdfs.md): it needs a password to open; a password opened it and
 * it can't be cleaned, for the reason `code`; or the project's copy of it is damaged or missing.
 */
export type WaitingState = { readonly state: "needs-password" } | { readonly state: "cannot-clean"; readonly code: ReaderErrorCode } | { readonly state: "unusable" };

/** A file listed in the project that is not a document. */
export type WaitingFile = WaitingState & {
  readonly id: DocumentId;
  /** Its name; for one whose entry can't be read, its folder's name. */
  readonly file: string;
  /** The path of the folder it was chosen from; absent when there was none. */
  readonly from?: string;
};

export interface SessionState {
  /** The project record, with every change so far; it is saved as each change is made. */
  readonly project: Project;
  readonly folder: string;
  /** The project's files that are not documents, in the order they were added. */
  readonly waiting: readonly WaitingFile[];
  /** `failed` until the next write lands: the next change, or a flush, tries again. */
  readonly save: "saved" | "saving" | "failed";
  /**
   * Adding, approving, applying, updating documents for a new build and joining a document whose
   * reading ended run one at a time.
   */
  readonly operation: "idle" | "adding" | "planning" | "confirming" | "applying" | "updating" | "joining";
  /** While chosen files are being added: the PDFs among them, by name, as chosen. */
  readonly adding: readonly string[];
  /** The approval waiting for the user to read its heads-up, while confirming. */
  readonly approval?: ApprovalPlan;
  /** The document open in the PDF worker. */
  readonly open?: DocumentHandle;
  /** The mode files are made in. A project opens in Redact; the mode is never stored. */
  readonly mode: Mode;
  /** The open document's cleaned file, only while it still matches its marks, its findings' ticks, the appearance and the mode; its bytes stay inside. */
  readonly output?: DocumentHandle;
  /** The marks `output` was written from, those of the ticked findings among them; present exactly when `output` is. */
  readonly writtenMarks?: readonly Mark[];
  /** The stand-ins `output` holds, with their pages and the boxes they are drawn in; present exactly when `output` is. */
  readonly writtenStandIns?: readonly WrittenStandIn[];
  /** The open document's version whose kept file the PDF worker holds to draw, as `versions.show` gave it; gone once anything else is written there. */
  readonly shownVersion?: DocumentHandle;
  /**
   * For each document, what the check found in the last file written for it, and the mode it was
   * written in; a document whose last file it found nothing in is not listed. It stays when the
   * marks change, until a file is written again (docs/designs/warn-never-refuse.md).
   */
  readonly warnings: ReadonlyMap<DocumentId, FileWarnings>;
  /**
   * The Stand-ins tab's rows, in Pseudonymise; none in Redact. "unreadable" in both modes while the
   * project's table of stand-ins can't be read.
   */
  readonly standIns: readonly StandInRow[] | "unreadable";
  /**
   * The approved documents whose last version is outdated: its pseudonymised file has a stand-in that a new version would
   * not, as a merge, a split or a link made since changes it (docs/designs/merge-across-files.md, section 2).
   */
  readonly outOfDate: ReadonlySet<DocumentId>;
  /** What the Session's gate allows now: for the open document, and for undo and redo, the documents each can act on. */
  readonly can: {
    readonly mark: boolean;
    /** Whether the open document's proposals can be answered: an approved document's too, whose Hide starts a draft. */
    readonly answer: boolean;
    readonly undo: ReadonlySet<DocumentId>;
    readonly redo: ReadonlySet<DocumentId>;
    readonly apply: boolean;
    readonly approve: boolean;
    readonly add: boolean;
    readonly switchDocument: boolean;
    /** Whether `restore.text` is taken: not while the table of stand-ins can't be read. */
    readonly restore: boolean;
  };
  /**
   * Per joined document, the values hidden in other documents that stand readable in it, not yet
   * answered, and how its search for them went (docs/designs/phased-workbench.md, section 9).
   */
  readonly proposals: ReadonlyMap<DocumentId, DocumentProposals>;
  /** What approving each joined document would hide, and how many lost places it still has. */
  readonly toApprove: ReadonlyMap<DocumentId, ToApprove>;
  /** Why the open document can't be approved now, when it can't. */
  readonly approveRefused?: ErrorCode;
  /** Per document, once it is read: what preparing it removed, its lost marks' ids, and why it could not be prepared again, if it could not. */
  readonly documentStatus: ReadonlyMap<DocumentId, DocumentStatus>;
  /** Auto mode, per joined document of the project. */
  readonly detection: ReadonlyMap<DocumentId, DocumentDetection>;
  /** The documents whose turn in the Auto queue came and whose run could not start, and why, until Auto is asked for on them again (docs/designs/auto-queue.md). */
  readonly notRun: readonly { readonly document: DocumentId; readonly code: ErrorCode }[];
  /** The documents still being read, in the order they are read, and why the queue stopped, while it is stopped (docs/designs/ocr-and-images.md, T12). */
  readonly ocr: OcrState;
  /** Joined documents with pages OCR gave no words, as each joined: the pages, and whether that is every page with pictures. */
  readonly unread: readonly { readonly document: DocumentId; readonly pages: readonly PageIndex[]; readonly all: boolean }[];
}

/**
 * The reading queue: each document still being read, waiting, being read on page `page` of `of`
 * (its pages with pictures), paused while a run of Auto has its model stage (T17), or stopped with
 * the queue; `stopped` says why.
 */
export interface OcrState {
  readonly documents: readonly { readonly id: DocumentId; readonly state: "waiting" | "reading" | "paused" | "stopped"; readonly page: number; readonly of: number }[];
  readonly stopped?: OcrStopCode | "interrupted";
  /** For `interrupted`: the page interrupted twice, of which document. */
  readonly interrupted?: { readonly document: DocumentId; readonly page: PageIndex };
}

/**
 * A stand-in in use: some document's marks make a value written with it. Its spellings, its own
 * first, those that a document's one value merge writes with it (`isMerged`) among them, its record's type, and its places and documents: the places marked, and the documents
 * they are in. A value of marks that partly overlap counts as found the last time a file was made, and
 * not at all before that since the project opened.
 */
export interface StandInRow {
  readonly standIn: StandIn;
  readonly spellings: readonly (Spelling & { readonly isMerged?: true })[];
  readonly type: MarkType;
  readonly reach: Reach;
}

/**
 * A stage's open findings review: `run`, its run's id; `ended`: how its stage ended, absent while
 * the model stage still reads and its review grows with each page; `notSearched`: the pages a
 * stage that ended early did not reach.
 */
export interface StageReview {
  readonly run: string;
  readonly findings: readonly Finding[];
  readonly ended?: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
  /** Of a text the model has not read to its end: how much it has read. */
  readonly parts?: PartsRead;
}

/**
 * About a stage's last run, when it opened no findings review: it found nothing of its own, it
 * searched no page because of `code`, or its review was dropped, or left closed as its files
 * could not be read ("unreadable").
 */
export type RunNotice =
  | NothingFound
  | { readonly kind: "run-failed"; readonly code: ErrorCode }
  | { readonly kind: "dropped"; readonly reason: DroppedReason | "unreadable" };

/**
 * A step of an open findings review (docs/designs/review-undo.md): the user ticked or unticked
 * the finding `key`, whose value reads `text`, or `places` of its places alone, changed its type
 * or how far its row reaches, or removed its row; or ticked or unticked every finding of every stage's review.
 */
export type ReviewStep =
  | { readonly kind: "review"; readonly change: "ticked" | "unticked" | "type" | "removed"; readonly key: string; readonly text: string }
  | { readonly kind: "review"; readonly change: "reach"; readonly reach: RowReach; readonly key: string; readonly text: string }
  | { readonly kind: "review"; readonly change: "placesTicked" | "placesUnticked"; readonly key: string; readonly text: string; readonly places: number }
  | { readonly kind: "review"; readonly change: "allTicked" | "allUnticked" };

/** A place of a row: a mark or a place left visible, by its id; or one Auto found, by its value's key and where it stands. */
export type RowPlaceRef = { readonly mark: number } | { readonly key: string; readonly place: FindingPlace };

/**
 * A step on a document's marks: the user made `marks` marks, not counting the places a spread
 * added; removed a value's places or brought them back, changed their type, moved an edge, merged values, took a merge apart or
 * picked the main spelling of one; ticked or unticked places of it; or set
 * how far its row reaches, every place ticking them all; or ticked or unticked every row of the list,
 * open findings among them. `text` is the value, absent
 * for a box; `mark` the id of the first of the marks made, of the first place ticked or unticked,
 * or of the value's places in page order. `key` names the value's row, as `text` alone does not: part of a word
 * selected by hand is another value than the same letters as a word.
 */
export type EditStep = { readonly kind: "edit"; readonly text?: string; readonly key?: string; readonly mark: number } & (
  | { readonly change: "marked"; readonly marks: number }
  | { readonly change: "type" | "edges" | "main" | "broughtBack" }
  /** `places`: how many places the removal took; `at`: the one whose cross was pressed, where it can be removed alone instead; `isAlone`: it took that place alone. */
  | { readonly change: "removed"; readonly places: number; readonly at?: RowPlaceRef; readonly isAlone?: true }
  /** `how`: which merge was made or taken apart. */
  | { readonly change: "merged" | "split"; readonly how: MergeKind }
  | { readonly change: "ticked" | "unticked" }
  | { readonly change: "reach"; readonly reach: RowReach }
  | { readonly change: "allTicked" | "allUnticked" }
);

/** A step that shaped rows (docs/designs/phased-workbench.md, sections 3 and 5): `text` and `key` name the row before it, or for a merge its first value's. */
export type ShapeStep = EditStep & { readonly change: "edges" | "merged" | "split" | "main" | "removed" | "broughtBack" };

/**
 * An answer to proposals: Hide, or Keep visible in a document in review, of `values` values; `text`
 * is the value's when there is one, absent for a part of an image; `mark`, the first mark Hide made.
 */
export interface ProposalStep {
  readonly kind: "proposal";
  readonly answer: ProposalAnswer;
  readonly values: number;
  readonly text?: string;
  readonly mark?: number;
}

/** What one undo or redo on a document acts on: a step on its marks, an answer to its proposals, or a step of its open findings review. */
export type UndoStep = EditStep | ProposalStep | ReviewStep;

/**
 * What approving a document would come to, its ticked findings counted as the marks they settle to:
 * how many values it would hide, and how many places are lost, but for a lost mark whose text a
 * ticked finding marks again. While a run goes on it, of its marks alone.
 */
export interface ToApprove {
  readonly values: number;
  readonly lost: number;
}

/**
 * A document's proposals, and its search for where the project's hidden values stand in it:
 * under way, done, or failed, when it counts as not checked. While it searches, or once it
 * failed, `values` are those of its last search, if any.
 */
export interface DocumentProposals {
  readonly search: "searching" | "done" | "failed";
  readonly values: readonly Proposal[];
  /** For a draft of a later version: those readable in the last version's file, which its Download asks about (CUJ 6). */
  readonly inVersion?: readonly Proposal[];
}

/** A document's run of Auto mode, its findings review and notice per stage, and what the app may do with them now. */
export interface DocumentDetection {
  /**
   * While running: the stage running, and the page it is on, of `pages`, counted from 1; 0 while
   * the model stage starts, before its first page. `stages`: the run's stages, in order.
   */
  readonly run:
    | { readonly state: "idle" }
    | { readonly state: "running"; readonly stage: Stage; readonly page: number; readonly pages: number; readonly stages: readonly Stage[]; readonly parts?: PartsRead };
  /** While it waits in the Auto queue: its place there, counted from 1. */
  readonly waiting?: number;
  /** Each stage's open findings review. */
  readonly reviews: Readonly<Partial<Record<Stage, StageReview>>>;
  /** Each stage's notice about its last run. */
  readonly notices: Readonly<Partial<Record<Stage, RunNotice>>>;
  /**
   * What undo on this document takes back, the newest step: one on its marks, or one of its open
   * findings review. Absent when there is nothing to undo, or, while a run goes, nothing made since
   * it started.
   */
  readonly nextUndo?: UndoStep;
  /** What redo on this document puts back, as `nextUndo` says it, and absent when that would be. */
  readonly nextRedo?: UndoStep;
  /** Whether undo has steps from before the run that it does not reach until the run is over. */
  readonly earlierSteps: boolean;
  readonly can: {
    /** True, or why a run is refused. */
    readonly run: true | ErrorCode;
    /** Whether `detection.stop` has a run to end, or a waiting one to take out of the queue. */
    readonly stop: boolean;
    readonly dismiss: Readonly<Record<Stage, boolean>>;
  };
}

export interface DocumentStatus {
  readonly removed: readonly RemovalKind[];
  /** The ids of its text marks, and of its visible places, whose letters could not be found again; a lost mark is marked again, unticked or removed before approving. */
  readonly lost: readonly number[];
  /** The same of the marks its draft began with, which are listed as lost once the draft is discarded. */
  readonly startLost?: readonly number[];
  readonly failed?: ReaderErrorCode;
}

/** The document open in the PDF worker, or a text, which none holds; and its pages' sizes. */
export interface DocumentHandle {
  readonly document: DocumentId;
  readonly pages: readonly [PageModel, ...PageModel[]];
  /** A text document's one page as laid out, or its cleaned text's, which the app draws; absent for any other, whose pages are drawn as pictures. */
  readonly sheet?: PageText;
}

/**
 * An approval whose dialog is open, waiting for `approval.confirm` or `approval.cancel`
 * (docs/designs/phased-workbench.md, section 7). It changes no other document.
 */
export interface ApprovalPlan {
  readonly planId: number;
  readonly document: DocumentId;
  /** The number the version will have. */
  readonly version: number;
  /** What it changes, by value, since the draft began; for a first version, what it hides. */
  readonly changes: Changes;
  /** The other documents that will ask about its values. */
  readonly asks: readonly DocumentId[];
  /** What preparing the approved document removed, by kind, that no earlier approval of it listed. */
  readonly removed: readonly RemovalKind[];
  /**
   * The redacted file, written and checked behind the dialog: being made, with no amount since the
   * PDF worker reports none; ready, with what its check found; or not written, and why.
   */
  readonly file: { readonly state: "writing" } | { readonly state: "ready"; readonly warnings: CheckReport } | { readonly state: "failed"; readonly error: EngineError };
  /** The project record is being written: Cancel no longer works, and the dialog waits for the result. */
  readonly committing: boolean;
}
