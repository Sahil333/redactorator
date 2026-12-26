import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { ReviewStep, RunNotice } from "../../../api/state";
import { stages, type ModelRunRecord, type RunRecord, type Stage } from "../../../model/detection";
import type { PageText } from "../../../model/document";
import type { DetectionErrorCode } from "../../../model/errors";
import { everyPlace, isAll, keepingVisible, moreOff, type DroppedReason, type Finding, type FindingChange, type FindingPlace, type Hit, type Join, type KeyedPlace } from "../../../model/findings";
import { isMarkType, type MarkType } from "../../../model/markTypes";
import { joined, type DocumentId } from "../../../model/project";
import { edgePage, movesAt, pagesHolding, searchedPages } from "../../../model/edges";
import { keyOf, placesFinder, type KeyPlaces } from "../../../model/match";
import { mergeEnds, stretchText } from "../../../model/merges";
import { searchChars, textsByPage } from "../../../model/pageText";
import { resolve, type ResolverInput } from "../../../model/resolver";
import { askedHere, resolvedAgainst, settle } from "../../../model/settle";
import { readsAt } from "../../../model/textAnchor";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { hitsJson, runJson, stateJson, type FindingsState } from "../../formats/findings";
import { modelHitsJson, modelRunJson, modelRunOf, type EndedModel, type ModelHits } from "../../formats/modelFindings";
import { findingsFiles, modelFindingsFiles, type StoredFindings } from "../../stored/findings";
import type { StoredModelFindings } from "../../stored/modelFindings";
import { recordsIn } from "../../stored/projects";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { agreedReviews, type OpenFindings } from "../slices/findings";
import { storedTexts, type ReadingSource } from "./readings";

/** What a findings review uses: the Session's state, gate and project's stored page texts, how changes land, and how its files are written. */
interface FindingsHost {
  readonly source: ReadingSource;
  view(): SessionView | undefined;
  allowed(command: "findings" | "reviewHistory" | "confirmFindings" | "closeFindings" | "dismissNotice", document?: DocumentId, stage?: Stage): Result<SessionView>;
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
  /** A run is starting on `texts`, the document's stored page texts: every stage's stored notice goes, and so does a state file of an earlier run. */
  started(document: DocumentId, texts: readonly PageText[]): void;
  /**
   * The pattern stage ended: stores `record`, and opens its findings review on what it found, also
   * when marks cover all of it, or leaves a notice when it found nothing or failed before any page
   * answered.
   */
  ended(document: DocumentId, record: RunRecord, hits: readonly Hit[], pages: readonly SearchedPage[]): void;
  /**
   * The model stage is starting: writes its hits file, which holds what the pattern stage owns,
   * then resolves once every queued write has landed: true if they all did (T24).
   */
  modelStarting(document: DocumentId, stored: ModelHits): Promise<boolean>;
  /**
   * The model stage read a page: writes its hits file again with what `stored` holds now, and
   * opens its findings review on the pages read so far, once it found something of its own, or adds
   * the page's findings to it, keeping the user's changes (docs/designs/model-stage.md, appendix C,
   * C2). `searched`: the run's pages.
   */
  modelRead(document: DocumentId, stored: ModelHits, searched: readonly SearchedPage[]): void;
  /**
   * The model stage ended: stores `record`, and opens its findings review on what it found, with
   * the changes the user made while it read, or leaves a notice when it found nothing of its own.
   */
  modelEnded(document: DocumentId, record: ModelRunRecord, stored: EndedModel, pages: readonly SearchedPage[]): void;
  /**
   * Opens each stage's findings review `stored` holds, once `texts` are the document's prepared
   * page texts; or shows its stored notice. A model stage cut off before it ended is ended here,
   * as stopped. Runs nothing.
   */
  reopened(document: DocumentId, stored: { readonly patterns: StoredFindings; readonly model: StoredModelFindings }, texts: readonly PageText[]): void;
  /** Resolves again each open findings review whose document's marks `change` changed or placed again. */
  landed(change: SessionChange): void;
  /** Resolves once no confirm is under way. */
  settled(): Promise<unknown>;
  /** Undoes, or redoes, the next step of the document's open findings reviews, which has to be there, then resolves and stores each of them again. */
  step(document: DocumentId, direction: "undo" | "redo"): Result<void>;
}

