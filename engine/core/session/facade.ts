import type { Result } from "../../api/errors";
import type { AllowancePort, IncomingFile, Session, TargetInput } from "../../api/facade";
import type { DocumentHandle, EngineState, WaitingFile } from "../../api/state";
import { groundTruth } from "../../model/groundTruth";
import { itemKey, markedAgain, rowKey, type Mark, type MarkSource, type MarkTarget } from "../../model/marks";
import { hiddenAt, listed, nextPlaceId, rowSource, sectionOf, withHidden, type Places, type RowReach } from "../../model/places";
import { keyOf } from "../../model/match";
import { customTypeName, type MarkType } from "../../model/markTypes";
import type { PageText } from "../../model/document";
import { stages, type Stage } from "../../model/detection";
import { removedRows } from "../../model/removals";
import { stageSources } from "../../model/settle";
import { everyDocument, pending, type DocumentId, type HeldFile, type Project, type Settings } from "../../model/project";
import type { StandInTable } from "../../model/standIns";
import { selectedTarget, textTarget, type TextPieceRange, type Texts } from "../../model/selection";
import type { Store } from "../../storage/store";
import type { DetectionClient } from "../detect-client/client";
import type { ModelClient } from "../detect-client/modelClient";
import type { Intake, OpenedFile, OpenedIntake } from "../intake";
import type { PdfClient } from "../pdf-client/client";
import type { OcrClient } from "../ocr-client/client";
import type { ImageCodec, LoadRuler, LockHold } from "../ports";
import type { RestoreClient } from "../restore-client/client";
import type { SessionChange } from "./changes";
import { adderOf } from "./effects/add";
import { applyOutput } from "./effects/apply";
import { detectionOf } from "./effects/detect";
import { findingsOf } from "./effects/findings";
import { ocrQueueOf } from "./effects/ocrQueue";
import { staleHandle, viewerOf } from "./effects/open";
import { approvalOf } from "./effects/plan";
import { versionsOf } from "./effects/versions";
import { waitingRemoverOf } from "./effects/waiting";
import { choicesCommandsOf, projectOf } from "./effects/record";
import { searcherOf } from "./effects/proposals";
import { removerOf } from "./effects/remove";
import { restoreOf } from "./effects/restore";
import { linkingOf } from "./effects/standIns";
import { acrossOf, readKeptStandIns } from "./effects/acrossFiles";
import { anchorDocument, preparedFilesOf, updaterOf } from "./effects/reprepare";
import { saver } from "./effects/save";
import { rowsOf } from "./effects/rows";
import { removalsOf } from "./effects/removals";
import { shapeOf } from "./effects/shape";
import { foundRows } from "./slices/findings";
import { spreaderOf } from "./effects/spreadHere";
import { readFindings, type StoredFindings } from "../stored/findings";
import { readModelFindings, type StoredModelFindings } from "../stored/modelFindings";
import { recordsIn } from "../stored/projects";
import { READER_TAG } from "../../pdf-protocol/messages";
import { gate, type SessionView } from "./gate";
import { nextStep, validOutput } from "./selectors";
import { firstParts, type SessionParts } from "./slices";

/** The open Session, the store and folder its project lives in, and its part of the state. */
export interface OpenSession {
  readonly session: Session;
  readonly store: Store;
  readonly folder: string;
  readonly parts: SessionParts;
  /** Set for the tour's project, whose Session has a model of its own, always ready (docs/designs/walkthrough.md, section 8). */
  readonly hasDemoModel?: boolean;
  /** Called once the Session is the open one: reads each document's prepared files, and prepares again those that need it. */
  begin(): void;
  /** Called when the setting `ocr` changes: the reading queue checks it (docs/designs/ocr-and-images.md, T6). */
  ocrSettingChanged(): void;
}

/**
 * What the engine root gives a Session: the state, the root dispatcher, which drops a change once
 * its Session is no longer the open one, the model's state, the PDF worker, the detection worker,
 * the model worker and what to do once a model stage found the stored model at fault, the restore
 * worker, intake, the account's allowance, and the Library's custom types.
 */
