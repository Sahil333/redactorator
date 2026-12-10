import type { Change, Reach } from "../model/spread";
import type { DocumentId, Project, Settings } from "../model/project";
import type { Mode, PageModel, RemovalKind, WrittenStandIn } from "../model/document";
import type { RunRecord, Stage } from "../model/detection";
import type { DownloadErrorCode, ReaderErrorCode } from "../model/errors";
import type { DroppedReason, Finding } from "../model/findings";
import type { PageIndex } from "../model/geometry";
import type { MarkType } from "../model/markTypes";
import type { Spelling, StandIn } from "../model/standIns";
import type { EngineError, ErrorCode } from "./errors";

/** The engine's state: one immutable value, the same object until something changes. */
export interface EngineState {
  /** Rises on every change. */
  readonly revision: number;
  readonly worker: { readonly status: "starting" | "ready" | "applying" | "stopped"; readonly error?: EngineError };
  /** What went wrong and still matters, oldest first. */
  readonly problems: readonly Problem[];
  readonly library: LibraryState;
  /** The model of Auto mode's model stage, as this browser keeps it. */
  readonly model: ModelState;
  /** Set while a project is open. */
  readonly session?: SessionState;
}

/**
 * The model, as this browser keeps it (docs/designs/model-stage.md, Technical Plan, section 11):
 * being looked for; not stored, and whether the user has agreed to its download; downloading,
 * `done` bytes of `of`; stored and checked; or its download failed, with the HTTP status of a
 * fetch that had one.
 */
export type ModelState =
  | { readonly is: "checking" }
  | { readonly is: "absent"; readonly agreed: boolean }
  | { readonly is: "downloading"; readonly done: number; readonly of: number }
  | { readonly is: "ready" }
  | { readonly is: "failed"; readonly code: DownloadErrorCode; readonly status?: number };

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
    }
  | { readonly folder: string; readonly unreadable: "damaged" | "newer" };

export interface SessionState {
  /** The project record, with every change so far; it is saved as each change is made. */
  readonly project: Project;
  readonly folder: string;
  /** `failed` until the next write lands: the next change, or a flush, tries again. */
  readonly save: "saved" | "saving" | "failed";
  /** Adding, approving, applying, marking confirmed findings and updating documents for a new build run one at a time. */
  readonly operation: "idle" | "adding" | "planning" | "confirming" | "applying" | "marking" | "updating";
  /** While chosen files are being added: the PDFs among them, by name, as chosen. */
  readonly adding: readonly string[];
  /** The approval waiting for the user to read its heads-up, while confirming. */
  readonly approval?: ApprovalPlan;
  /** The document open in the PDF worker. */
  readonly open?: DocumentHandle;
  /** The mode files are made in. A project opens in Redact; the mode is never stored. */
  readonly mode: Mode;
  /** The open document's cleaned file, only while it still matches its marks, the appearance and the mode; its bytes stay inside. */
  readonly output?: DocumentHandle;
  /** The stand-ins `output` holds, with their pages and the boxes they are drawn in; present exactly when `output` is. */
  readonly writtenStandIns?: readonly WrittenStandIn[];
  /**
   * The Stand-ins tab's rows, in Pseudonymise; none in Redact. "unreadable" in both modes while the
   * project's table of stand-ins can't be read.
   */
  readonly standIns: readonly StandInRow[] | "unreadable";
  /** What the Session's gate allows now: for the open document, and for undo and redo, the documents each can act on. */
  readonly can: {
    readonly mark: boolean;
    readonly undo: ReadonlySet<DocumentId>;
    readonly redo: ReadonlySet<DocumentId>;
    readonly apply: boolean;
    readonly approve: boolean;
    readonly add: boolean;
    readonly switchDocument: boolean;
    /** Whether `restore.text` is taken: not while the table of stand-ins can't be read. */
    readonly restore: boolean;
  };
  /** How far each hidden value reaches, by its key: the places marked, and the documents they are in. */
  readonly reach: ReadonlyMap<string, Reach>;
  /** The files whose approval brought the open document's new marks. */
  readonly newFrom: readonly string[];
  /** Per document, once it is read: what preparing it removed, its lost marks' ids, and why it could not be prepared again, if it could not. */
  readonly documentStatus: ReadonlyMap<DocumentId, DocumentStatus>;
  /** Auto mode, per document of the project. */
  readonly detection: ReadonlyMap<DocumentId, DocumentDetection>;
}

