import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { stages, type RunRecord, type Stage } from "../../../model/detection";
import type { PageText } from "../../../model/document";
import { findingMarks } from "../../../model/findingMarks";
import type { DroppedReason, Finding, FindingChange, Hit } from "../../../model/findings";
import { isMarkType, type MarkType } from "../../../model/markTypes";
import { markedAgain } from "../../../model/marks";
import type { DocumentId } from "../../../model/project";
import { edgePage, movesAt, pagesHolding } from "../../../model/edges";
import { isPageIndex } from "../../../model/geometry";
import { resolve, type ResolverInput } from "../../../model/resolver";
import { readsAt } from "../../../model/textAnchor";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { hitsJson, runJson, stateJson } from "../../formats/findings";
import { findingsFiles, modelFindingsFiles, type StoredFindings } from "../../stored/findings";
import { recordsIn } from "../../stored/projects";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { reviewOf, type OpenFindings } from "../slices/findings";
import { storedTexts, workerChars, type ReadingSource } from "./readings";
import { pagesOf } from "./reprepare";

/** What a findings review uses: the Session's state, gate and project's stored page texts, how changes land, and how its files are written. */
interface FindingsHost {
  readonly source: ReadingSource;
  view(): SessionView | undefined;
  allowed(command: "findings" | "confirmFindings" | "closeFindings" | "dismissNotice", document?: DocumentId, stage?: Stage): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes `content` to the findings file at `path`, or removes it when undefined, after every write asked for so far. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true if they all landed. */
  flush(): Promise<boolean>;
  /** A type the user typed joins the settings. */
  rememberType(type: MarkType): void;
}

/** The findings review's part that the Session's other effects call: runs that start and end, stored reviews, and records that changed a document's marks. */
export interface FindingsReview {
  /** A run is starting: every stage's stored notice goes, and so does a state file of an earlier run. */
  started(document: DocumentId): void;
  /**
   * The pattern stage ended: stores `record`, and opens its findings review on what it found, or
   * leaves a notice when there is nothing to offer or it failed before any page answered.
   */
  ended(document: DocumentId, record: RunRecord, hits: readonly Hit[], pages: readonly SearchedPage[]): void;
  /** Opens the pattern stage's findings review `stored` holds, once `texts` are the document's prepared page texts; or shows its stored notice. Runs nothing. */
  reopened(document: DocumentId, stored: StoredFindings, texts: readonly PageText[]): void;
  /** Resolves again each open findings review whose document's marks `change` changed from outside the panel. */
  landed(change: SessionChange): void;
  /** Resolves once no confirm is under way. */
  settled(): Promise<unknown>;
}

type Confirmed = Awaited<ReturnType<Session["findings"]["confirm"]>>;

/** A page as the run searched it: its characters, as the detection worker read them. */
type SearchedPage = Parameters<typeof pagesHolding>[1][number];

const done: Result<void> = { ok: true, value: undefined };
const noFindings: Result<never> = { ok: false, error: { code: "no-findings" } };
const unknownFinding: Result<never> = { ok: false, error: { code: "unknown-finding" } };
const dropped: Result<never> = { ok: false, error: { code: "findings-dropped" } };
const closed: Result<never> = { ok: false, error: { code: "session-closed" } };
const confirmFailed: Result<never> = { ok: false, error: { code: "confirm-failed" } };

const documentIn = (view: SessionView, document: DocumentId) => view.parts.record.present.project.documents.find(({ id }) => id === document);

/** The findings of `review`'s hits in `document` as `view` holds it: against its marks that are not lost, and its rejected values. */
function findingsIn(view: SessionView, document: DocumentId, review: Pick<ResolverInput, "hits" | "changes" | "pages">): readonly Finding[] {
  const record = documentIn(view, document);
  const lost = new Set(view.parts.documents.get(document)?.lost);
  const marks = record?.marks.filter(({ id }) => !lost.has(id)) ?? [];
  return resolve({ ...review, marks, rejected: record?.rejected ?? [] });
}

/** The documents whose marks `change` changed from outside a findings review: an approval that spread marks in, and marks placed again. */
function marksChangedBy(change: SessionChange): readonly DocumentId[] {
  switch (change.type) {
    case "approved":
      return change.changedDocuments;
    case "documentPrepared":
    case "reanchored":
      return [change.document];
    default:
      return [];
  }
}

/** How a stored run ended: as its run record says, or, should that record be another run's, as its pages not searched suggest. */
function endedOf({ hits, record }: StoredFindings & { readonly hits: NonNullable<StoredFindings["hits"]> }): RunRecord["ended"] {
  if (record?.run === hits.run) return record.ended;
  return hits.notSearched.length === 0 ? "finished" : "stopped";
}

/**
 * A document's findings reviews, one per stage, behind the gate: ticking their findings,
 * confirming one into marks and rejected values, closing it, and dismissing a stored notice. It
 * keeps each review in the reader folder, in its stage's files: the hits once, the state on each
 * change, and the run record of every run; and deletes them in the orders of section 5.
 */
