import type { ErrorCode } from "../../api/errors";
import type { ApprovalPlan, DocumentHandle, ReviewStep, RunNotice, ShapeStep, WaitingFile, WaitingState } from "../../api/state";
import type { CheckReport } from "../../model/check";
import type { ModelRunRecord, PartsRead, RunRecord, Stage } from "../../model/detection";
import type { Appearance, Mode, PageText, RemovalKind, WrittenStandIn } from "../../model/document";
import type { OcrPageErrorCode, OcrStopCode, ReaderErrorCode } from "../../model/errors";
import type { Finding, FindingChange, Hit } from "../../model/findings";
import type { PageIndex } from "../../model/geometry";
import type { Owned } from "../../model/resolver";
import type { Mark } from "../../model/marks";
import type { RowReach } from "../../model/places";
import type { MarkType } from "../../model/markTypes";
import type { Settled } from "../../model/settle";
import type { AutoChoices, DocumentId, DraftStart, HeldFile, Project, ProjectDocument, Version, VersionFile } from "../../model/project";
import type { Proposal, ProposalAnswer, Standing } from "../../model/proposals";
import type { SpreadHere } from "../../model/spread";
import type { OneValue } from "../../model/oneValues";
import type { StandIn, StandInTable } from "../../model/standIns";
import type { StretchValue } from "../../model/stretches";
import type { PagesNotRead } from "../stored/ocr";
import type { QueuedRun } from "./slices/autoQueue";
import type { SearchedText } from "./slices/findings";
import type { KeptStandIns } from "./slices/standIns";

/** What the user changes in a document, and undo and redo take back: its marks, its visible places, its kept-visible keys and its one value merges. */
export type Edits = Pick<ProjectDocument, "marks" | "visible" | "shown" | "oneValues">;

/**
 * What the user changed in a document's open findings reviews, by stage, which undo and redo in
 * a review take back (docs/designs/review-undo.md).
 */
export type ReviewEdits = Readonly<Partial<Record<Stage, ReadonlyMap<string, FindingChange>>>>;

/** One change of a finding by the user: `reach` "every" takes back that its row reaches only here. */
export type FindingEdit = Omit<FindingChange, "reach"> & { readonly reach?: RowReach };

/**
 * What a cleaned file was written from: its document, that document's edit count and its findings'
 * count (`slices/output.ts:reviewed`) then, the appearance, the mode, and in Pseudonymise the table of stand-ins' revision (0 in Redact, whose
 * file does not depend on the table).
 */
export interface OutputTag {
  readonly document: DocumentId;
  readonly edits: number;
  readonly reviewed: number;
  readonly appearance: Appearance;
  readonly mode: Mode;
  readonly revision: number;
  /** In Pseudonymise, the one value merges it was written by, those of other documents too (`model/acrossFiles.ts`). */
  readonly merges: readonly OneValue[];
}

