import type { OtherValue, Spelled } from "../model/acrossFiles";
import type { DocumentModel, Mode, PageText, Pixels, PlacedImage, Source, WrittenStandIn } from "../model/document";
import type { Stage } from "../model/detection";
import type { FindingPlace } from "../model/findings";
import type { Box, PageIndex } from "../model/geometry";
import type { DocumentFacts, GroundTruth } from "../model/groundTruth";
import type { MarkType } from "../model/markTypes";
import type { MergeHow } from "../model/merges";
import type { KindId } from "../model/modelSpec";
import type { RowReach } from "../model/places";
import type { ProposalAnswer } from "../model/proposals";
import type { Restored } from "../model/restore";
import type { AutoChoices, DocumentId, Settings } from "../model/project";
import type { TextPieceRange } from "../model/selection";
import type { StandIn } from "../model/standIns";
import type { Store } from "../storage/store";
import type { Refusal, Result } from "./errors";
import type { DocumentHandle, EngineState, RowPlaceRef } from "./state";
import type { CheckReport } from "../model/check";

/** The one object the app, or a script, uses: commands by role, and the state. */
export interface Engine {
  getState(): EngineState;
  /** Calls `listener` after each change; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
  readonly library: Library;
  /** The open Session, if any. */
  session(): Session | undefined;
  readonly model: ModelStore;
}

/** Bytes done of all. */
export interface DownloadProgress {
  readonly done: number;
  readonly of: number;
}

/** The model of Auto mode's model stage, as this browser keeps it; its state is `EngineState.model`. */
export interface ModelStore {
  /**
   * While the model downloads, the bytes done of all, counting those of the piece arriving, which
   * the download worker tells up to four times a second (docs/designs/model-stage.md, appendix D);
   * undefined when no download is going. It is kept out of `EngineState`, whose every change
   * re-renders the app (D-11), so a change here reaches only those who subscribe to it.
   */
  progress(): DownloadProgress | undefined;
  /** Calls `listener` after each change of `progress()`; returns the function that stops it. */
  subscribeProgress(listener: () => void): () => void;
  /** Records the user's agreement and starts the download, from where it stopped; nothing while the model is stored or downloading. */
  download(): void;
  /** Deletes the stored model and the agreement. Refused with `model-in-use` while the model downloads. */
  remove(): Result<void>;
}

/** A page of the demo project, known by its `title`, and what the demo's own model finds on it: each `text` where the page reads it right after `label`. */
export interface DemoPage {
  readonly title: string;
  readonly values: readonly { readonly label: string; readonly text: string; readonly kind: KindId }[];
}

/** What adding files came to: the documents that joined, those of them still to be read, and the files refused. */
export interface Added {
  readonly added: readonly DocumentId[];
  readonly reading: readonly DocumentId[];
  readonly refused: readonly Refusal[];
}

export interface Library {
  readonly projects: {
    refresh(): Promise<Result<void>>;
    /**
     * Makes a project "Unnamed (n)" of the files that can be added, and opens it; no Session when none could be.
     * A PDF that needs a password is listed in it, as `documents.add` does.
     * `demo`, for the tour alone, is what the model finds in the Session this opens, in place of the
     * downloaded one (docs/designs/walkthrough.md, section 8). It is not stored, and no other Session has it.
     */
    create(files: readonly IncomingFile[], demo?: readonly DemoPage[]): Promise<Result<{ readonly session?: Session; readonly refused: readonly Refusal[] }>>;
    /** Locks the project and reads it again, since another tab may have changed it since it was listed. */
    open(projectId: string): Promise<Result<Session>>;
    // Each locks the project and reads it again, so it changes the project as it is stored now.
    rename(projectId: string, name: string): Promise<Result<void>>;
    duplicate(projectId: string): Promise<Result<void>>;
    archive(projectId: string, archived: boolean): Promise<Result<void>>;
    remove(projectId: string): Promise<Result<void>>;
  };
  readonly folders: {
    /** A folder the user picked to keep projects in, before moving into it: "one-project" when it is itself one project's folder. */
    check(store: Store): Promise<Result<"usable" | "one-project">>;
    /**
     * Makes `store` the place projects live. With `adoptFrom`, moves the projects and settings of each of
     * those stores in first; returns the names left behind, being open in another tab.
     */
    switchTo(store: Store, options: { readonly name: string; readonly adoptFrom?: readonly Store[] }): Promise<Result<{ readonly leftBehind: readonly string[] }>>;
    /** Copies in one project's folder, say one from another computer. Projects stay where they live. */
    importFrom(store: Store): Promise<Result<void>>;
  };
  readonly settings: {
    update(change: SettingsChange): Result<void>;
  };
}