export interface SessionHost {
  state(): { readonly worker: EngineState["worker"]; readonly settings: Settings; readonly model: EngineState["model"]; readonly session: OpenSession | undefined };
  dispatch(from: Session, change: SessionChange, ...effects: (() => void)[]): void;
  readonly client: PdfClient;
  /** The host's image decoder and WebP writer, for image files (docs/designs/ocr-and-images.md, T38, T39). */
  readonly codec: ImageCodec;
  /** The host's measure of text, for a text document's sheet (docs/designs/text-documents.md, section 4). */
  readonly ruler: LoadRuler;
  readonly detection: DetectionClient;
  readonly model: ModelClient;
  /** Has the stored model's pieces checked against their hashes. */
  checkModel(): void;
  readonly restore: RestoreClient;
  /** The OCR worker, which reads documents still being read and writes our layer. */
  readonly ocr: OcrClient;
  /** Reads chosen files and has the PDF worker prepare them, within the allowance's budget; a file of `held`, removed from the project, takes its old id (T43). */
  intake(files: readonly IncomingFile[], held: readonly HeldFile[]): Promise<Intake>;
  /** Has the PDF worker unlock and prepare the waiting files a password opens, within the allowance's budget; `held`, the ids of the documents removed from the project, use none of it (docs/designs/password-protected-pdfs.md, section 4). */
  intakeOpened(files: readonly OpenedFile[], password: string, held: ReadonlySet<DocumentId>): Promise<OpenedIntake>;
  readonly allowance: AllowancePort;
  /** Adds a type the user typed to the settings, once. */
  addCustomType(name: string): void;
  /** The build's name, which each version records: its commit id, or "development". */
  readonly build: string;
}

const done: Result<void> = { ok: true, value: undefined };
const closed: Result<never> = { ok: false, error: { code: "session-closed" } };
const unknownMark: Result<never> = { ok: false, error: { code: "unknown-mark" } };

const documentIn = (project: Project, id: DocumentId) => everyDocument(project).find((document) => document.id === id);

/** Whether a piece's offsets lie within its page's text; a page with no text yet is `textTarget`'s to refuse. */
function fits(texts: Texts, { page, start, end }: TextPieceRange): boolean {
  const text = texts.get(page);
  return text === undefined || (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end <= text.chars.length);
}

/** A new mark's target on the open document: the text of the pieces as `asText` works it out from the page texts the Session holds, or a box. */
function targetOf(texts: Texts, handle: DocumentHandle, input: TargetInput, asText = selectedTarget): MarkTarget | "page-text-missing" | "empty-target" | "empty-box" {
  if (input.kind === "text") return input.pieces.every((piece) => fits(texts, piece)) ? asText(texts, input.pieces) : "empty-target";
  const { page, box } = input;
  // A box on a text's sheet would hide nothing: its writer hides ranges of the text.
  const onPage = handle.pages.some(({ index }) => index === page) && texts.get(page)?.size === undefined;
  return onPage && box.x1 > box.x0 && box.y1 > box.y0 ? { kind: "box", page, box } : "empty-box";
}

/**
 * A Session over `opening.project`, holding `hold` on it until it closes. Closing saves, lets the
 * lock go, then runs `closed`, the Library's part. `migrated`: the project was just copied into
 * this build's tag folder, so every document is prepared again. `standIns`: the project's table of
 * stand-ins as read with it, or "unreadable". `newer`: a newer release keeps a record of the
 * project, so no file of a removed document is deleted (docs/designs/phased-workbench.md, section 10).
 * `waiting`: the project's files that are not documents, as listed with it.
 */