/** A step of a findings review that changed one finding. */
type KeyStep = Extract<ReviewStep, { readonly change: "ticked" | "unticked" | "type" | "edges" | "placesTicked" | "placesUnticked" }>;

type Confirmed = Awaited<ReturnType<Session["findings"]["confirm"]>>;

/** A page as the run searched it: its characters, as the detection worker read them. */
type SearchedPage = Parameters<typeof pagesHolding>[1][number];

const done: Result<void> = { ok: true, value: undefined };
const noFindings: Result<never> = { ok: false, error: { code: "no-findings" } };
const unknownFinding: Result<never> = { ok: false, error: { code: "unknown-finding" } };
const dropped: Result<never> = { ok: false, error: { code: "findings-dropped" } };
const closed: Result<never> = { ok: false, error: { code: "session-closed" } };
const confirmFailed: Result<never> = { ok: false, error: { code: "confirm-failed" } };

/** The model stage's codes for a model that could not be loaded or used, each with a notice of its own; the others say which pages it did not read. */
const unloaded = new Set<DetectionErrorCode>(["model-missing", "model-damaged", "runtime-failed", "self-test-failed", "detector-not-started", "recognizer-failed"]);

const documentIn = (view: SessionView, document: DocumentId) => joined(view.parts.record.present.project).find(({ id }) => id === document);

/** What the findings of `document` are resolved against, as `view` holds it. */
function againstIn(view: SessionView, document: DocumentId): ReturnType<typeof resolvedAgainst> {
  const { marks = [], visible = [], rejected = [] } = documentIn(view, document) ?? {};
  return resolvedAgainst({ marks, visible, rejected }, new Set(view.parts.documents.get(document)?.lost));
}