/** A stand-in that went out and that a merge does not borrow, with the other files whose last version keeps it. */
export interface Kept {
  readonly standIn: StandIn;
  readonly files: readonly { readonly document: DocumentId; readonly file: string }[];
}

/** What the stand-in of a One value merge comes from. */
export interface MergedStandIns {
  /** The one it borrows, which went out in an approved file, whichever spelling is the main one; and its type. Without one the merge has the main spelling's. */
  readonly borrowed?: { readonly standIn: StandIn; readonly type: MarkType };
  /** The stand-in of each value by itself, by its key, if it was given one. */
  readonly standIns: ReadonlyMap<string, StandIn>;
  readonly keeps: readonly Kept[];
}

/** One open, locked project. */
export interface Session {
  readonly projectId: string;
  /** Each changes the project before it returns. */
  readonly marks: {
    /**
     * A mark of `type` at `target`, which spreads to every other place of its value in the
     * document, every place of it ticked, those left visible before too; with `reach` "here", the
     * place alone is ticked, and a value not listed before has its other places listed unticked,
     * reaching only here (docs/designs/phased-workbench.md, section 3, rules 3 and 4). "Here" on a
     * place already hidden changes nothing, and gives the mark that hides it. Refused with
     * `stale-handle` once `handle` is no longer the open document's.
     */
    add(input: { readonly handle: DocumentHandle; readonly type: MarkType; readonly target: TargetInput; readonly reach?: RowReach }): Result<{ readonly markId: number }>;
    /** A mark of `type` at each of `targets`, as `add` makes one reaching every place, all of them one step of undo; none when any is refused. */
    addAll(input: { readonly handle: DocumentHandle; readonly type: MarkType; readonly targets: readonly TargetInput[] }): Result<{ readonly marks: number }>;
    /** Ticks the places `places`, mark ids of marks or visible places, or unticks them; one step of undo. Refused with `unknown-mark`. */
    setHidden(document: DocumentId, places: readonly number[], hidden: boolean): Result<void>;
    /**
     * How many other places of the value at `target` the open document has, found as a mark's
     * spread finds them; for the type picker, which never waits for it. Refused with `stale-handle`
     * and `search-failed`.
     */
    places(handle: DocumentHandle, target: TargetInput): Promise<Result<{ readonly others: number }>>;
  };
  /**
   * The values hidden in other documents that stand readable in a document
   * (docs/designs/phased-workbench.md, section 9), in `SessionState.proposals`.
   */
  readonly proposals: {
    /**
     * Answers the proposals of `keys` in `document`, all of them one step: "hide" marks every place
     * of each value; "keep" lists each with its places unticked, which leaves an approved document
     * approved and makes no step of undo but in a document in review. Refused with
     * `unknown-proposal` when a key is not one of the document's proposals.
     */
    answer(document: DocumentId, keys: readonly string[], answer: ProposalAnswer): Result<void>;
    /** Searches `document` again for where the project's hidden values stand in it: Try again. Refused with `search-failed` when it fails. */
    search(document: DocumentId): Promise<Result<void>>;
  };
  /**
   * Each document's own undo and redo; changing nothing when there is nothing to go back to.
   * They take the steps on its marks and those of its open findings review in one order: undo the
   * newest, redo the one undone last. While a run goes on the document they stop at its start; a
   * run that settles an earlier one's findings ends them (docs/designs/phased-workbench.md, section 6).
   */
  readonly history: {
    undo(document: DocumentId): Result<void>;
    redo(document: DocumentId): Result<void>;
  };
  /**
   * Approving a document keeps its redacted file as a version (docs/designs/phased-workbench.md,
   * section 7), and takes its open findings with it: the ticked places are hidden, the unticked ones
   * left visible. Its values become hidden across the project, and are proposed to the other
   * documents, which do not change.
   */
  readonly approval: {
    /**
     * Holds the project, searches every document again, works out the plan and opens its dialog, in
     * the state, while the file is written behind it. The document's findings settle in the plan
     * alone: its commit lands them, and `cancel` leaves them as they were. Refused with `approved`
     * when the document has a version and no draft, `mark-lost`, `stale-handle` when it is not the
     * open document, `busy-detecting` while Auto runs on it, `waiting-for-auto` while it waits for a run, `proposals-open` while it has a proposal
     * to answer, and `findings-dropped` once findings that no longer read in its text are dropped
     * with a notice: asked again, it goes on without them. Gives the plan's id.
     */
    plan(document: DocumentId): Promise<Result<{ readonly planId: number }>>;
    /**
     * Keeps the file and its facts in a new version folder, each read back, then writes the project
     * record, which makes the version exist. Gives its number. Refused with `no-plan`, with
     * `not-checked-yet` while the file is made, and with `save-failed`, the dialog still open.
     */
    confirm(planId: number): Promise<Result<number>>;
    /** Ends the hold and keeps nothing. Refused with `committing` once the record is being written. */
    cancel(planId: number): Result<void>;
  };
  /** A document's versions (docs/designs/phased-workbench.md, section 8). */
  readonly versions: {
    /** Starts a draft of the next version from the last one. Refused with `has-draft` and `no-version`. */
    start(document: DocumentId): Result<void>;
    /** Goes back to the last version: ends the draft, its findings with their files, and the document's undo. Refused with `no-version` and `no-draft`. */
    discard(document: DocumentId): Result<void>;
    /**
     * A version's file in `mode`, checked against its hash, which needs no document open; a
     * pseudonymised file not made yet is made now, kept and recorded first, for the open
     * document only. Refused with `version-file-changed`, and for a file made now with `mark-lost`,
     * `stand-ins-unreadable`, `save-failed` and `stale-handle`.
     */
    file(document: DocumentId, number: number, mode: Mode): Promise<Result<VersionDownload>>;
    /**
     * Opens a version's kept file in `mode` as the open document's output, to draw. A pseudonymised
     * file not made yet is made, kept and recorded first, as `file` does, and comes with what its
     * check found. Refused with `stale-handle` and `version-file-changed`, and for a file made now as `file` is.
     */
    show(document: DocumentId, number: number, mode: Mode): Promise<Result<VersionShown>>;
  };
  readonly documents: {
    /**
     * Adds the files that can be added, or, when they have pictures to read and the setting `ocr` is
     * on, still to be read: those are in `reading` too. The rest are refused. Each joins with no
     * marks, and is searched for the project's hidden values, which it is asked about. A PDF that
     * needs a password is neither: it is saved with the project, uses none of the free limit, and
     * is listed in `SessionState.waiting`.
     */
    add(files: readonly IncomingFile[]): Promise<Result<Added>>;
    /** Moves a document still being read to the front of the queue: it is read next, after the page in hand. */
    readNext(document: DocumentId): Promise<Result<void>>;
    /** Has a stopped queue read on: the engine is loaded again, and the pages with no final outcome are read. */
    retryReading(): Promise<Result<void>>;
    /**
     * Removes `document` from the project, with its marks, its stored words and its files; it cannot
     * be undone. Refused while an operation runs, or a run of Auto goes on it; its findings go with it. A
     * document being read is taken out of the queue. The table of stand-ins, other documents' marks
     * and the hidden values, with its id in their lists, stay, and the file, added again, takes its
     * id (docs/designs/ocr-and-images.md, T40 and T43).
     */
    remove(document: DocumentId): Promise<Result<void>>;
  };
  /** The project's files that are not documents (docs/designs/password-protected-pdfs.md). */
  readonly waiting: {
    /**
     * Tries `password` on the file `only`, or with none given on every file that needs one, and adds those it opens as `documents.add` adds
     * files, in the order they are listed, with the same refusals and one claim. A
     * file in `refused` goes on waiting, but one that can't be cleaned or whose stored
     * copy is damaged is listed as that. Nothing added and nothing refused means that the password
     * opened no file. A PDF worker that stops while the password is tried is an error, and every file
     * waits. The password is never in the state, in an answer or in anything stored.
     */
    unlock(password: string, only?: DocumentId): Promise<Result<Added>>;
    /**
     * Deletes the project's copy of a waiting file; it cannot be undone. Refused with
     * `remove-while-busy` while an operation runs, `newer-release` while a newer release keeps a
     * record of the project, and `change-failed` when it can't be deleted.
     */
    remove(id: DocumentId): Promise<Result<void>>;
  };
  /** The open document. Results never enter the state. */
  readonly viewer: {
    /** Opens `document` in the PDF worker, in place of the one open before. A text document opens from its stored page text, and the worker's is closed. */
    open(document: DocumentId): Promise<Result<DocumentHandle>>;
    /** Refused with `stale-handle` for a text document, which has no page picture. */
    render(handle: DocumentHandle, source: Source, page: PageIndex, scale: number): Promise<Result<Pixels>>;
    /** Fetched once per page; `marks.add` needs the text of each page a mark is on. */
    pageText(handle: DocumentHandle, page: PageIndex): Promise<Result<PageText>>;
    /** The document's images a box can spread over; undefined when they can't be known. */
    images(document: DocumentId): Promise<Result<readonly PlacedImage[] | undefined>>;
  };
  readonly output: {
    /**
     * Sets the mode files are made in. It changes nothing else in the project and writes nothing to
     * disk; a kept file of the other mode is out of date from then on.
     */
    setMode(mode: Mode): Result<void>;
    /**
     * Writes and checks the open document's cleaned file in the Session's mode, from its marks, its
     * ticked findings and the current appearance, also while Auto runs on it. In Pseudonymise it first gives stand-ins to the values of every
     * ready document, and makes no file until the table is saved.
     */
    apply(): Promise<Result<void>>;
    /** The valid output's bytes, for Download. */
    bytes(): Result<Uint8Array<ArrayBuffer>>;
  };
  /** Auto mode's runs, each on one document: one goes at a time in a project, and the others wait in the order asked for (docs/designs/auto-queue.md). */
  readonly detection: {
    /**
     * Starts a run, or, while another one goes or waits, puts the document at the end of the queue.
     * What it looks for is read at the press. A run starts once the document's stored page texts are read and what an earlier run found has
     * settled and is saved: its ticked places are marks from then on, its unticked ones visible
     * places. Refused with `save-failed` when that can't be saved, and with `findings-dropped` as
     * `approval.plan` is. `once` replaces what Auto looks for in the project (`choicesOf`) for this run only.
     * Refused with `busy-detecting` while Auto runs on the document, and `waiting-for-auto` while it
     * waits. A waiting run that can't start when its turn comes is told in `SessionState.notRun`.
     */
    run(document: DocumentId, once?: AutoChoices): Promise<Result<void>>;
    /** Ends the run on the document, whose pages already searched keep their hits, or takes it out of the queue. The queue goes on. */
    stop(document: DocumentId): Result<void>;
  };
  /**
   * A document's open findings reviews, one per stage; a finding is named by its key and its
   * stage's review. They stay open until the next run or an approval settles them.
   */
  readonly findings: {
    /**
     * Ticks, or unticks, the finding's `places` and no other, as one undo step: each named as it
     * stands, a found one as found, never by index; or "more", its more places
     * (docs/designs/phased-workbench.md, section 3).
     */
    setPlaces(document: DocumentId, stage: Stage, key: string, places: readonly FindingPlace[] | "more", ticked: boolean): Result<void>;
    /** Removes the stage's stored notice on the document. */
    dismissNotice(document: DocumentId, stage: Stage): Result<void>;
  };
  /** Saves what Auto looks for in the project, its own from then on, in place of the settings'. Not undone; no document goes back to review. */
  readonly choices: { save(choices: AutoChoices): Result<void> };
  /**
   * The list of a document's values (docs/designs/phased-workbench.md, section 3). A row is one
   * value, its places marked, left visible and found by an open findings review together, and is
   * named by its key: a finding's, or its marks' (`marks.ts:rowKey`), or that of any spelling of a one value merge. Each command acts on all of them as
   * one step of undo, and is refused with `unknown-row` when the document has no such row.
   */
  readonly review: {
    /** Ticks, or unticks, every place of each row, or of `"all"` of them. */
    setTicked(document: DocumentId, rows: readonly string[] | "all", ticked: boolean): Result<void>;
    /** Types the row as `type`: a value has one type. */
    retype(document: DocumentId, row: string, type: MarkType): Result<void>;
    /**
     * Sets how far the row reaches: "every" ticks every place of it, "here" changes no tick, and
     * keeps its value out of the project's hidden values.
     */
    setReach(document: DocumentId, row: string, reach: RowReach): Result<void>;
    /**
     * Takes the row away, every place of it, hidden or left visible, what Auto found of it, and what a merge with the text between
     * covered there (docs/designs/phased-workbench.md, section 3, "A removed value"). The next run that finds it lists it again, unticked. A value hidden in another
     * document is answered here by it. `at`: the place whose cross was pressed, which the step tells `onlyHere` of. Refused as `setEdges` is.
     */
    remove(document: DocumentId, row: string, at?: RowPlaceRef): Promise<Result<void>>;
    /** Takes back the removal just made, and removes the one place its step names instead: one step in its place. Refused with `unknown-row` where the last step is no such removal. */
    onlyHere(document: DocumentId): Promise<Result<void>>;
    /** Puts the places of the removal `by` (`removals.ts`) back as they were. Refused with `unknown-row` when there is none. */
    bringBack(document: DocumentId, by: number): Promise<Result<void>>;
    /**
     * Moves the edges of a place of text to `start` on its first page and `end` on its last. The
     * row's other places follow where they can read as the new text too; any other keeps what it had
     * and is a row of its own; and where the new text has a row, the places join it
     * (docs/designs/phased-workbench.md, section 5). Gives the mark the place is then, as a place
     * Auto found becomes one. `nudged`: one edge moved from the keyboard, which joins the step of
     * the move before it on that edge. Refused with `unknown-mark` for a box, a lost place, and a
     * range that changes or leaves nothing, and with `search-failed` when the document's text can't
     * be read. It has acted before it returns, but while a new mark spreads or that text is read.
     */
    setEdges(document: DocumentId, place: RowPlaceRef, start: number, end: number, nudged: boolean): Promise<Result<{ readonly markId: number }>>;
    /**
     * Merges the picked places into one row, of the first one's type and
     * section: "between" hides the whole stretch from the first place to the last, and every other
     * place where its text stands; "values" makes the places picked one row, which hides every
     * place where their whole text stands too; one in a merged row brings that row. Gives the mark at the first place. Refused as `setEdges` is, and where `mergeWays` does not allow it.
     */
    merge(document: DocumentId, places: readonly RowPlaceRef[], how: MergeHow): Promise<Result<{ readonly markId: number }>>;
    /**
     * Makes the rows of the picked places one value, spelled in several ways: every place of each, in one type, named by the row
     * `main`, whose text each place's stand-in restores to (docs/designs/phased-workbench.md, section 5). Each row goes on spreading by
     * its own text. A row merged already comes whole. `others`: values of other documents (`elsewhere`), spellings with no place here
     * (docs/designs/merge-across-files.md). Gives the mark at the first place picked. Refused as `setEdges` is, and with `unknown-row` where `main` is none of them.
     */
    mergeAsOne(document: DocumentId, places: readonly RowPlaceRef[], as: { readonly main: string; readonly type: MarkType; readonly others?: readonly Spelled[] }): Promise<Result<{ readonly markId: number }>>;
    /** The values the project's other documents hide now, in their open findings too, that can be merged with one of this document's: of text, not Redacted, and not in its own list. */
    elsewhere(document: DocumentId): Result<readonly OtherValue[]>;
    /** Which stand-in a One value merge of `values` has (docs/designs/merge-across-files.md, section 2); in Redact, where none is written, with no file that keeps another. */
    standInsOf(document: DocumentId, values: readonly Spelled[]): Result<MergedStandIns>;
    /** Makes the row `row` the main spelling of the one value merge it is in, in every document. Refused with `unknown-row` when it is in none. */
    setMain(document: DocumentId, row: string): Promise<Result<void>>;
    /** Takes a merged row apart, a One value merge in every document: its values are rows again, of the types they had, and the text between them is readable. Refused with `unknown-row`. */
    split(document: DocumentId, row: string): Promise<Result<void>>;
    /** Takes the document past its Auto phase with no run: its first draft starts. Refused with `has-draft`, with `busy-detecting` while Auto runs on it, and with `waiting-for-auto` while it waits for a run. */
    skip(document: DocumentId): Result<void>;
  };
  /**
   * Renames the open project, saved with its next save. The Library's `rename` refuses an open
   * project, whose Session would write over it. Not undone; no document goes back to review.
   */
  readonly project: { rename(name: string): Result<void> };
  /**
   * Restore of an AI's reply to a pseudonymised file, in either mode. Refused with
   * `stand-ins-unreadable` while the table can't be read. Nothing of the reply or the result enters
   * the state or is saved.
   */
  readonly restore: {
    /** `source` with each stand-in the project ever gave replaced by the text it stood for, the ranges of those texts, and their count. */
    text(source: string): Result<Restored>;
    /**
     * The AI's PDF in `bytes` with each stand-in found whole on one line replaced by its text, in the
     * restore worker: the restored file, its pages, how many it restored, and the `id` it stays open
     * under for `page` until `close`. Refused with `encrypted` or `open-failed`, with the reader's
     * sentence, or with `restore-failed`.
     */
    pdf(bytes: Uint8Array): Promise<Result<RestoredPdf>>;
    /** A page of an open restored PDF, drawn at `scale` pixels per point. */
    page(id: RestoredPdf["id"], page: PageIndex, scale: number): Promise<Result<Pixels>>;
    /** Closes a restored PDF; its result is the app's to discard. */
    close(id: RestoredPdf["id"]): void;
  };
  /**
   * Links and Split off, on the table of stand-ins: for the whole project, at once, and not undone.
   * Each changes what new files write, never what a stand-in restores to, and raises the table's
   * revision, so a pseudonymised file kept is out of date. Refused with `stand-ins-unreadable` while
   * the table can't be read.
   */
  readonly standIns: {
    /**
     * Writes every value written with one of `others`, in use or not, with `survivor` from now on.
     * Refused with `stand-in-types-differ` for stand-ins of two types, and with
     * `stand-in-not-linkable` for one never given, one whose own value is linked away, or
     * `survivor` among `others`.
     */
    link(survivor: StandIn, others: readonly StandIn[]): Result<void>;
    /** Writes the value `key` of `type` with its own stand-in again. Refused with `spelling-not-linked` when it has no link. */
    split(type: MarkType, key: string): Result<void>;
  };
  readonly labelling: {
    /** Not undoable. */
    link(document: DocumentId, markId: number, linkId: string): Result<void>;
    exportGroundTruth(document: DocumentId, facts: DocumentFacts): Result<GroundTruth>;
  };
  /** Saves now. Resolves once every change so far is written: true if they all landed. */
  flush(): Promise<boolean>;
  /** Saves every change, then lets the project go and lists the projects again; stays open, with `save-failed`, when the save fails. */
  close(): Promise<Result<void>>;
}