export function findingsOf({ source, allowed, view, dispatch, change, file, flush, rememberType }: FindingsHost): Session["findings"] & FindingsReview {
  let underWay: Promise<unknown> = Promise.resolve();
  const filesOf = (document: DocumentId, stage: Stage) => (stage === "patterns" ? findingsFiles : modelFindingsFiles)(recordsIn(source.folder, READER_TAG), document);
  const openReview = (now: SessionView | undefined, document: DocumentId, stage: Stage) => (now === undefined ? undefined : reviewOf(now.parts.findings, document, stage));

  /** Stores the open findings review's state: its run, and the user's changes. */
  function storeState(document: DocumentId, stage: Stage) {
    const open = openReview(view(), document, stage);
    if (open !== undefined) file(filesOf(document, stage).state, stateJson({ kind: "open", run: open.run, changes: open.changes }));
  }

  /** Deletes a findings review's files: the hits, then the state, so a crash between leaves a state file no hits file matches, which is ignored. */
  function forget(document: DocumentId, stage: Stage) {
    const files = filesOf(document, stage);
    file(files.hits, undefined);
    file(files.state, undefined);
  }

  /** Drops a findings review: its state file becomes the notice, and its hits go. Nothing is marked. */
  function drop(document: DocumentId, stage: Stage, reason: DroppedReason) {
    const files = filesOf(document, stage);
    file(files.state, stateJson({ kind: "dropped", reason }));
    file(files.hits, undefined);
    dispatch({ type: "noticeSet", document, stage, notice: { kind: "dropped", reason } });
  }

  /**
   * Applies the user's change to the findings `keys` of `document`'s open findings review of
   * `stage`, then resolves and stores the review again. `changeOf` gives the change for the first,
   * or undefined when the command's input fits no finding.
   */
  function changing(
    document: DocumentId,
    stage: Stage,
    keys: readonly string[],
    changeOf: (at: { readonly finding: Finding; readonly open: OpenFindings }) => FindingChange | undefined,
  ): Result<void> {
    const at = allowed("findings", document, stage);
    if (!at.ok) return at;
    const open = reviewOf(at.value.parts.findings, document, stage);
    const finding = open?.findings.find((each) => each.key === keys[0]);
    const change = open && finding && changeOf({ finding, open });
    if (finding === undefined || change === undefined || !keys.every((key) => open?.findings.some((each) => each.key === key))) return unknownFinding;
    dispatch({ type: "findingChanged", document, stage, keys, change });
    resolveAgain(document, stage);
    storeState(document, stage);
    return done;
  }

  /** Runs the resolver on `document`'s open findings review of `stage`; one with no findings left ends by itself. */
  function resolveAgain(document: DocumentId, stage: Stage) {
    const now = view();
    const open = openReview(now, document, stage);
    if (now === undefined || open === undefined) return;
    const findings = findingsIn(now, document, open);
    if (findings.length > 0) {
      dispatch({ type: "findingsResolved", document, stage, findings });
      return;
    }
    dispatch({ type: "findingsClosed", document, stage });
    forget(document, stage);
  }

  /**
   * Confirm's steps 2 to 5 (Technical Plan, section 4), once `findingsApplying` began the
   * operation: tests every hit against the stored page texts, builds one mark per place of each
   * ticked finding, lands them with the rejected values, and once the project is saved deletes
   * the review's files. Every way out ends the operation.
   */
  async function marking(document: DocumentId, stage: Stage): Promise<Confirmed> {
    const before = view();
    const record = before && documentIn(before, document);
    const texts = record === undefined ? noFindings : await storedTexts(source, record);
    const now = view();
    if (now === undefined) return closed;
    const open = openReview(now, document, stage);
    const latest = documentIn(now, document);
    if (!texts.ok || open === undefined || latest === undefined) {
      dispatch({ type: "findingsNotApplied", document, stage });
      if (!texts.ok && texts.error.code === "busy-updating") source.unavailable();
      return texts.ok ? noFindings : texts;
    }
    const pages = pagesOf(texts.value);
    const marks = open.hits.every((hit) => readsAt(pages, hit)) ? findingMarks(pages, open.findings, latest.marks) : undefined;
    if (marks === undefined) {
      dispatch({ type: "findingsNotApplied", document, stage });
      dispatch({ type: "findingsClosed", document, stage });
      drop(document, stage, "text-changed");
      return dropped;
    }
    const lostIds = new Set(now.parts.documents.get(document)?.lost);
    const lost = latest.marks.filter(({ id }) => lostIds.has(id));
    const replaces = [...new Set(marks.flatMap(({ target }) => markedAgain(lost, target)))];
    const rejected = open.findings.flatMap(({ key, ticked }) => (ticked ? [] : [key]));
    const values = open.findings.filter(({ ticked }) => ticked).length;
    change({ type: "findingsApplied", document, stage, run: open.run, values, marks, replaces, rejected });
    // Until the project holds the marks and rejected values, the stored review is what keeps them.
    // A later run may have opened a review of its own on the document while the save was written.
    if ((await flush()) && openReview(view(), document, stage) === undefined) forget(document, stage);
    return { ok: true, value: { values, marks: marks.length } };
  }

  return {
    setTicked(document, stage, key, ticked) {
      return changing(document, stage, [key], () => ({ ticked }));
    },
    setAllTicked(document, stage, ticked) {
      const keys = openReview(view(), document, stage)?.findings.map(({ key }) => key) ?? [];
      return changing(document, stage, keys, () => ({ ticked }));
    },
    choose(document, stage, key, type) {
      const result = changing(document, stage, [key], () => (isMarkType(type) ? { type } : undefined));
      if (result.ok) rememberType(type);
      return result;
    },
    setEdges(document, stage, key, place, start, end) {
      return changing(document, stage, [key], ({ finding, open }) => {
        const found = finding.places[place];
        const span = finding.spans[place];
        const chars = found && open.pages.get(found.page);
        const moves = chars && span && movesAt(edgePage(chars), found, span, start, end);
        return moves === undefined ? undefined : { moves: [...(open.changes.get(key)?.moves ?? []), ...moves] };
      });
    },
    confirm(document, stage) {
      const at = allowed("confirmFindings", document, stage);
      if (!at.ok) return Promise.resolve(at);
      dispatch({ type: "findingsApplying", document, stage });
      const confirmed = marking(document, stage).catch((): Confirmed => {
        // A fault in building the marks ends the operation, with nothing marked and nothing deleted.
        if (view()?.parts.operation.operation === "marking") dispatch({ type: "findingsNotApplied", document, stage });
        return confirmFailed;
      });
      underWay = confirmed;
      return confirmed;
    },
    close(document, stage) {
      const at = allowed("closeFindings", document, stage);
      if (!at.ok) return Promise.resolve(at);
      dispatch({ type: "findingsClosed", document, stage });
      forget(document, stage);
      return Promise.resolve(done);
    },
    dismissNotice(document, stage) {
      const at = allowed("dismissNotice", document, stage);
      if (!at.ok) return at;
      const notice = at.value.parts.detection.get(document)?.notices[stage];
      if (notice === undefined) return done;
      dispatch({ type: "noticeDismissed", document, stage });
      if (notice.kind === "dropped") file(filesOf(document, stage).state, undefined);
      return done;
    },
    settled: () => underWay,
    started(document) {
      for (const stage of stages) file(filesOf(document, stage).state, undefined);
    },
    ended(document, record, hits, searched) {
      const stage = "patterns";
      const files = filesOf(document, stage);
      file(files.run, runJson(record));
      const now = view();
      // A run the Session's closing stopped loses its hits, as a reload does.
      if (now === undefined || now.parts.operation.closing) return;
      const { run, ended, code, notSearched, pages } = record;
      if (code !== undefined && notSearched.length === pages) {
        dispatch({ type: "noticeSet", document, stage, notice: { kind: "run-failed", code } });
        return;
      }
      const changes = new Map<string, FindingChange>();
      const held = pagesHolding(hits, searched);
      const findings = findingsIn(now, document, { hits, changes, pages: held });
      if (findings.length === 0) {
        dispatch({ type: "noticeSet", document, stage, notice: { kind: "nothing-found", ended, notSearched } });
        return;
      }
      file(files.hits, hitsJson({ run, notSearched, hits }));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, stage, run, hits, pages: held, ended, notSearched, changes, findings });
    },
    reopened(document, stored, texts) {
      const stage = "patterns";
      const now = view();
      if (now === undefined) return;
      const { hits, state } = stored;
      if (hits === undefined) {
        if (state?.kind === "dropped") dispatch({ type: "noticeSet", document, stage, notice: { kind: "dropped", reason: state.reason } });
        return;
      }
      const pages = pagesOf(texts);
      if (!hits.hits.every((hit) => readsAt(pages, hit))) {
        drop(document, stage, "text-changed");
        return;
      }
      // A state file of another run is ignored, so unticks never carry into a run the user didn't review.
      const changes = state?.kind === "open" && state.run === hits.run ? state.changes : new Map<string, FindingChange>();
      const searched = texts.flatMap((text, index) => (isPageIndex(index) ? [{ index, chars: workerChars(text) }] : []));
      const review = { hits: hits.hits, changes, pages: pagesHolding(hits.hits, searched) };
      const findings = findingsIn(now, document, review);
      if (findings.length === 0) {
        forget(document, stage);
        return;
      }
      dispatch({ type: "findingsOpened", document, stage, run: hits.run, ...review, ended: endedOf({ ...stored, hits }), notSearched: hits.notSearched, findings });
    },
    landed(change) {
      for (const document of marksChangedBy(change)) for (const stage of stages) resolveAgain(document, stage);
    },
  };
}