/** Every change to the open Session's part of the state. */
export type SessionChange =
  /**
   * New marks, one step of undo, by a type's name (`reach` "every") or by "Only here"
   * (docs/designs/phased-workbench.md, section 3, rules 3 and 4). `replaces`: the document's lost
   * marks they stand for, which they take the place of (CUJ 7).
   */
  | { readonly type: "markAdded"; readonly document: DocumentId; readonly marks: readonly Mark[]; readonly replaces: readonly Mark["id"][]; readonly reach: RowReach }
  /** The places `places`, mark ids of `marks` or `visible`, hidden or left visible: one step of undo (rule 6). `isAll`: with every row of the list. */
  | { readonly type: "placesHidden"; readonly document: DocumentId; readonly places: readonly Mark["id"][]; readonly hidden: boolean; readonly isAll?: true }
  /** The rows `rows` (`marks.ts:rowKey`), one value, reaching every place, every place ticked, or only here, no tick changed: one step of undo (rules 3 and 5). */
  | { readonly type: "reachSet"; readonly document: DocumentId; readonly rows: readonly string[]; readonly reach: RowReach }
  /** New marks spread to the other places of their values in their document, in every step of its undo and redo that holds them (docs/designs/spread-in-document.md). */
  | ({ readonly type: "markSpread" } & SpreadHere)
  /** New marks stand, but the other places of their values in their document could not be found, so none is marked. */
  | { readonly type: "spreadFailed" }
  /** Retypes every place of the rows `rows`, one value, since a value has one type. */
  | { readonly type: "markRetyped"; readonly document: DocumentId; readonly rows: readonly string[]; readonly markType: MarkType }
  /**
   * An edge moved, a merge made or taken apart, or a value removed or brought back, which leaves the document's places as
   * `rows` (docs/designs/phased-workbench.md, section 5): one step of undo, `step`, or with `join` a part of the newest step made with
   * that same token. With no
   * `step`, the rows an earlier build's review had reshaped, settled as it opens: no step.
   */
  | {
      readonly type: "rowsShaped";
      readonly document: DocumentId;
      readonly rows: Pick<ProjectDocument, "marks" | "visible" | "shown" | "rejected" | "oneValues">;
      readonly step?: ShapeStep;
      readonly join?: string;
    }
  /** A run found the values of the removals `again`: they are in the list again, unticked, in every step of undo that holds them too. No step. */
  | { readonly type: "removedFound"; readonly document: DocumentId; readonly again: ReadonlySet<number> }
  /**
   * The user answered the proposals `answered` (docs/designs/phased-workbench.md, section 9): "hide"
   * adds `marks`, one at every place of each value, those left visible before included; "keep" adds `marks` as visible places, of the values that have a row here, and keeps every other
   * value visible by its key, with no row.
   */
  | { readonly type: "proposalsAnswered"; readonly document: DocumentId; readonly answered: readonly Proposal[]; readonly answer: ProposalAnswer; readonly marks: readonly Mark[] }
  /** Where the project's hidden values stand in `documents` is being found. */
  | { readonly type: "proposalsSearching"; readonly documents: readonly DocumentId[] }
  /** Where they stand in each document `found` names. */
  | { readonly type: "proposalsSearched"; readonly found: ReadonlyMap<DocumentId, Standing> }
  /** They could not be found in `documents`, which count as not checked. */
  | { readonly type: "proposalsFailed"; readonly documents: readonly DocumentId[] }
  /** Labelling data: not undone, and the document's review is unchanged. */
  | { readonly type: "linked"; readonly document: DocumentId; readonly markId: number; readonly linkId: string }
  | { readonly type: "undo"; readonly document: DocumentId }
  | { readonly type: "redo"; readonly document: DocumentId }
  /** What an undo or redo brings back; history passes it to the slice it wraps. */
  | ({ readonly type: "restored"; readonly document: DocumentId } & Edits)
  /** Approval completes the list and works out its plan: the hold begins (docs/designs/phased-workbench.md, section 7). */
  | { readonly type: "planning"; readonly document: DocumentId }
  /**
   * The approval's dialog opens, its file being written behind it: the plan, the record it was
   * worked out from, and the record the plan makes, whose document still has its draft.
   */
  | { readonly type: "planned"; readonly plan: ApprovalPlan; readonly from: Project; readonly project: Project }
  /** The approval's file was written and checked, or could not be written. */
  | { readonly type: "approvalFile"; readonly planId: number; readonly file: ApprovalPlan["file"] }
  /** The approval's project record is being written, from when Cancel no longer works; or it failed, and the dialog stays open. */
  | { readonly type: "approvalCommitting"; readonly planId: number; readonly committing: boolean }
  /**
   * An approval landed: `planned`, the document as its plan made it, its findings settled, now with
   * `version` and no draft, and the plan's hidden values, applied to the record as it is
   * (`withVersion`). Its findings reviews end.
   */
  | { readonly type: "approved"; readonly document: DocumentId; readonly from: Project; readonly planned: ProjectDocument; readonly hidden: Project["hidden"]; readonly version: Version }
  /** Nothing was approved: the readings could not be had or searched, or the record changed since the plan. */
  | { readonly type: "approvalFailed" }
  | { readonly type: "approvalCancelled" }
  /** A file for an approval or a version is written or shown in the PDF worker, which holds one: the preview's output is dropped. */
  | { readonly type: "outputDropped" }
  /**
   * A version's file is made or shown in the PDF worker: the preview's output is dropped, and no
   * apply or approval writes in the worker until `versionWritten`.
   */
  | { readonly type: "versionWriting" }
  | { readonly type: "versionWritten" }
  /** A version's kept file is open in the PDF worker as the output, to draw: `shown`, its pages. */
  | { readonly type: "versionShown"; readonly shown: DocumentHandle }
  /** A new version's draft starts from the last one (docs/designs/phased-workbench.md, section 2). */
  | { readonly type: "draftStarted"; readonly document: DocumentId }
  /** The user went on without Auto, by Skip: the document's first draft starts, past its Auto phase. */
  | { readonly type: "autoSkipped"; readonly document: DocumentId }
  /** The draft is discarded: the document is back at its last version, its findings ended and its undo too. */
  | { readonly type: "draftDiscarded"; readonly document: DocumentId }
  /** A version's file made later, its pseudonymised file, was kept and checked: it joins the version's entry, and the stand-ins it has, one for each place, have gone out. */
  | { readonly type: "versionFileKept"; readonly document: DocumentId; readonly number: number; readonly file: VersionFile; readonly standIns: readonly StandIn[] }
  /** Chosen files are being added to the project: `files`, the PDFs among them, by name; or a password is tried on the waiting files, with no names until it has opened some. */
  | { readonly type: "addStarted"; readonly files: readonly string[] }
  /** Documents joined the project, with no marks, or were written still to be read (`ocr`). A waiting file whose id one has is no longer listed. */
  | { readonly type: "documentsAdded"; readonly documents: readonly ProjectDocument[] }
  /** No chosen file joined the project. */
  | { readonly type: "addFailed" }
  /**
   * The document was removed from the project, with its marks; its file joins the list of removed
   * files, `held`, and the hidden values keep its id in their lists (docs/designs/ocr-and-images.md,
   * T40 and T43; docs/designs/phased-workbench.md, section 1).
   */
  | { readonly type: "documentRemoved"; readonly document: DocumentId; readonly held: HeldFile }
  /** Chosen files that need a password are saved with the project, which lists them; they are not documents. */
  | { readonly type: "waitingListed"; readonly files: readonly WaitingFile[] }
  /** A waiting file can't be cleaned, or its stored copy can't be used. */
  | { readonly type: "waitingChanged"; readonly id: DocumentId; readonly to: WaitingState }
  /** A waiting file was deleted from the project. */
  | { readonly type: "waitingRemoved"; readonly id: DocumentId }
  /** The PDF worker is asked to open `document`: what was open, and its output, are gone. */
  | { readonly type: "opening"; readonly document: DocumentId }
  | { readonly type: "opened"; readonly handle: DocumentHandle }
  | { readonly type: "pageTextLoaded"; readonly handle: DocumentHandle; readonly page: PageIndex; readonly text: PageText }
  | { readonly type: "applyStarted" }
  /** A cleaned file was written and given out: `marks`, those it was written from; `written`, the stand-ins it holds; `warnings`, what its check found. */
  | {
      readonly type: "applied";
      readonly marks: readonly Mark[];
      readonly tag: OutputTag;
      readonly bytes: Uint8Array<ArrayBuffer>;
      readonly shown: DocumentHandle;
      readonly written: readonly WrittenStandIn[];
      readonly warnings: CheckReport;
      readonly image?: Uint8Array<ArrayBuffer>;
    }
  /** A file made earlier for the open document, which still matches its tag, is shown again; nothing was written. */
  | { readonly type: "keptShown"; readonly tag: OutputTag; readonly marks: readonly Mark[]; readonly bytes: Uint8Array<ArrayBuffer>; readonly shown: DocumentHandle; readonly written: readonly WrittenStandIn[]; readonly image?: Uint8Array<ArrayBuffer> }
  /** The output's mode: not stored, not undone, and nothing else in the project changes. */
  | { readonly type: "modeSet"; readonly mode: Mode }
  | { readonly type: "applyFailed" }
  /**
   * Stand-ins were given for a pseudonymised file: the table with the new records at its end, and
   * the values of the stretches found in each document they were given to.
   */
  | { readonly type: "standInsGiven"; readonly table: StandInTable; readonly found: ReadonlyMap<DocumentId, readonly StretchValue[]> }
  /** The user linked stand-ins into one, or split a spelling off one: the table with its new links. Not undone. */
  | { readonly type: "standInsLinked"; readonly table: StandInTable }
  | { readonly type: "standInSplit"; readonly table: StandInTable }
  /** The stand-ins of the versions' kept pseudonymised files were read, as the project opened (`slices/standIns.ts:kept`). */
  | { readonly type: "standInsRead"; readonly kept: KeptStandIns }
  /** A findings file, or the table of stand-ins, waits to be written or removed: nothing is saved until it is. */
  | { readonly type: "filing" }
  /** Every change so far is written: the project record, the findings files and the table of stand-ins. */
  | { readonly type: "saved" }
  | { readonly type: "saveFailed" }
  /** Closing began: no more commands are taken. */
  | { readonly type: "closeStarted" }
  /** Closing stopped, as the save failed: the Session stays open. */
  | { readonly type: "closeFailed" }
  /** Documents are being prepared again for this build, one at a time. */
  | { readonly type: "updateStarted" }
  | { readonly type: "updateFinished" }
  /**
   * A document's prepared files are read, or made again: what preparing it removed, and the ids of
   * its marks that could not be placed. `unread`: its pages with pictures, when its layer could not
   * be written again from its stored words (docs/designs/ocr-and-images.md, T19).
   */
  | {
      readonly type: "documentPrepared";
      readonly document: DocumentId;
      readonly removed: readonly RemovalKind[];
      readonly lost: readonly number[];
      /** The ids of the marks its draft began with that could not be placed, which Discard lists as lost. */
      readonly startLost?: readonly number[];
      readonly unread?: readonly PageIndex[];
    }
  /** A document could not be prepared again; its marks are kept, and it is neither opened nor exported. */
  | { readonly type: "preparationFailed"; readonly document: DocumentId; readonly code: ReaderErrorCode }
  /**
   * A document's marks, visible places and what its draft began with placed again on its text as
   * this build reads it. Not an edit: it is not undone, nor counted. `workingChanged`: its working
   * copy or removed kinds differ from those stored.
   */
  | {
      readonly type: "reanchored";
      readonly document: DocumentId;
      readonly marks: readonly Mark[];
      readonly visible: readonly Mark[];
      readonly start?: DraftStart;
      readonly workingChanged: boolean;
    }
  /** Auto was asked for on a document while another run goes: it waits for its turn (docs/designs/auto-queue.md). */
  | { readonly type: "runQueued"; readonly queued: QueuedRun }
  /** The user took a waiting document out of the Auto queue. */
  | { readonly type: "runUnqueued"; readonly document: DocumentId }
  /** A waiting document's turn came, and its run could not start: it leaves the queue. */
  | { readonly type: "runNotStarted"; readonly document: DocumentId; readonly code: ErrorCode }
  /** A run of Auto mode began on `document` with `stage`: `run`, its id; `pages`, how many it searches; `stages`, the stages it has. */
  | { readonly type: "runStarted"; readonly document: DocumentId; readonly stage: Stage; readonly run: string; readonly pages: number; readonly stages: readonly Stage[] }
  /** The model stage's worker loaded the model: it reads the first page now. */
  | { readonly type: "modelLoaded"; readonly document: DocumentId }
  /** The model stage goes on in a text, `parts.read` of whose parts it has read. */
  | { readonly type: "partRead"; readonly document: DocumentId; readonly parts: PartsRead }
  /** One page of the stage running answered. */
  | { readonly type: "pageSearched"; readonly document: DocumentId; readonly stage: Stage; readonly page: PageIndex; readonly hits: readonly Hit[]; readonly errors: number }
  /**
   * The stage running ended, finished, stopped or failed: what it did. `next`: the stage that starts
   * now, in the same run. `unread`, on the run's last stage: the document's pages OCR gave no words,
   * from its stored words, named again with Auto's result (docs/designs/ocr-and-images.md, section 16).
   */
  | ({ readonly type: "runEnded"; readonly document: DocumentId; readonly unread?: PagesNotRead } & (
      | { readonly stage: "patterns"; readonly record: RunRecord; readonly next?: "model" }
      | { readonly stage: "model"; readonly record: ModelRunRecord }
    ))
  /**
   * A stage's findings review opened on its ended run's hits, or on those stored, with
   * the document's text, the user's stored changes by finding key and the
   * resolver's findings.
   */
  | {
      readonly type: "findingsOpened";
      readonly document: DocumentId;
      readonly stage: Stage;
      readonly run: string;
      readonly hits: readonly Hit[];
      readonly text: SearchedText;
      /** Absent while the model stage still reads: its review opens on the pages read so far, and grows. */
      readonly ended?: RunRecord["ended"];
      readonly notSearched: readonly PageIndex[];
      /** The model stage's, in a text it has not read to its end. */
      readonly parts?: PartsRead;
      readonly changes: ReadonlyMap<string, FindingChange>;
      readonly findings: readonly Finding[];
      /** The model stage's: what the pattern stage of its run owns. */
      readonly owned?: Owned;
    }
  /**
   * The user made one change to each finding of `keys` in each stage's review it names: one, or
   * every finding of every stage for a tick of them all. It is one step of the review's undo,
   * `step`; one with a `join` equal to the newest step's joins that step instead (an edge moved
   * a letter at a time from the keyboard), while no step of any document has been made, undone or
   * redone since. `isHalf`: the row changed has marks too, whose change just made the step this one is the other half of.
   */
  | {
      readonly type: "findingChanged";
      readonly document: DocumentId;
      readonly changed: readonly { readonly stage: Stage; readonly keys: readonly string[]; readonly change: FindingEdit }[];
      readonly step: ReviewStep;
      readonly join?: string;
      readonly isHalf?: boolean;
    }
  | { readonly type: "reviewUndo"; readonly document: DocumentId }
  | { readonly type: "reviewRedo"; readonly document: DocumentId }
  /** The user's changes in a document's findings reviews as an undo or redo brings them back, which history passes to the findings slice, or as a row removed with its marks, or that undone, leaves them. */
  | { readonly type: "reviewRestored"; readonly document: DocumentId; readonly edits: ReviewEdits }
  /** The resolver's findings for a stage's open findings review. `isRetyped`: one of them has another type than before. */
  | { readonly type: "findingsResolved"; readonly document: DocumentId; readonly stage: Stage; readonly findings: readonly Finding[]; readonly isRetyped: boolean }
  /**
   * The document's findings settled as a new run starts, which ends every stage's review and the
   * document's undo: the marks and visible places they became, the lost marks the marks take the
   * place of, and the keys of the values the user ticked and of those unticked whole that wait at
   * the gate (docs/designs/phased-workbench.md, section 6).
   */
  | ({ readonly type: "findingsSettled"; readonly document: DocumentId } & Omit<Settled, "unreadable">)
  /** The findings reviews of `stages` ended with nothing settled: with the draft, or dropped. */
  | { readonly type: "findingsClosed"; readonly document: DocumentId; readonly stages: readonly Stage[] }
  | { readonly type: "noticeSet"; readonly document: DocumentId; readonly stage: Stage; readonly notice: RunNotice }
  | { readonly type: "noticeDismissed"; readonly document: DocumentId; readonly stage: Stage }
  /** What Auto looks for in the project, its own choice from now on. Not an edit: not undone, and no document goes back to review. */
  | { readonly type: "choicesSaved"; readonly choices: AutoChoices }
  /** The project's name. Not an edit, as `choicesSaved`. */
  | { readonly type: "projectRenamed"; readonly name: string }
  // The reading of documents still being read (docs/designs/ocr-and-images.md, T12 to T16).
  /** Documents still being read join the queue, in the order given, after those already in it: at open and at add. */
  | { readonly type: "ocrQueued"; readonly documents: readonly DocumentId[] }
  /** A document's reading began, or went on: `of`, its pages with pictures; `done`, those of them with a final outcome. */
  | { readonly type: "ocrStarted"; readonly document: DocumentId; readonly of: number; readonly done: number }
  /** A page of the document being read has its final outcome. */
  | { readonly type: "ocrPageDone"; readonly document: DocumentId; readonly page: PageIndex; readonly outcome: "none" | "read" | { readonly failed: OcrPageErrorCode } }
  /** The user moved a document to the front of the queue: it is read next, after the page in hand. */
  | { readonly type: "ocrNext"; readonly document: DocumentId }
  /** The queue stopped, and reads on only when the user asks; for `interrupted`, at the page interrupted twice. */
  | { readonly type: "ocrStopped"; readonly code: OcrStopCode | "interrupted"; readonly interrupted?: { readonly document: DocumentId; readonly page: PageIndex } }
  /** A run of Auto reaches its model stage: the reading stops at the end of its page, and its worker is ended (T17). */
  | { readonly type: "ocrPaused" }
  /** The model stage ended: the reading picks up (T17). */
  | { readonly type: "ocrResumed" }
  /** A document whose reading ended joins the project: the operation `joining` (T14). */
  | { readonly type: "joinStarted"; readonly document: DocumentId }
  /**
   * The document joined: no longer still being read, with no marks; it is then searched for the
   * project's hidden values. `unread`: its pages OCR gave no words, and whether that is every page
   * with pictures.
   */
  | { readonly type: "documentJoined"; readonly document: DocumentId; readonly unread: PagesNotRead };