/** A version's file to download: its bytes, and what its check found, as it was made now or as recorded. */
export interface VersionDownload {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly warnings?: CheckReport;
}

/** A version's kept file open to draw: its pages, for one made now what its check found, and for a pseudonymised file the stand-ins it writes, to explain on its pages. */
export interface VersionShown {
  readonly pages: DocumentHandle;
  readonly warnings?: CheckReport;
  readonly standIns?: readonly WrittenStandIn[];
}

/** A restored PDF, open in the restore worker under `id` until it is closed. Held in memory only. */
export interface RestoredPdf {
  readonly id: number;
  readonly pages: DocumentModel;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** How many stand-ins it restored. */
  readonly count: number;
}

/** What a new mark covers: the text of the selection's pieces, from `selectionPieces`, or a drawn box. */
export type TargetInput =
  | { readonly kind: "text"; readonly pieces: readonly TextPieceRange[] }
  | { readonly kind: "box"; readonly page: PageIndex; readonly box: Box };

/** The settings the user edits directly. */
export type SettingsChange = Partial<Pick<Settings, "appearance" | "profile" | "auto" | "kinds" | "ocr">>;

/**
 * The account's allowance of documents, which the app implements and gives the engine
 * (docs/designs/accounts-and-offline.md, section 8). A paid account's is "unlimited" and claims
 * every id; a free account's claim is counted by the server.
 */
export interface AllowancePort {
  /** How many more documents the account may add, as last known. */
  budget(): number | "unlimited";
  /** The ids the account may add, as the server granted them; "unreachable" when no answer came. */
  claim(ids: readonly DocumentId[], allOrNothing: boolean): Promise<readonly DocumentId[] | "unreachable">;
}

/** A file the user chose: the app wraps a browser File, a script a path. */
export interface IncomingFile {
  readonly name: string;
  /** Where it sits in a chosen folder; files are taken in this order. */
  readonly path: string;
  /** Its media type, which may be empty. */
  readonly type: string;
  /** Its size in bytes, when known, so that a text too large to be taken is not read. */
  readonly size?: number;
  /** Called only for a file that may be a document, one at a time, in order. */
  read(): Promise<Uint8Array<ArrayBuffer>>;
}
