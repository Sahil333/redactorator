import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { RunRecord } from "../../../model/detection";
import type { PageText } from "../../../model/document";
import { findingMarks } from "../../../model/findingMarks";
import type { DroppedReason, Finding, FindingChange, Hit } from "../../../model/findings";
import { markedAgain } from "../../../model/marks";
import type { DocumentId } from "../../../model/project";
import { edgePage, edgeText } from "../../../model/edges";
import { isPageIndex, type PageIndex } from "../../../model/geometry";
import { keyOf } from "../../../model/match";
import { resolve, type ResolverInput } from "../../../model/resolver";
import { readsAt } from "../../../model/textAnchor";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { hitsJson, runJson, stateJson } from "../../formats/findings";
import { findingsFiles, type StoredFindings } from "../../stored/findings";
import { recordsIn } from "../../stored/projects";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { storedTexts, workerChars, type ReadingSource } from "./readings";
import { pagesOf } from "./reprepare";

/** What a findings review uses: the Session's state, gate and project's stored page texts, how changes land, and how its files are written. */
interface FindingsHost {
  readonly source: ReadingSource;
  view(): SessionView | undefined;
  allowed(command: "findings" | "confirmFindings" | "closeFindings" | "dismissNotice", document?: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes `content` to the findings file at `path`, or removes it when undefined, after every write asked for so far. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true if they all landed. */
  flush(): Promise<boolean>;
}

/** The findings review's part that the Session's other effects call: runs that start and end, stored reviews, and records that changed a document's marks. */
export interface FindingsReview {
  /** A run is starting: a stored notice goes, and so does a state file of an earlier run. */
  started(document: DocumentId): void;
  /**
   * Stores `record`, and opens a findings review on what its run found, or leaves a notice when
   * there is nothing to offer or it failed before any page answered.
   */
  ended(document: DocumentId, record: RunRecord, hits: readonly Hit[], pages: readonly SearchedPage[]): void;
  /** Opens the findings review `stored` holds, once `texts` are the document's prepared page texts; or shows its stored notice. Runs nothing. */
  reopened(document: DocumentId, stored: StoredFindings, texts: readonly PageText[]): void;
  /** Resolves again each open findings review whose document's marks `change` changed from outside the panel. */
  landed(change: SessionChange): void;
  /** Resolves once no confirm is under way. */
  settled(): Promise<unknown>;
}

type Confirmed = Awaited<ReturnType<Session["findings"]["confirm"]>>;

/** A page as the run searched it: its characters, as the detection worker read them. */
interface SearchedPage {
  readonly index: PageIndex;
  readonly chars: readonly string[];
}

/** The characters of each page that holds a hit, where a moved edge is searched for. */
const pagesHolding = (hits: readonly Hit[], pages: readonly SearchedPage[]): ReadonlyMap<PageIndex, readonly string[]> => {
  const holding = new Set(hits.map(({ page }) => page));
  return new Map(pages.flatMap(({ index, chars }) => (holding.has(index) ? [[index, chars] as const] : [])));
};

/** The range [start, end) of `chars` without the white space and line ends at either end. */
function trimmed(chars: readonly string[], start: number, end: number): readonly [number, number] {
  const blank = (at: number) => (chars[at] ?? "").trim() === "";
  let from = start;
  let to = end;
  while (from < to && blank(from)) from++;
  while (to > from && blank(to - 1)) to--;
  return [from, to];
}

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
 * A document's findings review, behind the gate: ticking its findings, confirming it into marks and
 * rejected values, closing it, and dismissing a stored notice. It keeps the review in the reader
 * folder: the hits once, the state on each change, and the run record of every run; and deletes
 * them in the orders of section 5. A change to a finding applies to every finding that became one
 * with it, so the row the user sees changes whole.
 */
export function findingsOf({ source, allowed, view, dispatch, change, file, flush }: FindingsHost): Session["findings"] & FindingsReview {
  let underWay: Promise<unknown> = Promise.resolve();
  const filesOf = (document: DocumentId) => findingsFiles(recordsIn(source.folder, READER_TAG), document);

  /** Stores the open findings review's state: its run, and the user's changes. */
  function storeState(document: DocumentId) {
    const open = view()?.parts.findings.get(document);
    if (open !== undefined) file(filesOf(document).state, stateJson({ kind: "open", run: open.run, changes: open.changes }));
  }

  /** Deletes a findings review's files: the hits, then the state, so a crash between leaves a state file no hits file matches, which is ignored. */
  function forget(document: DocumentId) {
    const files = filesOf(document);
    file(files.hits, undefined);
    file(files.state, undefined);
  }

  /** Drops a findings review: its state file becomes the notice, and its hits go. Nothing is marked. */
  function drop(document: DocumentId, reason: DroppedReason) {
    const files = filesOf(document);
    file(files.state, stateJson({ kind: "dropped", reason }));
    file(files.hits, undefined);
    dispatch({ type: "noticeSet", document, notice: { kind: "dropped", reason } });
  }

  /**
   * Applies the user's change to the finding `key` of `document`'s open findings review, and to
   * those that became one with it, then resolves and stores the review again. `changeOf` gives the
   * change, or undefined when the command's input fits no finding.
   */
  function changing(
    document: DocumentId,
    key: string,
    changeOf: (at: { readonly finding: Finding; readonly open: NonNullable<ReturnType<SessionView["parts"]["findings"]["get"]>> }) => FindingChange | undefined,
  ): Result<void> {
    const at = allowed("findings", document);
    if (!at.ok) return at;
    const open = at.value.parts.findings.get(document);
    const finding = open?.findings.find((each) => each.key === key);
    const change = open && finding && changeOf({ finding, open });
    if (finding === undefined || change === undefined) return unknownFinding;
    dispatch({ type: "findingChanged", document, keys: [finding.key, ...finding.joined], change });
    resolveAgain(document);
    storeState(document);
    return done;
  }

  /** Runs the resolver on `document`'s open findings review; one with no findings left ends by itself. */
  function resolveAgain(document: DocumentId) {
    const now = view();
    const open = now?.parts.findings.get(document);
    if (now === undefined || open === undefined) return;
    const findings = findingsIn(now, document, open);
    if (findings.length > 0) {
      dispatch({ type: "findingsResolved", document, findings });
      return;
    }
    dispatch({ type: "findingsClosed", document });
    forget(document);
  }

  /**
   * Confirm's steps 2 to 5 (Technical Plan, section 4), once `findingsApplying` began the
   * operation: tests every hit against the stored page texts, builds one mark per place of each
   * ticked finding, lands them with the rejected values, and once the project is saved deletes
   * the review's files. Every way out ends the operation.
   */
  async function marking(document: DocumentId): Promise<Confirmed> {
    const before = view();
    const record = before && documentIn(before, document);
    const texts = record === undefined ? noFindings : await storedTexts(source, record);
    const now = view();
    if (now === undefined) return closed;
    const open = now.parts.findings.get(document);
    const latest = documentIn(now, document);
    if (!texts.ok || open === undefined || latest === undefined) {
      dispatch({ type: "findingsNotApplied", document });
      if (!texts.ok && texts.error.code === "busy-updating") source.unavailable();
      return texts.ok ? noFindings : texts;
    }
    const pages = pagesOf(texts.value);
    const marks = open.hits.every((hit) => readsAt(pages, hit)) ? findingMarks(pages, open.findings, latest.marks) : undefined;
    if (marks === undefined) {
      dispatch({ type: "findingsNotApplied", document });
      dispatch({ type: "findingsClosed", document });
      drop(document, "text-changed");
      return dropped;
    }
    const lostIds = new Set(now.parts.documents.get(document)?.lost);
    const lost = latest.marks.filter(({ id }) => lostIds.has(id));
    const replaces = [...new Set(marks.flatMap(({ target }) => markedAgain(lost, target)))];
    // An unticked finding rejects every value that became one with it.
    const rejected = open.findings.flatMap(({ key, joined, ticked }) => (ticked ? [] : [key, ...joined]));
    const values = open.findings.filter(({ ticked }) => ticked).length;
    change({ type: "findingsApplied", document, values, marks, replaces, rejected });
    // Until the project holds the marks and rejected values, the stored review is what keeps them.
    // A later run may have opened a review of its own on the document while the save was written.
    if ((await flush()) && view()?.parts.findings.has(document) === false) forget(document);
    return { ok: true, value: { values, marks: marks.length } };
  }

  return {
    setTicked(document, key, ticked) {
      return changing(document, key, () => ({ ticked }));
    },
    choose(document, key, candidate) {
      return changing(document, key, ({ finding }) => {
        const identifier = finding.candidates[candidate]?.identifier;
        return identifier === undefined ? undefined : { candidate: identifier };
      });
    },
    setEdges(document, key, page, start, end) {
      return changing(document, key, ({ finding, open }) => {
        const chars = open.pages.get(page);
        if (chars === undefined || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > chars.length) return undefined;
        const [from, to] = trimmed(chars, start, end);
        const overlaps = finding.places.some((place) => place.page === page && place.start < to && from < place.end);
        const edge = edgeText(edgePage(chars), from, to);
        // An edge with no letter or digit in it would make a value with no key.
        return overlaps && keyOf(edge) !== "" ? { edge } : undefined;
      });
    },
    confirm(document) {
      const at = allowed("confirmFindings", document);
      if (!at.ok) return Promise.resolve(at);
      dispatch({ type: "findingsApplying", document });
      const confirmed = marking(document).catch((): Confirmed => {
        // A fault in building the marks ends the operation, with nothing marked and nothing deleted.
        if (view()?.parts.operation.operation === "marking") dispatch({ type: "findingsNotApplied", document });
        return confirmFailed;
      });
      underWay = confirmed;
      return confirmed;
    },
    close(document) {
      const at = allowed("closeFindings", document);
      if (!at.ok) return Promise.resolve(at);
      dispatch({ type: "findingsClosed", document });
      forget(document);
      return Promise.resolve(done);
    },
    dismissNotice(document) {
      const at = allowed("dismissNotice", document);
      if (!at.ok) return at;
      const notice = at.value.parts.detection.get(document)?.notice;
      if (notice === undefined) return done;
      dispatch({ type: "noticeDismissed", document });
      if (notice.kind === "dropped") file(filesOf(document).state, undefined);
      return done;
    },
    settled: () => underWay,
    started(document) {
      file(filesOf(document).state, undefined);
    },
    ended(document, record, hits, searched) {
      const files = filesOf(document);
      file(files.run, runJson(record));
      const now = view();
      // A run the Session's closing stopped loses its hits, as a reload does.
      if (now === undefined || now.parts.operation.closing) return;
      const { run, ended, code, notSearched, pages } = record;
      if (code !== undefined && notSearched.length === pages) {
        dispatch({ type: "noticeSet", document, notice: { kind: "run-failed", code } });
        return;
      }
      const changes = new Map<string, FindingChange>();
      const held = pagesHolding(hits, searched);
      const findings = findingsIn(now, document, { hits, changes, pages: held });
      if (findings.length === 0) {
        dispatch({ type: "noticeSet", document, notice: { kind: "nothing-found", ended, notSearched } });
        return;
      }
      file(files.hits, hitsJson({ run, notSearched, hits }));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, run, hits, pages: held, ended, notSearched, changes, findings });
    },
    reopened(document, stored, texts) {
      const now = view();
      if (now === undefined) return;
      const { hits, state } = stored;
      if (hits === undefined) {
        if (state?.kind === "dropped") dispatch({ type: "noticeSet", document, notice: { kind: "dropped", reason: state.reason } });
        return;
      }
      const pages = pagesOf(texts);
      if (!hits.hits.every((hit) => readsAt(pages, hit))) {
        drop(document, "text-changed");
        return;
      }
      // A state file of another run is ignored, so unticks never carry into a run the user didn't review.
      const changes = state?.kind === "open" && state.run === hits.run ? state.changes : new Map<string, FindingChange>();
      const searched = texts.flatMap((text, index) => (isPageIndex(index) ? [{ index, chars: workerChars(text) }] : []));
      const review = { hits: hits.hits, changes, pages: pagesHolding(hits.hits, searched) };
      const findings = findingsIn(now, document, review);
      if (findings.length === 0) {
        forget(document);
        return;
      }
      dispatch({ type: "findingsOpened", document, run: hits.run, ...review, ended: endedOf({ ...stored, hits }), notSearched: hits.notSearched, findings });
    },
    landed(change) {
      for (const document of marksChangedBy(change)) resolveAgain(document);
    },
  };
}