/** The findings of `review`'s hits in `document` as `view` holds it, with their more places, found by `others`. */
const findingsIn = (view: SessionView, document: DocumentId, review: Pick<ResolverInput, "hits" | "changes" | "pages" | "owned">, others: KeyPlaces | undefined): readonly Finding[] =>
  resolve({ ...review, ...againstIn(view, document), ...(others !== undefined && { others }) });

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
 * A document's findings reviews, one per stage, behind the gate: ticking their findings,
 * confirming every stage's together into marks and rejected values, closing them, and dismissing
 * a stored notice. It keeps each review in the reader folder, in its stage's files: the hits once
 * (the model stage's after each page), the state on each change, and the run record of every
 * run; and deletes them in the orders of section 5.
 */
export function findingsOf({ source, allowed, view, dispatch, change, file, flush, rememberType }: FindingsHost): Session["findings"] & FindingsReview {
  let underWay: Promise<unknown> = Promise.resolve();
  /** Each document's count of edits when `landed` last looked. */
  let counted: SessionView["parts"]["record"]["present"]["edits"] = new Map();
  /** Where each value stands in each document with a findings review, searched in its stored page texts as each value first needs it. */
  const finders = new Map<DocumentId, KeyPlaces>();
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
      | { readonly change: FindingChange; readonly step: KeyStep["change"]; readonly join?: string; readonly places?: number; readonly ticks?: readonly KeyedPlace[] }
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
    const step: KeyStep =
      change.step === "placesTicked" || change.step === "placesUnticked"
        ? { kind: "review", change: change.step, key, text: finding.text, places: change.places ?? 1 }
        : { kind: "review", change: change.step, key, text: finding.text };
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

  /** The finding `key` of `open` as it would be with no mark or visible place in the document: those a mark covers now come back once it goes. */
  function uncovered(document: DocumentId, open: Pick<OpenFindings, "hits" | "changes" | "pages" | "owned">, key: string): Finding | undefined {
    const now = view();
    const others = finders.get(document);
    if (now === undefined) return undefined;
    return resolve({ ...open, marks: [], rejected: againstIn(now, document).rejected, ...(others && { others }) }).find((finding) => finding.key === key);
  }

  /** Runs the resolver on `document`'s open findings review of `stage`. It stays open with no finding left: a mark removed brings its value back. */
  function resolveAgain(document: DocumentId, stage: Stage) {
    const now = view();
    const open = now?.parts.findings.present.get(document)?.[stage];
    if (now === undefined || open === undefined) return;
    dispatch({ type: "findingsResolved", document, stage, findings: findingsIn(now, document, open, finders.get(document)) });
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

  /**
   * Confirm's steps 2 to 5 (Technical Plan, section 4), once `findingsApplying` began the
   * operation, for every open review of the document in one change: settles them on the stored
   * page texts (`settle`), every place by its tick, lands the marks and visible places with the
   * rejected values, which ends every review, and once the project is saved deletes the reviews'
   * files. A review whose hits no longer read is dropped, as its own Accept dropped it. Every way
   * out ends the operation, and nothing is ended or dropped before the change that ends them all.
   */
  async function marking(document: DocumentId): Promise<Confirmed> {
    const before = view();
    const record = before && documentIn(before, document);
    const texts = record === undefined ? noFindings : await storedTexts(source, record);
    const now = view();
    if (now === undefined) return closed;
    const open = openOn(now, document);
    const latest = documentIn(now, document);
    if (!texts.ok || open.length === 0 || latest === undefined) {
      dispatch({ type: "findingsNotApplied", document });
      if (!texts.ok && texts.error.code === "busy-updating") source.unavailable();
      return texts.ok ? noFindings : texts;
    }
    const { marks, visible, replaces, accepted, rejected, unreadable } = settle({
      texts: texts.value,
      stages: open.map(({ stage, review }) => ({ stage, ...review })),
      marks: latest.marks,
      visible: latest.visible,
      rejected: latest.rejected,
      lost: new Set(now.parts.documents.get(document)?.lost),
      asked: askedHere(now.parts.record.present.project, latest),
    });
    const ended = open.map(({ stage }) => stage);
    const read = open.filter(({ stage }) => !unreadable.includes(stage));
    const [first] = read;
    if (first === undefined) return noneReads(document, ended);
    change({ type: "findingsApplied", document, stages: ended, run: first.review.run, marks, visible, replaces, accepted, rejected });
    for (const stage of unreadable) drop(document, stage, "text-changed");
    await forgetOnceSaved(
      document,
      read.map(({ stage }) => stage),
    );
    return { ok: true, value: { values: accepted.length, marks: marks.length } };
  }

  /** Ends a confirm none of whose reviews still reads: nothing is marked, and every review is dropped with the notice `text-changed`. */
  function noneReads(document: DocumentId, stages: readonly Stage[]): Confirmed {
    dispatch({ type: "findingsNotApplied", document });
    dispatch({ type: "findingsClosed", document, stages });
    for (const stage of stages) drop(document, stage, "text-changed");
    return dropped;
  }

  /**
   * Deletes the files of the confirmed reviews of `stages` once the project that holds their marks
   * and rejected values is saved: until then, the stored reviews are what keep them. A later run
   * may have opened a review of its own on the document while the save was written.
   */
  async function forgetOnceSaved(document: DocumentId, stages: readonly Stage[]) {
    const saved = await flush();
    const after = view();
    if (!saved || after === undefined) return;
    for (const stage of stages) if (after.parts.findings.present.get(document)?.[stage] === undefined) forget(document, stage);
  }

  /**
   * Opens the model stage's findings review on the pages read so far, or gives it the findings of
   * the page just read, keeping the user's changes; its state file is written as it first opens.
   */
  function showRead(document: DocumentId, stored: ModelHits, searched: readonly SearchedPage[]) {
    const now = view();
    if (now === undefined || now.parts.operation.closing) return;
    const open = now.parts.findings.present.get(document)?.model;
    // A page with no hits adds no finding.
    if (open !== undefined && open.hits.length === stored.hits.length) return;
    const { run } = stored;
    const changes = open?.run === run ? open.changes : new Map<string, FindingChange>();
    const review = { hits: stored.hits, changes, pages: pagesHolding(stored.hits, searched), owned: stored.owned };
    if (open === undefined) {
      if (!foundOwn(review)) return;
      file(filesOf(document, "model").state, stateJson({ kind: "open", run, changes }));
    }
    dispatch({ type: "findingsOpened", document, stage: "model", run, ...review, notSearched: [], findings: findingsIn(now, document, review, finders.get(document)) });
  }

  /** Shows a stage's stored notice: a dropped review leaves its state file with no hits file. */
  function storedNotice(document: DocumentId, stage: Stage, state: FindingsState | undefined) {
    if (state?.kind === "dropped") dispatch({ type: "noticeSet", document, stage, notice: { kind: "dropped", reason: state.reason } });
  }

  /**
   * Opens a stage's stored findings review on its hits once each still reads at its place in
   * `texts`, or drops it with the `text-changed` notice. A stage that found nothing of its own,
   * as a model stage cut off by a reload may have, gets its notice instead, and its files are deleted.
   */
  function reopenFrom(
    document: DocumentId,
    stage: Stage,
    texts: readonly PageText[],
    stored: Pick<OpenFindings, "run" | "hits" | "notSearched" | "owned"> & { readonly ended: RunRecord["ended"]; readonly state: FindingsState | undefined },
  ) {
    const now = view();
    if (now === undefined) return;
    const { run, hits, state, owned } = stored;
    const pages = textsByPage(texts);
    if (!hits.every((hit) => readsAt(pages, hit))) {
      drop(document, stage, "text-changed");
      return;
    }
    // A state file of another run is ignored, so unticks never carry into a run the user didn't review.
    const changes = state?.kind === "open" && state.run === run ? state.changes : new Map<string, FindingChange>();
    const review = { hits, changes, pages: pagesHolding(hits, searchedPages(texts)), ...(owned !== undefined && { owned }) };
    if (!foundOwn(review)) {
      forget(document, stage);
      dispatch({ type: "noticeSet", document, stage, notice: { kind: "nothing-found", ended: stored.ended, notSearched: stored.notSearched } });
      return;
    }
    dispatch({ type: "findingsOpened", document, stage, run, ...review, ended: stored.ended, notSearched: stored.notSearched, findings: findingsIn(now, document, review, finders.get(document)) });
  }

  /** Opens the pattern stage's findings review `stored` holds, or shows its stored notice. */
  function reopenPatterns(document: DocumentId, stored: StoredFindings, texts: readonly PageText[]) {
    const { hits, state } = stored;
    if (hits === undefined) storedNotice(document, "patterns", state);
    else reopenFrom(document, "patterns", texts, { run: hits.run, hits: hits.hits, state, ended: endedOf({ ...stored, hits }), notSearched: hits.notSearched });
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
  function reopenModel(document: DocumentId, stored: StoredModelFindings, texts: readonly PageText[]) {
    const { state } = stored;
    if (stored.hits === undefined) {
      storedNotice(document, "model", state);
      return;
    }
    const hits = endedModel(document, stored.hits);
    if (hits === undefined) return;
    const { notRead } = modelRunOf(hits);
    reopenFrom(document, "model", texts, { run: hits.run, hits: hits.hits, state, ended: hits.ended, notSearched: notRead, owned: hits.owned });
  }

  return {
    setTicked(document, stage, key, ticked) {
      return changing(document, stage, key, ({ finding }) => (isAll(finding, ticked) ? "unchanged" : { change: { ticked, unticked: [] }, step: ticked ? "ticked" : "unticked", ...(ticked && { ticks: everyPlace(finding).map(({ span }) => span) }) }));
    },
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
    setAllTicked(document, ticked) {
      const now = view();
      const at = allowed("findings", document, now && openOn(now, document)[0]?.stage);
      if (!at.ok) return at;
      const open = openOn(at.value, document);
      if (open.every(({ review }) => review.findings.every((finding) => isAll(finding, ticked)))) return done;
      const changed = open.map(({ stage, review }) => ({ stage, keys: review.findings.map(({ key }) => key), change: { ticked, unticked: [] } }));
      dispatch({ type: "findingChanged", document, changed, step: { kind: "review", change: ticked ? "allTicked" : "allUnticked" } });
      resolveAndStore(
        document,
        open.map(({ stage }) => stage),
      );
      return done;
    },
    choose(document, stage, key, type) {
      const result = changing(document, stage, key, ({ finding }) => {
        if (!isMarkType(type)) return undefined;
        return finding.type === type ? "unchanged" : { change: { type }, step: "type" };
      });
      if (result.ok) rememberType(type);
      return result;
    },
    setEdges(document, stage, key, place, start, end, nudged) {
      return changing(document, stage, key, ({ finding, open }) => {
        const found = finding.places[place];
        const span = finding.spans[place];
        const chars = found && open.pages.get(found.page);
        const moves = chars && span && movesAt(edgePage(chars), found, span, start, end);
        if (moves === undefined) return undefined;
        const was = open.changes.get(key);
        const moved: FindingChange = { moves: [...(was?.moves ?? []), ...moves] };
        // The text the edges now take in has other places of its own: they join unticked where the row's more places are.
        const after = moreOff(finding) ? uncovered(document, { ...open, changes: new Map(open.changes).set(key, { ...was, ...moved }) }, key) : undefined;
        const change: FindingChange = after === undefined ? moved : { ...moved, unticked: [...(was?.unticked ?? []), ...after.more.map(({ page, start, end }) => ({ page, start, end }))] };
        const [edge, ...others] = new Set(moves.map((move) => move.edge));
        // The place as found, since a move can bring back an earlier place and so change this one's number.
        const join = nudged && edge !== undefined && others.length === 0 ? JSON.stringify([stage, key, found, edge]) : undefined;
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
      const chars = typeof ends === "string" ? undefined : open?.pages.get(ends.first.place.page);
      const distinct = new Set(picks.map(({ key }) => key)).size === picks.length;
      if (open === undefined || typeof ends === "string" || chars === undefined || picked.length !== picks.length || !distinct) return unknownFinding;
      const { first, last } = ends;
      const text = stretchText(chars, first.place.start, last.place.end);
      const key = keyOf(text);
      const joins = open.changes.get(key)?.joins ?? [];
      const join: Join = [first.finding.key, last.finding.key];
      const known = joins.some(([from, to]) => from === join[0] && to === join[1]);
      const change: FindingChange = { joins: known ? joins : [...joins, join], ticked: true, type: first.finding.type };
      dispatch({ type: "findingChanged", document, changed: [{ stage, keys: [key], change }], step: { kind: "review", change: "merged", key, text, first: first.finding.key } });
      resolveAndStore(document, [stage]);
      return { ok: true, value: { key, text } };
    },
    step(document, direction) {
      const at = allowed("reviewHistory", document);
      if (!at.ok) return at;
      dispatch({ type: direction === "undo" ? "reviewUndo" : "reviewRedo", document });
      resolveAndStore(
        document,
        openOn(at.value, document).map(({ stage }) => stage),
      );
      return done;
    },
    confirm(document) {
      const at = allowed("confirmFindings", document);
      if (!at.ok) return Promise.resolve(at);
      dispatch({ type: "findingsApplying", document });
      const confirmed = marking(document).catch((): Confirmed => {
        // A fault in building the marks ends the operation, with nothing marked, no review ended and nothing deleted.
        if (view()?.parts.operation.operation === "marking") dispatch({ type: "findingsNotApplied", document });
        return confirmFailed;
      });
      underWay = confirmed;
      return confirmed;
    },
    close(document) {
      const at = allowed("closeFindings", document);
      if (!at.ok) return Promise.resolve(at);
      const open = openOn(at.value, document).map(({ stage }) => stage);
      dispatch({ type: "findingsClosed", document, stages: open });
      for (const stage of open) forget(document, stage);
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
    started(document, texts) {
      finders.set(document, placesFinder(texts, searchChars));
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
      if (hits.length === 0) {
        dispatch({ type: "noticeSet", document, stage, notice: { kind: "nothing-found", ended, notSearched } });
        return;
      }
      const changes = new Map<string, FindingChange>();
      const review = { hits, changes, pages: pagesHolding(hits, searched) };
      file(files.hits, hitsJson({ run, notSearched, hits }));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, stage, run, ...review, ended, notSearched, findings: findingsIn(now, document, review, finders.get(document)) });
    },
    reopened(document, stored, texts) {
      if (view() === undefined) return;
      finders.set(document, placesFinder(texts, searchChars));
      reopenPatterns(document, stored.patterns, texts);
      reopenModel(document, stored.model, texts);
    },
    modelStarting(document, stored) {
      file(filesOf(document, "model").hits, modelHitsJson(stored));
      return flush();
    },
    modelRead(document, stored, searched) {
      file(filesOf(document, "model").hits, modelHitsJson(stored));
      // The worker's next page is asked for after this returns: a fault in showing the rows so far
      // must not stop the stage, whose end opens its review from the hits file (`modelEnded`).
      try {
        showRead(document, stored, searched);
      } catch {
        return;
      }
    },
    modelEnded(document, record, stored, searched) {
      const stage = "model";
      const files = filesOf(document, stage);
      const now = view();
      // A stage the Session's closing stopped keeps its hits file, with no ending: the project's next opening ends it.
      if (now === undefined || now.parts.operation.closing) return;
      file(files.run, modelRunJson(record));
      const { run, ended, code, notRead } = record;
      const open = now.parts.findings.present.get(document)?.[stage];
      const changes = open?.run === run ? open.changes : new Map<string, FindingChange>();
      const review = { hits: stored.hits, changes, pages: pagesHolding(stored.hits, searched), owned: stored.owned };
      if (!foundOwn(review)) {
        forget(document, stage);
        const failed = stored.read.length === 0 && code !== undefined && unloaded.has(code);
        const notice: RunNotice = failed ? { kind: "run-failed", code } : { kind: "nothing-found", ended, notSearched: notRead };
        dispatch({ type: "noticeSet", document, stage, notice });
        return;
      }
      file(files.hits, modelHitsJson(stored));
      file(files.state, stateJson({ kind: "open", run, changes }));
      dispatch({ type: "findingsOpened", document, stage, run, ...review, ended, notSearched: notRead, findings: findingsIn(now, document, review, finders.get(document)) });
    },
    landed(change) {
      const now = view();
      if (now === undefined) return;
      const before = counted;
      counted = now.parts.record.present.edits;
      if (change.type === "findingsApplied" || change.type === "findingsClosed" || change.type === "documentRemoved") finders.delete(change.document);
      // Marks placed again, and marks lost, change what covers a found value without counting as an edit.
      const placed = change.type === "documentPrepared" || change.type === "reanchored" ? change.document : undefined;
      for (const document of now.parts.findings.present.keys()) {
        if (document === placed || counted.get(document) !== before.get(document)) for (const stage of stages) resolveAgain(document, stage);
      }
    },
  };
}
