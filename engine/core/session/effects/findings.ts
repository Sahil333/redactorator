import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { ReviewStep, RunNotice } from "../../../api/state";
import { stages, type ModelRunRecord, type RunRecord, type Stage } from "../../../model/detection";
import type { PageText } from "../../../model/document";
import type { DetectionErrorCode } from "../../../model/errors";
import { everyPlace, isAll as hasTick, keepingVisible, moreOff, type DroppedReason, type Finding, type FindingChange, type FindingPlace, type Hit, type Join, type KeyedPlace } from "../../../model/findings";
import type { MarkType } from "../../../model/markTypes";
import { joined, phaseOf, type DocumentId } from "../../../model/project";
import { isPageIndex } from "../../../model/geometry";
import { edgePage, movesAt, pageChars } from "../../../model/edges";
import { keyOf, placesFinder } from "../../../model/match";
import { mergeEnds, stretchText } from "../../../model/merges";
import { searchChars, textsByPage } from "../../../model/pageText";
import { resolve, type ResolverInput } from "../../../model/resolver";
import { resolvedAgainst } from "../../../model/settle";
import { readsAt } from "../../../model/textAnchor";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { hitsJson, runJson, stateJson, type FindingsState } from "../../formats/findings";
import { modelHitsJson, modelRunJson, modelRunOf, type EndedModel, type ModelHits } from "../../formats/modelFindings";
import { everyFindingsFile, findingsFiles, modelFindingsFiles, type StoredFindings } from "../../stored/findings";
import type { StoredModelFindings } from "../../stored/modelFindings";
import { recordsIn } from "../../stored/projects";
import { listed, type RowReach } from "../../../model/places";
import type { FindingEdit, ReviewEdits, SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { settledOn } from "../settled";
import { agreedReviews, type OpenFindings, type SearchedText } from "../slices/findings";
import { stepsOf } from "../slices/history";
import type { ReadingSource } from "./readings";

/** What a findings review uses: the Session's state, gate and project's stored page texts, how changes land, and how its files are written. */
interface FindingsHost {
  readonly source: ReadingSource;
  view(): SessionView | undefined;
  allowed(command: "findings" | "reviewHistory" | "dismissNotice", document?: DocumentId, stage?: Stage): Result<SessionView>;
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
  /**
   * A run is about to start on `texts`, the document's stored page texts: the findings an earlier run
   * left open settle, in one change that ends their reviews and the document's undo, and are saved.
   * With none open nothing settles, and undo stays. Refused with `save-failed`, or with
   * `findings-dropped` once those that no longer read in `texts` are dropped with their notice: then
   * no run starts (docs/designs/phased-workbench.md, section 6).
   */
  settleBefore(document: DocumentId, texts: readonly PageText[]): Promise<Result<void>>;
  /** Drops the findings of `stages` of `document`, which no longer read in its text, each with the notice `text-changed`. */
  unreadable(document: DocumentId, stages: readonly Stage[]): void;
  /** A run is starting on `texts`, the document's stored page texts: every stage's stored notice goes, and so do an earlier run's hits and state files. */
  started(document: DocumentId, texts: readonly PageText[]): void;
  /**
   * The pattern stage ended: stores `record`, and opens its findings review on what it found, also
   * when marks cover all of it, or leaves a notice when it found nothing or failed before any page
   * answered.
   */
  ended(document: DocumentId, record: RunRecord, hits: readonly Hit[]): void;
  /**
   * The model stage is starting: writes its hits file, which holds what the pattern stage owns,
   * then resolves once every queued write has landed: true if they all did (T24).
   */
  modelStarting(document: DocumentId, stored: ModelHits): Promise<boolean>;
  /**
   * The model stage read a page: writes its hits file again with what `stored` holds now, and
   * opens its findings review on the pages read so far, once it found something of its own, or adds
   * the page's findings to it, keeping the user's changes (docs/designs/model-stage.md, appendix C,
   * C2).
   */
  modelRead(document: DocumentId, stored: ModelHits): void;
  /**
   * The model stage ended: stores `record`, and opens its findings review on what it found, with
   * the changes the user made while it read, or leaves a notice when it found nothing of its own.
   */
  modelEnded(document: DocumentId, record: ModelRunRecord, stored: EndedModel): void;
  /**
   * Opens each stage's findings review `stored` holds, once `texts` are the document's prepared
   * page texts; or shows its stored notice. A model stage cut off before it ended is ended here,
   * as stopped. An approved document opens none: its files, which a tab that closed too soon left
   * behind, are deleted. One not started, whose first run's draft an earlier build did not save, is
   * given that draft. Runs nothing.
   */
  reopened(document: DocumentId, stored: { readonly patterns: StoredFindings; readonly model: StoredModelFindings }, texts: readonly PageText[]): void;
  /** Resolves again each open findings review whose document's marks `change` changed or placed again. */
  landed(change: SessionChange): void;
  /** The document was prepared again while the Session is open: its open findings stand on `texts` now, or are dropped where they no longer read. */
  prepared(document: DocumentId, texts: readonly PageText[]): void;
  /**
   * The user changed the rows of `keys`, or every row: the findings' part of it, one step of undo,
   * or with `isHalf` the other half of the step that change just made on the rows' marks. Whether
   * there was any finding to change.
   */
  changeRows(document: DocumentId, keys: readonly string[] | "all", change: RowChange, isHalf: boolean): boolean;
  /**
   * The user removed the row `key`: its places leave the open reviews, with every other place of
   * its values, so none comes back before the next run. One step of undo, or with `isHalf` the
   * other half of the step that removing its marks just made. Whether a review was open to change.
   */
  removeRow(document: DocumentId, key: string, isHalf: boolean): boolean;
  /**
   * The values `keys` were just kept visible at the gate, which makes no row: those the open reviews
   * have leave them, in that same step of undo, and the next run lists them again, unticked.
   */
  keptVisible(document: DocumentId, keys: readonly string[]): void;
  /** The removal of a row's marks alone, with no review open, was undone or redone: a review open since follows it. */
  removalStepped(document: DocumentId, key: string, direction: "undo" | "redo"): void;
  /** Undoes, or redoes, the next step of the document's open findings reviews, which has to be there, then resolves and stores each of them again. */
  step(document: DocumentId, direction: "undo" | "redo"): Result<void>;
}

/** What a step of a findings review that changed some places of one finding did to them. */
type PlacesStep = "edges" | "placesTicked" | "placesUnticked";

/** What the user does to a whole row, and to every row for a tick of them all. */
export type RowChange = { readonly ticked: boolean } | { readonly type: MarkType } | { readonly reach: RowReach };

/** The findings' part of `change` as undo and the announcement after it say it, on one row, or with `isAll` on all of them. */
function rowStep(change: RowChange, { key, text }: Finding, isAll: boolean): ReviewStep {
  if ("ticked" in change && isAll) return { kind: "review", change: change.ticked ? "allTicked" : "allUnticked" };
  if ("ticked" in change) return { kind: "review", change: change.ticked ? "ticked" : "unticked", key, text };
  if ("type" in change) return { kind: "review", change: "type", key, text };
  return { kind: "review", change: "reach", reach: change.reach, key, text };
}

const done: Result<void> = { ok: true, value: undefined };
const unknownFinding: Result<never> = { ok: false, error: { code: "unknown-finding" } };
const dropped: Result<never> = { ok: false, error: { code: "findings-dropped" } };
const saveFailed: Result<never> = { ok: false, error: { code: "save-failed" } };

/** The model stage's codes for a model that could not be loaded or used, each with a notice of its own; the others say which pages it did not read. */
const unloaded = new Set<DetectionErrorCode>(["model-missing", "model-damaged", "runtime-failed", "self-test-failed", "detector-not-started", "recognizer-failed"]);

const documentIn = (view: SessionView, document: DocumentId) => joined(view.parts.record.present.project).find(({ id }) => id === document);

/** What the findings of `document` are resolved against, as `view` holds it. */
function againstIn(view: SessionView, document: DocumentId): ReturnType<typeof resolvedAgainst> {
  const { marks = [], visible = [], shown = [], rejected = [] } = documentIn(view, document) ?? {};
  return resolvedAgainst({ marks, visible, shown, rejected }, new Set(view.parts.documents.get(document)?.lost));
}

/** The findings of `review`'s hits in `document` as `view` holds it, with their more places, and `withInner` with those inside a longer value. */
const findingsIn = (view: SessionView, document: DocumentId, review: Pick<OpenFindings, "hits" | "changes" | "owned" | "text">, withInner = false): readonly Finding[] =>
  resolve({ ...review, ...(withInner && { withInner }), ...againstIn(view, document), pages: review.text.chars, others: review.text.others });

/** Whether each of `hits` still reads at its place in `text`. */
function readIn(text: SearchedText, hits: readonly Hit[]): boolean {
  const pages = textsByPage(text.pages);
  return hits.every((hit) => readsAt(pages, hit));
}

const samePlace = (a: FindingPlace, b: FindingPlace): boolean => a.page === b.page && a.start === b.start && a.end === b.end;

/**
 * The change that ticks, or unticks, the places of `finding` that `isAsked` and no other. The
 * unticked ones are listed by place, never by number, so each stays unticked whichever line lists
 * it later (docs/designs/phased-workbench.md, section 3). `finding` has the places a mark covers
 * too, so those come back as they were left once the mark goes. Once every place has one tick, the
 * row's own says so.
 */
function placesChange(finding: Finding, isAsked: (place: FindingPlace) => boolean, ticked: boolean): FindingChange {
  const now = everyPlace(finding).map((each) => (isAsked(each.place) ? { ...each, ticked } : each));
  if (now.every((each) => each.ticked === ticked)) return { ticked, unticked: [] };
  return { ticked: true, unticked: now.flatMap((each) => (each.ticked ? [] : [each.place])) };
}

/** Every place of the value `value` in `text`: once it is removed, what a run still going finds there later is not offered. */
const removedIn = ({ others }: SearchedText, value: string): FindingPlace[] => [...others(value)].flatMap(({ page, start, end }) => (isPageIndex(page) ? [{ page, start, end }] : []));

/**
 * The values that go with the row `key` of `reviews`: its own, and those its places read as with
 * their edges moved, but for one another row has too, whose places stay that row's; `isMarked`
 * tells whether a value has a row of marks.
 */
function valuesOf(reviews: readonly Pick<OpenFindings, "findings">[], key: string, isMarked: (value: string) => boolean): ReadonlySet<string> {
  const values = new Set([key]);
  const others = new Set<string>();
  for (const { findings } of reviews) for (const finding of findings) for (const { span } of everyPlace(finding)) (finding.key === key ? values : others).add(span.key);
  return new Set([...values].filter((value) => value === key || !(others.has(value) || isMarked(value))));
}

/**
 * What removing the row `key`, with the values `values`, changes in `open`: every place of the row,
 * every place in another row that reads as one of those values, and every one the run may still find.
 * Each is recorded under `key`, by which the removal is taken back.
 */
function removals({ changes, findings, text }: Pick<OpenFindings, "changes" | "findings" | "text">, key: string, values: ReadonlySet<string>): ReadonlyMap<string, FindingChange> {
  const next = new Map<string, FindingChange>();
  const remove = (of: string, places: readonly FindingPlace[]) => {
    if (places.length === 0) return;
    const was = next.get(of)?.removed ?? changes.get(of)?.removed ?? [];
    next.set(of, { removed: [...was, ...places.map(({ page, start, end }) => ({ page, start, end, key }))] });
  };
  const inText = [...values].flatMap((value) => removedIn(text, value));
  for (const value of values) remove(value, inText);
  for (const finding of findings) {
    const gone = everyPlace(finding).flatMap(({ place, span }) => (finding.key === key || values.has(span.key) ? [place] : []));
    // A row that reads as one of the values would take the places the removed row leaves.
    if (gone.length > 0) remove(finding.key, [...gone, ...inText]);
  }
  return next;
}

/** The changes of `open` once the row `key` is removed (`removals`). */
const withRemoved = (open: Parameters<typeof removals>[0], key: string, values: ReadonlySet<string>): ReadonlyMap<string, FindingChange> =>
  new Map([...open.changes, ...[...removals(open, key, values)].map(([of, removed]): [string, FindingChange] => [of, { ...open.changes.get(of), ...removed }])]);

/** A row removed, by its key, and the values that went with it. */
interface Removal {
  readonly key: string;
  readonly values: ReadonlySet<string>;
}

/** The changes of `open` once every one of `removed` is, in their order. */
const withEvery = (removed: readonly Removal[], open: Parameters<typeof removals>[0]): ReadonlyMap<string, FindingChange> =>
  removed.reduce((changes, { key, values }) => withRemoved({ ...open, changes }, key, values), open.changes);

/** The changes of `open` once the removal of the row `key` is taken back. */
const withoutRemoved = ({ changes }: Pick<OpenFindings, "changes">, key: string): ReadonlyMap<string, FindingChange> =>
  new Map([...changes].map(([of, change]) => [of, change.removed === undefined ? change : { ...change, removed: change.removed.filter((place) => place.key !== key) }]));

/**
 * Whether a stage found something of its own, marked or not, and so has a findings review
 * (docs/designs/mark-during-review.md, section 2): a hit the pattern stage of its run does not own.
 */
const foundOwn = (review: Pick<ResolverInput, "hits" | "owned">): boolean => resolve({ ...review, pages: new Map(), changes: new Map(), marks: [], rejected: [] }).length > 0;

/** How a stored run ended: as its run record says, or, should that record be another run's, as its pages not searched suggest. */
function endedOf({ hits, record }: StoredFindings & { readonly hits: NonNullable<StoredFindings["hits"]> }): RunRecord["ended"] {
  if (record?.run === hits.run) return record.ended;
  return hits.notSearched.length === 0 ? "finished" : "stopped";
}

/**
 * A document's findings reviews, one per stage, behind the gate: ticking their findings, settling
 * every stage's together before a new run, and dismissing a stored notice. It keeps each review in the reader folder, in its stage's files: the hits once
 * (the model stage's after each page), the state on each change, and the run record of every
 * run; and deletes them in the orders of section 5.
 */
export function findingsOf({ source, allowed, view, dispatch, change, file, flush }: FindingsHost): Session["findings"] & FindingsReview {
  /** Each document's count of edits when `landed` last looked. */
  let counted: SessionView["parts"]["record"]["present"]["edits"] = new Map();
  /** The stored page texts of each document with a run or a findings review. */
  const texts = new Map<DocumentId, SearchedText>();
  /** The rows removed since the last run on each document began, in order, each with its values: a stage whose review opens later leaves them out too. */
  const removedInRun = new Map<DocumentId, readonly Removal[]>();
  /** The changes a stage's review of `document` opens with, as its run goes. */
  const firstChanges = (document: DocumentId, text: SearchedText) => withEvery(removedInRun.get(document) ?? [], { changes: new Map(), findings: [], text });
  const searched = (pages: readonly PageText[]): SearchedText => ({ pages, chars: pageChars(pages), others: placesFinder(pages, searchChars) });
  const filesOf = (document: DocumentId, stage: Stage) => (stage === "patterns" ? findingsFiles : modelFindingsFiles)(recordsIn(source.folder, READER_TAG), document);

  /** Stores the open findings review's state: its run, and the user's changes. */
  function storeState(document: DocumentId, stage: Stage) {
    const open = view()?.parts.findings.present.get(document)?.[stage];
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

  /** Resolves and stores again each of `document`'s open findings reviews of `changed`. */
  function resolveAndStore(document: DocumentId, changed: readonly Stage[]) {
    for (const stage of changed) {
      resolveAgain(document, stage);
      storeState(document, stage);
    }
  }

  /**
   * Applies the user's change to the finding `key` of `document`'s open findings review of
   * `stage`, as one step of the review's undo, then resolves and stores the review again. `made`
   * gives the change and what its step says, "unchanged" when the finding already is as asked,
   * which makes no step, or undefined when the command's input fits no finding. `ticks`: the places
   * it ticks, which are ticked in every other row that reads as the same value there too, or they
   * would stay visible (`agreed`).
   */
  function changing(
    document: DocumentId,
    stage: Stage,
    key: string,
    made: (at: { readonly finding: Finding; readonly open: OpenFindings }) =>
      | { readonly change: FindingChange; readonly step: PlacesStep; readonly join?: string; readonly places?: number; readonly ticks?: readonly KeyedPlace[] }
      | "unchanged"
      | undefined,
  ): Result<void> {
    const at = allowed("findings", document, stage);
    if (!at.ok) return at;
    const reviews = at.value.parts.findings.present.get(document);
    const open = reviews && agreedReviews(reviews)[stage];
    const finding = open?.findings.find((each) => each.key === key);
    const change = open && finding && made({ finding, open });
    if (finding === undefined || change === undefined) return unknownFinding;
    if (change === "unchanged") return done;
    const step: ReviewStep =
      change.step === "edges" ? { kind: "review", change: change.step, key, text: finding.text } : { kind: "review", change: change.step, key, text: finding.text, places: change.places ?? 1 };
    const also = tickedToo(at.value, document, finding, change.ticks ?? []);
    dispatch({ type: "findingChanged", document, changed: [{ stage, keys: [key], change: change.change }, ...also], step, ...(change.join !== undefined && { join: change.join }) });
    resolveAndStore(document, [...new Set([stage, ...also.map((each) => each.stage)])]);
    return done;
  }

  /** The changes that tick `ticks`, places of `finding`, in the document's other rows that read as the same value there and have them unticked. */
  function tickedToo(at: SessionView, document: DocumentId, finding: Finding, ticks: readonly KeyedPlace[]) {
    return openOn(at, document).flatMap(({ stage, review }) =>
      review.findings.flatMap((other) => {
        const places = other.key === finding.key ? [] : keepingVisible(other, ticks);
        if (places.length === 0) return [];
        const whole = uncovered(document, review, other.key) ?? other;
        return [{ stage, keys: [other.key], change: placesChange(whole, (place) => places.some((each) => samePlace(each, place)), true) }];
      }),
    );
  }

  /** What `change` changes in the findings reviews for one finding of a row; nothing where it is as asked already, unless the change of its marks alone made it so (`isHalf`), which a later one could undo. `isAll`: every other finding is changed alike. */
  function rowChanged(at: SessionView, document: DocumentId, { stage, finding }: { readonly stage: Stage; readonly finding: Finding }, change: RowChange, { isAll, isHalf }: { readonly isAll: boolean; readonly isHalf: boolean }): Extract<SessionChange, { readonly type: "findingChanged" }>["changed"] {
    const { key } = finding;
    const asked = (made: FindingEdit) => [{ stage, keys: [key], change: made }];
    // Ticked, it is ticked in every other row that reads as the same value there too.
    const tickedWhole = () => tickedToo(at, document, finding, everyPlace(finding).map(({ span }) => span));
    if ("type" in change) return finding.type === change.type ? [] : asked({ type: change.type });
    if ("ticked" in change) return hasTick(finding, change.ticked) && !isHalf ? [] : [...asked({ ticked: change.ticked, unticked: [] }), ...(change.ticked && !isAll ? tickedWhole() : [])];
    return change.reach === "here" ? asked({ reach: "here" }) : [...asked({ reach: "every", ticked: true, unticked: [] }), ...tickedWhole()];
  }

  /** The finding `key` of `open` as it would be with no mark or visible place in the document, and with its places inside a longer value: those come back once the mark goes, or the longer value is unticked. */
  function uncovered(document: DocumentId, open: Pick<OpenFindings, "hits" | "changes" | "owned" | "text">, key: string): Finding | undefined {
    const now = view();
    if (now === undefined) return undefined;
    return resolve({ ...open, pages: open.text.chars, others: open.text.others, marks: [], rejected: againstIn(now, document).rejected, withInner: true }).find((finding) => finding.key === key);
  }

  /** Runs the resolver on `document`'s open findings review of `stage`. It stays open with no finding left: a mark undone brings its value back. */
  function resolveAgain(document: DocumentId, stage: Stage) {
    const now = view();
    const open = now?.parts.findings.present.get(document)?.[stage];
    if (now === undefined || open === undefined) return;
    dispatch({ type: "findingsResolved", document, stage, findings: findingsIn(now, document, open) });
  }

  /** The document's open findings reviews as the user sees them, in the order of the stages. */
  function openOn(at: SessionView, document: DocumentId): { readonly stage: Stage; readonly review: OpenFindings }[] {
    const open = at.parts.findings.present.get(document);
    const reviews = open && agreedReviews(open);
    return stages.flatMap((stage) => {
      const review = reviews?.[stage];
      return review === undefined ? [] : [{ stage, review }];
    });
  }

  /** `openOn`, with the places inside a longer value, which no row lists while that one is ticked. */
  const wholeOn = (at: SessionView, document: DocumentId): ReturnType<typeof openOn> =>
    openOn(at, document).map(({ stage, review }) => ({ stage, review: { ...review, findings: findingsIn(at, document, review, true) } }));

  /** Drops the reviews of `stages`, whose hits no longer read in the document's text: each leaves the notice `text-changed`. */
  function dropUnreadable(document: DocumentId, stages: readonly Stage[]) {
    dispatch({ type: "findingsClosed", document, stages });
    for (const stage of stages) drop(document, stage, "text-changed");
  }

  /**
   * Opens the model stage's findings review on the pages read so far, or gives it the findings of
   * the page just read, keeping the user's changes; its state file is written as it first opens.
   */
  function showRead(document: DocumentId, stored: ModelHits) {
    const now = view();
    const text = texts.get(document);
    if (now === undefined || text === undefined || now.parts.operation.closing) return;
    const open = now.parts.findings.present.get(document)?.model;
    // A page with no hits adds no finding.
    if (open !== undefined && open.hits.length === stored.hits.length) return;
    const { run } = stored;
    const changes = open?.run === run ? open.changes : firstChanges(document, text);
    const review = { hits: stored.hits, changes, text, owned: stored.owned };
    if (open === undefined) {
      if (!foundOwn(review)) return;
      file(filesOf(document, "model").state, stateJson({ kind: "open", run, changes }));
    }
    dispatch({ type: "findingsOpened", document, stage: "model", run, ...review, notSearched: [], findings: findingsIn(now, document, review) });
  }

  /** Says that a stage's stored review can't be read. Its files stay, as a read that failed may work the next time, until the notice is dismissed or the next run. */
  const sayUnreadable = (document: DocumentId, stage: Stage) => dispatch({ type: "noticeSet", document, stage, notice: { kind: "dropped", reason: "unreadable" } });

  /** Shows a stage's stored notice: a dropped review leaves its state file with no hits file. */
  function storedNotice(document: DocumentId, stage: Stage, state: FindingsState | undefined) {
    if (state?.kind === "dropped") dispatch({ type: "noticeSet", document, stage, notice: { kind: "dropped", reason: state.reason } });
  }

  /**
   * Opens a stage's stored findings review on its hits once each still reads at its place in
   * `text`, or drops it with the `text-changed` notice. A stage that found nothing of its own,
   * as a model stage cut off by a reload may have, gets its notice instead, and its files are deleted.
   */
  function reopenFrom(
    document: DocumentId,
    stage: Stage,
    text: SearchedText,
    stored: Pick<OpenFindings, "run" | "hits" | "notSearched" | "owned"> & { readonly ended: RunRecord["ended"]; readonly state: FindingsState | undefined },
  ) {
    const now = view();
    if (now === undefined) return;
    const { run, hits, state, owned } = stored;
    if (!readIn(text, hits)) {
      drop(document, stage, "text-changed");
      return;
    }
    // A state file of another run is ignored, so unticks never carry into a run the user didn't review.
    const changes = state?.kind === "open" && state.run === run ? state.changes : new Map<string, FindingChange>();
    const review = { hits, changes, text, ...(owned !== undefined && { owned }) };
    if (!foundOwn(review)) {
      forget(document, stage);
      dispatch({ type: "noticeSet", document, stage, notice: { kind: "nothing-found", ended: stored.ended, notSearched: stored.notSearched } });
      return;
    }
    dispatch({ type: "findingsOpened", document, stage, run, ...review, ended: stored.ended, notSearched: stored.notSearched, findings: findingsIn(now, document, review) });
  }

  /** Opens the pattern stage's findings review `stored` holds, or shows its stored notice, or that it can't be read. */
  function reopenPatterns(document: DocumentId, stored: StoredFindings, text: SearchedText) {
    const { hits, state } = stored;
    if (stored.isUnreadable) sayUnreadable(document, "patterns");
    else if (hits === undefined) storedNotice(document, "patterns", state);
    else reopenFrom(document, "patterns", text, { run: hits.run, hits: hits.hits, state, ended: endedOf({ ...stored, hits }), notSearched: hits.notSearched });
  }

  /**
   * The model stage's hits file as it is once ended: one with no ending was cut off by a reload,
   * a crash or a closing Session, and is given the ending "stopped" now, with its run file, so
   * this happens once. Undefined when it read no page: its hits go, and the notice that it was
   * cut off is stored in their place.
   */
  function endedModel(document: DocumentId, hits: ModelHits): EndedModel | undefined {
    const { ended } = hits;
    if (ended !== undefined) return { ...hits, ended };
    const stopped: EndedModel = { ...hits, ended: "stopped" };
    const files = filesOf(document, "model");
    file(files.run, modelRunJson(modelRunOf(stopped)));
    if (stopped.read.length === 0) {
      drop(document, "model", "interrupted");
      return undefined;
    }
    file(files.hits, modelHitsJson(stopped));
    return stopped;
  }

  /** Opens the model stage's findings review `stored` holds, or shows its stored notice. A stage that read no page, such as one that failed while loading, reopens as a failed pattern run does: with nothing. */
  function reopenModel(document: DocumentId, stored: StoredModelFindings, text: SearchedText) {
    const { state } = stored;
    if (stored.isUnreadable) {
      sayUnreadable(document, "model");
      return;
    }
    if (stored.hits === undefined) {
      storedNotice(document, "model", state);
      return;
    }
    const hits = endedModel(document, stored.hits);
    if (hits === undefined) return;
    const { notRead } = modelRunOf(hits);
    reopenFrom(document, "model", text, { run: hits.run, hits: hits.hits, state, ended: hits.ended, notSearched: notRead, owned: hits.owned });
  }

  /** Gives a document whose first run's draft an earlier build did not save that draft, with what the run did (docs/designs/phased-workbench.md, slice 5). */
  function restoreDraft(document: DocumentId, { patterns: { record }, model: { hits } }: Parameters<FindingsReview["reopened"]>[1]) {
    change({ type: "draftStarted", document });
    if (record !== undefined) change({ type: "runEnded", document, stage: "patterns", record });
    if (hits !== undefined) change({ type: "runEnded", document, stage: "model", record: modelRunOf({ ...hits, ended: hits.ended ?? "stopped" }) });
  }

  /** The values that go with the row `key` of the document's open reviews (`valuesOf`). */
  function valuesOfRow(document: DocumentId, key: string): ReadonlySet<string> {
    const now = view();
    const places = now && documentIn(now, document);
    return valuesOf(now === undefined ? [] : wholeOn(now, document).map(({ review }) => review), key, (value) => places !== undefined && listed(places, value));
  }

  /** The removal of a row was undone, or redone: so are its places in each review that opened since, which `stepped`, the changes that step brought back, does not hold. */
  function stepRemoval(document: DocumentId, removal: Removal, direction: "undo" | "redo", stepped: ReviewEdits) {
    const { key, values } = removal;
    const before = removedInRun.get(document) ?? [];
    const last = before.findLastIndex((each) => each.key === key);
    const standing = direction === "redo" ? [...before, removal] : before.filter((_, at) => at !== last);
    removedInRun.set(document, standing);
    const open = view()?.parts.findings.present.get(document);
    const edits: Partial<Record<Stage, ReadonlyMap<string, FindingChange>>> = {};
    for (const stage of stages) {
      const review = open?.[stage];
      if (review === undefined || stepped[stage] !== undefined) continue;
      // An earlier removal of the same value still stands.
      const undone = () => withEvery(standing.filter((each) => each.key === key), { ...review, changes: withoutRemoved(review, key) });
      edits[stage] = direction === "undo" ? undone() : withRemoved(review, key, values);
    }
    if (Object.keys(edits).length === 0) return;
    dispatch({ type: "reviewRestored", document, edits });
    resolveAndStore(document, stages);
  }

  /** Removes the row `key` (`FindingsReview.removeRow`); `join` as in `SessionChange`. */
  function removeRow(document: DocumentId, key: string, { isHalf, join }: { readonly isHalf: boolean; readonly join?: string }): boolean {
    const now = view();
    const open = now === undefined ? [] : wholeOn(now, document);
    const row = open.flatMap(({ review }) => review.findings).find((finding) => finding.key === key);
    if (!isHalf && row === undefined) return false;
    const values = valuesOfRow(document, key);
    removedInRun.set(document, [...(removedInRun.get(document) ?? []), { key, values }]);
    if (open.length === 0) return false;
    const changed = open.flatMap(({ stage, review }) => [...removals(review, key, values)].map(([of, made]) => ({ stage, keys: [of], change: made })));
    dispatch({ type: "findingChanged", document, changed, step: { kind: "review", change: "removed", key, text: row?.text ?? key }, isHalf, ...(join !== undefined && { join }) });
    resolveAndStore(document, stages);
    return true;
  }

  return {
    setPlaces(document, stage, key, places, ticked) {
      return changing(document, stage, key, ({ finding, open }) => {
        const asked = places === "more" ? finding.more : places;
        const held = everyPlace(finding).filter(({ place }) => asked.some((each) => samePlace(each, place)));
        if (asked.length === 0 || held.length !== asked.length) return undefined;
        if (held.every((each) => each.ticked === ticked)) return "unchanged";
        const whole = uncovered(document, open, key) ?? finding;
        const all = places === "more" ? whole.more : places;
        const change = placesChange(whole, (place) => all.some((each) => samePlace(each, place)), ticked);
        return { change, step: ticked ? "placesTicked" : "placesUnticked", places: asked.length, ...(ticked && { ticks: held.map(({ span }) => span) }) };
      });
    },
    setEdges(document, stage, key, place, start, end, nudged) {
      return changing(document, stage, key, ({ finding, open }) => {
        const at = everyPlace(finding)[place];
        const chars = at && open.text.chars.get(at.place.page);
        const moves = chars && movesAt(edgePage(chars), at.place, at.span, start, end);
        if (at === undefined || moves === undefined) return undefined;
        const was = open.changes.get(key);
        const moved: FindingChange = { moves: [...(was?.moves ?? []), ...moves] };
        // The text the edges now take in has other places of its own: they join unticked where the row's more places are.
        const after = moreOff(finding) ? uncovered(document, { ...open, changes: new Map(open.changes).set(key, { ...was, ...moved }) }, key) : undefined;
        const change: FindingChange = after === undefined ? moved : { ...moved, unticked: [...(was?.unticked ?? []), ...after.more.map(({ page, start, end }) => ({ page, start, end }))] };
        const [edge, ...others] = new Set(moves.map((move) => move.edge));
        // The place as found, since a move can bring back an earlier place and so change this one's number.
        const join = nudged && edge !== undefined && others.length === 0 ? JSON.stringify([stage, key, at.place, edge]) : undefined;
        return { change, step: "edges", ...(join !== undefined && { join }) };
      });
    },
    merge(document, stage, picks) {
      const at = allowed("findings", document, stage);
      if (!at.ok) return at;
      const open = at.value.parts.findings.present.get(document)?.[stage];
      const picked = picks.flatMap(({ key, place }) => {
        const finding = open?.findings.find((each) => each.key === key);
        const found = finding?.places[place];
        return finding === undefined || found === undefined ? [] : [{ finding, place: found }];
      });
      const ends = mergeEnds(picked);
      const chars = typeof ends === "string" ? undefined : open?.text.chars.get(ends.first.place.page);
      const distinct = new Set(picks.map(({ key }) => key)).size === picks.length;
      if (open === undefined || typeof ends === "string" || chars === undefined || picked.length !== picks.length || !distinct) return unknownFinding;
      const { first, last } = ends;
      const text = stretchText(chars, first.place.start, last.place.end);
      const key = keyOf(text);
      const joins = open.changes.get(key)?.joins ?? [];
      const join: Join = [first.finding.key, last.finding.key];
      const known = joins.some(([from, to]) => from === join[0] && to === join[1]);
      const change: FindingChange = { joins: known ? joins : [...joins, join], ticked: true, type: first.finding.type, removed: [] };
      dispatch({ type: "findingChanged", document, changed: [{ stage, keys: [key], change }], step: { kind: "review", change: "merged", key, text, first: first.finding.key } });
      resolveAndStore(document, [stage]);
      return { ok: true, value: { key, text } };
    },
    changeRows(document, keys, change, isHalf) {
      const now = view();
      // A tick of them all sets those inside a longer value too, which are listed once that one is unticked.
      const rows = now === undefined ? [] : openOn(now, document).map(({ stage, review }) => ({ stage, findings: keys === "all" ? findingsIn(now, document, review, true) : review.findings.filter(({ key }) => keys.includes(key)) }));
      const [first] = rows.flatMap(({ findings }) => findings);
      if (now === undefined || first === undefined) return false;
      const changed = rows.flatMap(({ stage, findings }) => findings.flatMap((finding) => rowChanged(now, document, { stage, finding }, change, { isAll: keys === "all", isHalf })));
      if (changed.length === 0) return true;
      dispatch({ type: "findingChanged", document, changed, step: rowStep(change, first, keys === "all"), isHalf });
      resolveAndStore(document, [...new Set(changed.map(({ stage }) => stage))]);
      return true;
    },
    keptVisible(document, keys) {
      const listed = new Set(Object.values(view()?.parts.findings.present.get(document) ?? {}).flatMap(({ findings }) => findings.map(({ key }) => key)));
      // Several values answered at once are one step.
      for (const key of keys) if (listed.has(key)) removeRow(document, key, { isHalf: true, join: "kept" });
    },
    removeRow: (document, key, isHalf) => removeRow(document, key, { isHalf }),
    removalStepped: (document, key, direction) => stepRemoval(document, { key, values: valuesOfRow(document, key) }, direction, {}),
    step(document, direction) {
      const at = allowed("reviewHistory", document);
      if (!at.ok) return at;
      const { past, future } = stepsOf(at.value.parts.findings, document);
      const to = (direction === "undo" ? past : future).at(-1);
      const removed = to?.tag.change === "removed" ? { key: to.tag.key, values: valuesOfRow(document, to.tag.key) } : undefined;
      dispatch({ type: direction === "undo" ? "reviewUndo" : "reviewRedo", document });
      resolveAndStore(
        document,
        openOn(at.value, document).map(({ stage }) => stage),
      );
      if (to !== undefined && removed !== undefined) stepRemoval(document, removed, direction, to.snapshot);
      return done;
    },
    dismissNotice(document, stage) {
      const at = allowed("dismissNotice", document, stage);
      if (!at.ok) return at;
      const notice = at.value.parts.detection.get(document)?.notices[stage];
      if (notice === undefined) return done;
      dispatch({ type: "noticeDismissed", document, stage });
      if (notice.kind === "dropped") forget(document, stage);
      return done;
    },
    async settleBefore(document, pages) {
      const now = view();
      const record = now && documentIn(now, document);
      const open = now && record && settledOn(now.parts, record, pages);
      if (open === undefined) {
        if (now?.parts.operation.save !== "failed") return done;
        // Findings settled at an earlier press may still wait for a save that failed: it is tried
        // again first, as a save under way, so that failing again is said again.
        dispatch({ type: "filing" });
        return (await flush()) ? done : saveFailed;
      }
      const { unreadable, ...settled } = open.settled;
      if (unreadable.length > 0) {
        dropUnreadable(document, unreadable);
        return dropped;
      }
      if (Object.values(settled).every((list) => list.length === 0)) {
        dispatch({ type: "findingsClosed", document, stages });
        return done;
      }
      change({ type: "findingsSettled", document, ...settled });
      return (await flush()) ? done : saveFailed;
    },
    unreadable: dropUnreadable,
    started(document, pages) {
      texts.set(document, searched(pages));
      removedInRun.delete(document);
      for (const stage of stages) forget(document, stage);
    },
    ended(document, record, hits) {
      const stage = "patterns";
      const files = filesOf(document, stage);
      file(files.run, runJson(record));
      const now = view();
      const text = texts.get(document);
      // A run the Session's closing stopped loses its hits, as a reload does.
      if (now === undefined || text === undefined || now.parts.operation.closing) return;
      const { run, ended, code, notSearched, pages } = record;
      if (code !== undefined && notSearched.length === pages) {
        dispatch({ type: "noticeSet", document, stage, notice: { kind: "run-failed", code } });
        return;
      }
      if (hits.length === 0) {
        dispatch({ type: "noticeSet", document, stage, notice: { kind: "nothing-found", ended, notSearched } });
        return;
      }
      const changes = firstChanges(document, text);
      const review = { hits, changes, text };
      file(files.hits, hitsJson({ run, notSearched, hits }));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, stage, run, ...review, ended, notSearched, findings: findingsIn(now, document, review) });
    },
    reopened(document, stored, pages) {
      const now = view();
      const record = now && documentIn(now, document);
      if (record === undefined) return;
      if (phaseOf(record) === "approved") {
        const isLeft = [...Object.values(stored.patterns), ...Object.values(stored.model)].some((file) => file !== undefined && file !== false);
        if (isLeft) for (const path of everyFindingsFile(recordsIn(source.folder, READER_TAG), document)) file(path, undefined);
        return;
      }
      const text = searched(pages);
      texts.set(document, text);
      reopenPatterns(document, stored.patterns, text);
      reopenModel(document, stored.model, text);
      if (record.draft === undefined && view()?.parts.findings.present.has(document)) restoreDraft(document, stored);
    },
    prepared(document, pages) {
      const now = view();
      const reviews = now?.parts.findings.present.get(document);
      if (now === undefined || reviews === undefined) return;
      const text = searched(pages);
      texts.set(document, text);
      for (const stage of stages) {
        const open = reviews[stage];
        if (open === undefined) continue;
        if (!readIn(text, open.hits)) {
          dropUnreadable(document, [stage]);
          continue;
        }
        const review = { ...open, text };
        dispatch({ type: "findingsOpened", document, stage, ...review, findings: findingsIn(now, document, review) });
      }
    },
    modelStarting(document, stored) {
      file(filesOf(document, "model").hits, modelHitsJson(stored));
      return flush();
    },
    modelRead(document, stored) {
      file(filesOf(document, "model").hits, modelHitsJson(stored));
      // The worker's next page is asked for after this returns: a fault in showing the rows so far
      // must not stop the stage, whose end opens its review from the hits file (`modelEnded`).
      try {
        showRead(document, stored);
      } catch {
        return;
      }
    },
    modelEnded(document, record, stored) {
      const stage = "model";
      const files = filesOf(document, stage);
      const now = view();
      const text = texts.get(document);
      // A stage the Session's closing stopped keeps its hits file, with no ending: the project's next opening ends it.
      if (now === undefined || text === undefined || now.parts.operation.closing) return;
      file(files.run, modelRunJson(record));
      const { run, ended, code, notRead } = record;
      const open = now.parts.findings.present.get(document)?.[stage];
      const changes = open?.run === run ? open.changes : firstChanges(document, text);
      const review = { hits: stored.hits, changes, text, owned: stored.owned };
      if (!foundOwn(review)) {
        forget(document, stage);
        const failed = stored.read.length === 0 && code !== undefined && unloaded.has(code);
        const notice: RunNotice = failed ? { kind: "run-failed", code } : { kind: "nothing-found", ended, notSearched: notRead };
        dispatch({ type: "noticeSet", document, stage, notice });
        return;
      }
      file(files.hits, modelHitsJson(stored));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, stage, run, ...review, ended, notSearched: notRead, findings: findingsIn(now, document, review) });
    },
    landed(change) {
      const now = view();
      if (now === undefined) return;
      const before = counted;
      counted = now.parts.record.present.edits;
      // A new run sets its own texts as it starts; the reviews keep theirs.
      if (change.type === "findingsSettled" || change.type === "approved" || change.type === "draftDiscarded" || change.type === "documentRemoved") texts.delete(change.document);
      // Marks placed again, and marks lost, change what covers a found value without counting as an edit.
      const placed = change.type === "documentPrepared" || change.type === "reanchored" ? change.document : undefined;
      for (const document of now.parts.findings.present.keys()) {
        if (document === placed || counted.get(document) !== before.get(document)) for (const stage of stages) resolveAgain(document, stage);
      }
    },
  };
}