export function openSession(
  host: SessionHost,
  opening: {
    readonly store: Store;
    readonly folder: string;
    readonly project: Project;
    readonly migrated: boolean;
    readonly standIns: StandInTable | "unreadable";
    readonly newer: boolean;
    readonly waiting: readonly WaitingFile[];
  },
  hold: LockHold,
  onClosed: () => void,
): OpenSession {
  const { store, folder } = opening;
  /** The gate's view of this Session, or undefined once it is closed. */
  function view(): SessionView | undefined {
    const { worker, settings, model, session: open } = host.state();
    return open?.session === session ? { worker, settings, model, parts: open.parts } : undefined;
  }
  /** This Session as it is now, if `command` may run. */
  function allowed(command: Parameters<typeof gate>[1], document?: DocumentId, stage?: Stage): Result<SessionView> {
    const now = view();
    if (now === undefined) return closed;
    const code = gate(now, command, document, stage);
    return code === undefined ? { ok: true, value: now } : { ok: false, error: { code } };
  }
  // A record that changes a document's marks resolves its open findings review again; the reading
  // queue, the spreads waiting to land, an update waiting for an approval's hold to end, and the Auto queue hear of every record.
  const dispatch = (change: SessionChange, ...effects: (() => void)[]) =>
    host.dispatch(session, change, ...effects, () => findings.landed(change), () => queue.landed(change), () => spreader.landed(), () => proposals.landed(change), () => afterHold(change), () => detection.landed());
  const saving = saver({ store, folder, latest: () => view()?.parts.record.present.project, dispatch });
  /** Dispatches a change to the project record, which saves it. */
  const change = (record: SessionChange) => dispatch(record, saving.changed);

  /** `document`'s record once the gate allows a change to its places; `unknown-mark` when the project has no such document. */
  function placesToChange(document: DocumentId): Result<Places> {
    const at = allowed("mark", document);
    if (!at.ok) return at;
    const found = documentIn(at.value.parts.record.present.project, document);
    return found === undefined ? unknownMark : { ok: true, value: found };
  }

  /** A type the user typed joins the settings, after the change that uses it. */
  function rememberType(type: MarkType) {
    const name = customTypeName(type);
    if (name !== undefined) host.addCustomType(name);
  }

  /**
   * Each document's findings files as the Session began, read from its start, so an update that
   * another command starts meanwhile finds them too; kept until the document's marks are placed.
   */
  const stored = new Map<DocumentId, Promise<{ readonly patterns: StoredFindings; readonly model: StoredModelFindings }>>();
  /** Opens a document's stored findings review, or shows its stored notice, once it is prepared; prepared again later, its open findings stand on its new text. */
  function prepared(document: DocumentId, texts: readonly PageText[]) {
    const files = stored.get(document);
    if (files === undefined) {
      findings.prepared(document, texts);
      return;
    }
    stored.delete(document);
    void files.then((read) => {
      // A document removed meanwhile opens no review.
      const now = view()?.parts.record.present.project;
      if (now !== undefined && documentIn(now, document) !== undefined) findings.reopened(document, read, texts);
    });
  }

  const updater = updaterOf({
    store,
    folder,
    preparers: host,
    view,
    dispatch,
    change,
    prepared,
    flush: saving.flush,
    ocr: host.ocr,
    file: saving.file,
    pauseReading: () => queue.halt(),
    resumeReading: () => queue.resume(),
    modelStage: () => modelStage?.promise,
    // The open document's working copy was made again, or could not be: the worker's copy is
    // stale, and is let go. The app opens it again, and shows why when it can't be.
    updated(remade) {
      const open = view()?.parts.viewer.handle;
      if (open !== undefined && remade.has(open.document)) dispatch({ type: "opening", document: open.document });
    },
  });
  /** An update needed during an approval's hold waits for its end (docs/designs/phased-workbench.md, section 7, step 1). */
  let updateWaits = false;
  function afterHold(change: SessionChange) {
    if (!updateWaits || (change.type !== "approved" && change.type !== "approvalFailed" && change.type !== "approvalCancelled")) return;
    updateWaits = false;
    void updater.update();
  }
  const holding = () => {
    const operation = view()?.parts.operation.operation;
    return operation === "planning" || operation === "confirming";
  };
  const source = {
    store,
    folder,
    client: host.client,
    failed: (document: DocumentId) => view()?.parts.documents.get(document)?.failed !== undefined,
    unavailable: () => {
      if (holding()) updateWaits = true;
      else void updater.update();
    },
  };
  const queue = ocrQueueOf({
    store,
    folder,
    ocr: host.ocr,
    pdf: host.client,
    codec: host.codec,
    ruler: host.ruler,
    view,
    dispatch,
    change,
    file: saving.file,
    flush: saving.flush,
    unavailable: source.unavailable,
  });
  /** The model stage going now, which resolves as it ends: until then no OCR worker is alive (docs/designs/ocr-and-images.md, T17). */
  let modelStage: PromiseWithResolvers<void> | undefined;
  const heavy = {
    async modelStarting() {
      const stage = Promise.withResolvers<void>();
      modelStage = stage;
      dispatch({ type: "ocrPaused" });
      await queue.pause();
      // An update's layer step in hand is ended too: it starts again when the stage ends. A stage
      // that ended while the page in hand finished ends nothing.
      if (modelStage === stage) host.ocr.end();
    },
    modelEnded() {
      const ended = modelStage;
      modelStage = undefined;
      dispatch({ type: "ocrResumed" });
      queue.unpause();
      ended?.resolve();
    },
  };
  const proposals = searcherOf({ source, view, allowed, dispatch, change, onKept: (document, keys) => findings.keptVisible(document, keys) });
  const approval = approvalOf({ source, codec: host.codec, ruler: host.ruler, view, allowed, dispatch, change, searched: proposals.record, unreadable: (document, stages) => findings.unreadable(document, stages), commit: saving.commit, file: saving.file, build: host.build });
  const versions = versionsOf({
    source,
    codec: host.codec,
    ruler: host.ruler,
    allowed,
    dispatch,
    change,
    giving: { latest: () => view()?.parts.standIns, file: saving.file, flush: saving.flush },
    build: host.build,
  });
  const { newer } = opening;
  const remover = removerOf({ store, folder, newer, allowed, change, file: saving.file, flush: saving.flush, reading: { forget: queue.forget, resume: queue.resume } });
  const waitingRemover = waitingRemoverOf({ store, folder, newer, allowed, dispatch });
  const removals = () => Promise.all([remover.settled(), waitingRemover.settled()]);
  const adder = adderOf({ store, folder, newer, client: host.client, intake: host.intake, intakeOpened: host.intakeOpened, allowance: host.allowance, allowed, view, dispatch, change, file: saving.file, flush: saving.flush, removals });
  const viewer = viewerOf({ source, view, allowed, dispatch });
  const findings = findingsOf({ source, view, allowed, dispatch, change, file: saving.file, flush: saving.flush });
  const detection = detectionOf({ source, allowed, dispatch, change, client: host.detection, model: host.model, findings, checkModel: host.checkModel, heavy });
  const recorded = { allowed, change };

  /**
   * Places each document's marks on the text its prepared files hold, and starts the update when
   * the project was just migrated or any document's files are missing or damaged. Checking on every
   * open also finishes an update a crash cut short. Each document's stored findings review opens
   * as its marks are placed, its files already read, before a user's run could start on it.
   */
  async function begin(): Promise<void> {
    let needed = opening.migrated;
    void readKeptStandIns(store, folder, opening.project).then((kept) => dispatch({ type: "standInsRead", kept }));
    const readerFolder = recordsIn(folder, READER_TAG);
    for (const { id } of everyDocument(opening.project)) {
      const both = Promise.all([readFindings(store, readerFolder, id), readModelFindings(store, readerFolder, id)]);
      stored.set(id, both.then(([patterns, model]) => ({ patterns, model })));
    }
    for (const document of everyDocument(opening.project)) {
      const [files] = await Promise.all([preparedFilesOf(store, folder, document).catch(() => undefined), stored.get(document.id)]);
      const now = view()?.parts.record.present.project;
      const latest = now && documentIn(now, document.id);
      if (files === undefined) needed = true;
      else if (latest !== undefined) anchorDocument({ dispatch, change, prepared }, latest, files, false);
    }
    // An update searches every document for the proposals as it finishes; else they are searched now.
    if (needed && view() !== undefined) await updater.update();
    else proposals.searchAll();
    stored.clear();
    // Every document still being read goes back in the queue, which starts once the update has settled (T13, T16).
    const now = view()?.parts.record.present.project;
    if (now !== undefined) dispatch({ type: "ocrQueued", documents: pending(now).map(({ id }) => id) });
  }

  const spreader = spreaderOf({ source, view, allowed, dispatch, change });

  /** The marks of the rows removed among `before` that a mark by hand for `reach` gave back: with "every" they go on to every place of their texts as it does. */
  function broughtBack(document: DocumentId, before: Places, reach: RowReach): readonly Mark[] {
    const removed = removedRows(before.visible);
    const now = view()?.parts.record.present.project;
    return reach === "here" || removed.size === 0 || now === undefined ? [] : (documentIn(now, document)?.marks.filter((mark) => removed.has(rowKey(mark))) ?? []);
  }

  /**
   * Adds a mark of `type` at each of `targets`, all of them one step of undo, and none when any
   * target is refused. Their ids follow on from the first, which it returns. Each then spreads to
   * the other places of its value in the document, in the same step: hidden, or for `reach` "here"
   * left visible, and only when its value was not listed before. "Here" on a place a mark already
   * hides changes nothing, and gives that mark.
   */
  function addMarks(handle: DocumentHandle, type: MarkType, targets: readonly TargetInput[], reach: RowReach, asText = selectedTarget): Result<Mark["id"]> {
    const at = allowed("add", handle.document);
    if (!at.ok) return at;
    const { viewer, record } = at.value.parts;
    if (viewer.handle !== handle) return staleHandle;
    const built: MarkTarget[] = [];
    for (const target of targets) {
      const one = targetOf(viewer.texts, handle, target, asText);
      if (typeof one === "string") return { ok: false, error: { code: one } };
      built.push(one);
    }
    const found = documentIn(record.present.project, handle.document);
    const places: Places = { marks: found?.marks ?? [], visible: found?.visible ?? [] };
    const { marks } = places;
    const lost = new Set(at.value.parts.documents.get(handle.document)?.lost ?? []);
    // A lost mark's offsets point at other letters, so it hides no place now.
    const live = marks.filter(({ id }) => !lost.has(id));
    const already = reach === "here" ? built.map((target) => hiddenAt(live, target)) : [];
    if (already.length > 0 && already.every((mark) => mark !== undefined)) return { ok: true, value: already[0]?.id ?? 0 };
    const first = nextPlaceId(places);
    const inFindings = foundRows(at.value.parts.findings.present.get(handle.document));
    /** What found the row the mark joins, so that the row keeps its section of the list; else the user's hand. */
    const sourceOf = (key: string): MarkSource => sectionOf(inFindings.get(key)?.source ?? rowSource(places, key));
    const added = built.map((target, index): Mark => {
      const mark = { id: first + index, type, linkId: "", target, isNew: false };
      return { ...mark, source: sourceOf(itemKey(mark)) };
    });
    const replaces = [...new Set(built.flatMap((target) => markedAgain(marks.filter((each) => lost.has(each.id)), target)))];
    if (added.length === 0) return { ok: true, value: first };
    // A value with an open finding counts as listed: its found places are the finding's, so "Only
    // here" leaves them as they are rather than listing them unticked.
    const spreads = added.filter((mark) => reach === "every" || !(listed(places, itemKey(mark)) || inFindings.has(itemKey(mark))));
    change({ type: "markAdded", document: handle.document, marks: added, replaces, reach });
    rememberType(type);
    if (spreads.length > 0) spreader.spread(handle.document, [...spreads, ...broughtBack(handle.document, places, reach)]);
    return { ok: true, value: first };
  }

  /** How many other places of the value at `target` the open document has, for the type picker. */
  async function placesOf(handle: DocumentHandle, input: TargetInput): Promise<Result<{ readonly others: number }>> {
    const at = allowed("query", handle.document);
    if (!at.ok) return at;
    const { viewer, record } = at.value.parts;
    const document = documentIn(record.present.project, handle.document);
    if (viewer.handle !== handle || document === undefined) return staleHandle;
    const target = targetOf(viewer.texts, handle, input);
    if (typeof target === "string") return { ok: false, error: { code: target } };
    const others = await spreader.others(document, target);
    return others === undefined ? { ok: false, error: { code: "search-failed" } } : { ok: true, value: { others } };
  }

  /** Undo, or redo, on `document`: of the next step of its marks or of its open findings review. With none, it changes nothing, and is refused as a step of the marks is. */
  const step = (direction: "undo" | "redo") => (document: DocumentId) => {
    const now = view();
    const next = now && nextStep(now, document, direction);
    if (next?.command === "reviewHistory") return findings.step(document, direction);
    const at = allowed("history", document);
    if (!at.ok) return at;
    if (next === undefined) return done;
    change({ type: direction, document });
    if (next.isBoth === true) findings.step(document, direction);
    else findings.removalStepped(document, next.number, direction);
    return done;
  };

  const shaping = {
    allowed,
    change,
    findings,
    spreading: spreader.underWay,
    lastStep(document: DocumentId) {
      const now = view();
      return now && nextStep(now, document, "undo")?.tag;
    },
    undo: step("undo"),
  };

  const session: Session = {
    projectId: opening.project.id,
    marks: {
      add({ handle, type, target, reach = "every" }) {
        const added = addMarks(handle, type, [target], reach);
        return added.ok ? { ok: true, value: { markId: added.value } } : added;
      },
      addAll({ handle, type, targets }) {
        // What the search bar found, inside words too, is one value, however each place is cut.
        const added = addMarks(handle, type, targets, "every", textTarget);
        return added.ok ? { ok: true, value: { marks: targets.length } } : added;
      },
      setHidden(document, places, hidden) {
        const found = placesToChange(document);
        if (!found.ok) return found;
        if (withHidden(found.value, places, hidden) === undefined) return unknownMark;
        change({ type: "placesHidden", document, places: [...places], hidden });
        return done;
      },
      places: placesOf,
    },
    proposals: proposals.commands,
    history: { undo: step("undo"), redo: step("redo") },
    approval: { plan: approval.plan, confirm: approval.confirm, cancel: approval.cancel },
    versions,
    documents: {
      add: adder.add,
      readNext(document) {
        const at = allowed("query", document);
        return Promise.resolve(at.ok ? queue.readNext(document) : at);
      },
      retryReading() {
        const at = allowed("query");
        return Promise.resolve(at.ok ? queue.retry() : at);
      },
      remove: remover.remove,
    },
    waiting: { unlock: adder.unlock, remove: waitingRemover.remove },
    viewer,
    detection: { run: detection.run, stop: detection.stop },
    findings: {
      setPlaces: findings.setPlaces,
      dismissNotice: findings.dismissNotice,
    },
    review: { ...rowsOf({ allowed, change, findings, rememberType }), ...shapeOf(shaping), ...removalsOf(shaping), ...acrossOf(allowed) },
    choices: choicesCommandsOf(recorded),
    project: projectOf(recorded),
    output: {
      setMode(mode) {
        const at = allowed("query");
        if (!at.ok) return at;
        if (at.value.parts.mode !== mode) dispatch({ type: "modeSet", mode });
        return done;
      },
      apply() {
        const at = allowed("apply");
        const latest = () => view()?.parts.standIns;
        if (!at.ok) return Promise.resolve(at);
        const applied = applyOutput(at.value, { source, latest, client: host.client, codec: host.codec, ruler: host.ruler, file: saving.file, flush: saving.flush, unreadable: findings.unreadable }, dispatch);
        // A mark just made may still be spreading: once it has, this file is out of date, and a download makes it again.
        return applied.then((result) => spreader.settled().then(() => result));
      },
      bytes() {
        const at = allowed("query");
        if (!at.ok) return at;
        const output = validOutput(at.value);
        return output === undefined ? staleHandle : { ok: true, value: output.image ?? output.bytes };
      },
    },
    restore: restoreOf(allowed, host.restore),
    standIns: linkingOf({ allowed, folder, file: saving.file, dispatch }),
    labelling: {
      link(document, markId, linkId) {
        const found = placesToChange(document);
        if (!found.ok) return found;
        if (![...found.value.marks, ...found.value.visible].some(({ id }) => id === markId)) return unknownMark;
        change({ type: "linked", document, markId, linkId });
        return done;
      },
      exportGroundTruth(document, facts) {
        const at = allowed("query", document);
        if (!at.ok) return at;
        const record = documentIn(at.value.parts.record.present.project, document);
        return record === undefined ? { ok: false, error: { code: "unknown-document" } } : { ok: true, value: groundTruth(record.marks, facts, record.sha256) };
      },
    },
    flush: saving.flush,
    async close() {
      const asked = allowed("close");
      if (!asked.ok) return asked;
      // Before closeStarted: from then on the gate takes no marks, and a spread still under way would be lost.
      await spreader.settled();
      // Another close may have started meanwhile.
      const at = allowed("close");
      if (!at.ok) return at;
      dispatch({ type: "closeStarted" });
      // A run is stopped, and its pattern stage's hits lost, as on a reload; a model stage's are on disk already.
      await detection.end();
      // An add, a removal, or an approval being worked out or committed lands first; an approval whose dialog waits is cancelled.
      await adder.settled();
      await removals();
      await approval.closing();
      await updater.settled();
      // The reading ends in order: the mark on the page in hand is taken off before the worker ends (T13).
      await queue.halt();
      host.ocr.end();
      if (!(await saving.flush())) {
        dispatch({ type: "closeFailed" });
        // The project stays open, so its documents still being read are read on.
        queue.resume();
        return { ok: false, error: { code: "save-failed" } };
      }
      // Every restored PDF goes with the project's restore tabs, once the project does close.
      host.restore.stop();
      hold.release();
      onClosed();
      return done;
    },
  };
  return {
    session,
    store,
    folder,
    parts: firstParts(opening.project, opening.standIns, opening.waiting),
    begin: () => void begin(),
    ocrSettingChanged: () => queue.wake(),
  };
}