/**
 * A stand-in in use: some document's marks make a value written with it. Its spellings, its own
 * first, its record's type, and its places and documents, counted as `reach` counts a value's
 * marks. A value of marks that partly overlap counts as found the last time a file was made, and
 * not at all before that since the project opened.
 */
export interface StandInRow {
  readonly standIn: StandIn;
  readonly spellings: readonly Spelling[];
  readonly type: MarkType;
  readonly reach: Reach;
}

/**
 * A stage's open findings review: `run`, its run's id; `ended`: how its stage ended;
 * `notSearched`: the pages a stage that ended early did not reach.
 */
export interface StageReview {
  readonly run: string;
  readonly findings: readonly Finding[];
  readonly ended: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
}

/** About a stage's last run, when it opened no findings review: it had nothing to offer, it searched no page because of `code`, or its review was dropped. */
export type RunNotice =
  | { readonly kind: "nothing-found"; readonly ended: RunRecord["ended"]; readonly notSearched: readonly PageIndex[] }
  | { readonly kind: "run-failed"; readonly code: ErrorCode }
  | { readonly kind: "dropped"; readonly reason: DroppedReason };

/** What a stage's Accept marked: `values` ticked values, in `marks` marks. */
export interface StageCounts {
  readonly values: number;
  readonly marks: number;
}

/** A document's run of Auto mode, its findings review and notice per stage, and what the app may do with them now. */
export interface DocumentDetection {
  /**
   * While running: the stage running, and the page it is on, of `pages`, counted from 1; 0 while
   * the model stage starts, before its first page. `stages`: the run's stages, in order.
   */
  readonly run:
    | { readonly state: "idle" }
    | { readonly state: "running"; readonly stage: Stage; readonly page: number; readonly pages: number; readonly stages: readonly Stage[] };
  /** Each stage's open findings review. */
  readonly reviews: Readonly<Partial<Record<Stage, StageReview>>>;
  /** Each stage's notice about its last run. */
  readonly notices: Readonly<Partial<Record<Stage, RunNotice>>>;
  /**
   * What undo on this document takes back: an edit, or the Accepts of run `run`, with each
   * accepted stage's counts: one undo step holds every Accept of a run that made marks, unless
   * a reload or an approval came between them. Absent when there is nothing to undo.
   */
  readonly nextUndo?:
    | { readonly kind: "edit" }
    | { readonly kind: "findings"; readonly run: string; readonly stages: Readonly<Partial<Record<Stage, StageCounts>>> };
  readonly can: {
    /** True, or why a run is refused. */
    readonly run: true | ErrorCode;
    readonly stop: boolean;
    readonly confirm: Readonly<Record<Stage, boolean>>;
    readonly close: Readonly<Record<Stage, boolean>>;
    readonly dismiss: Readonly<Record<Stage, boolean>>;
  };
}

export interface DocumentStatus {
  readonly removed: readonly RemovalKind[];
  /** The ids of its text marks whose letters could not be found again; each is marked again. */
  readonly lost: readonly number[];
  readonly failed?: ReaderErrorCode;
}

/** The document open in the PDF worker, and its pages' sizes. */
export interface DocumentHandle {
  readonly document: DocumentId;
  readonly pages: readonly [PageModel, ...PageModel[]];
}

/** An approval worked out and waiting for `approval.confirm` or `approval.cancel`: what it changes beyond its document's review state. */
export interface ApprovalPlan {
  readonly planId: number;
  readonly document: DocumentId;
  /** Per other document it changes: the places it hides, shows and retypes there. */
  readonly changes: readonly Change[];
  /** More places of its own values that it hides in the approved document. */
  readonly here: Change;
  /** What preparing the approved document removed, by kind, that no earlier approval of it listed. */
  readonly removed: readonly RemovalKind[];
}
