// The reading queue (docs/designs/ocr-and-images.md, T12 to T17): documents still being read are
// read one at a time, in the order they were added, in T13's six steps, and each joins the
// project when its reading has ended. The Session, and only the Session, writes what a reading
// gives: each page's stored words through the save queue, waiting for every write a step depends
// on, then the working copy with our layer, then the record.
import type { Result } from "../../../api/errors";
import type { PageText, Picture, PlacedImage, RemovalKind } from "../../../model/document";
import type { OcrPageErrorCode, OcrStopCode } from "../../../model/errors";
import { isPageIndex, type PageIndex } from "../../../model/geometry";
import { everyDocument, type DocumentId, type ProjectDocument } from "../../../model/project";
import { hiddenTextKeys, spreadToAdded } from "../../../model/spread";
import type { OcrStamp, PageWord, ReadOutcome } from "../../../ocr-protocol/messages";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { isFinal, type Attempt, type OcrPage } from "../../formats/ocr";
import type { Layered, OcrClient } from "../../ocr-client/client";
import { prepareOriginal } from "../../intake";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec } from "../../ports";
import { layerFailedWrites, layerWords, loadingContent, loadingFile, ocrPageFile, pageContent, pagesWithPictures, readLoading, readOcrPages, unplacedWrites, unreadOf, type PagesNotRead } from "../../stored/ocr";
import { findOriginal, saveProject, savePrepared, type PreparedFiles } from "../../stored/projects";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { marks } from "../slices/marks";
import { findPlaces } from "./readings";
import { preparedFilesOf } from "./reprepare";

/** What the queue uses: where the project is kept, the OCR and PDF workers, the Session's state, and how changes and files land. */
interface QueueHost {
  readonly store: Store;
  readonly folder: string;
  readonly ocr: OcrClient;
  readonly pdf: Pick<PdfClient, "match" | "prepare" | "wrap">;
  /** The host's image decoder: an image file's original is decoded and wrapped before it is prepared again (T38). */
  readonly codec: Pick<ImageCodec, "decode">;
  view(): SessionView | undefined;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes a file through the save queue, or removes it when `content` is undefined. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true when all landed. */
  flush(): Promise<boolean>;
  /** A document's prepared files are missing or damaged: the documents are prepared again. */
  unavailable(): void;
}

/** A page's answer from the worker: its words, and how OCR ended on it. */
type ReadAnswer = { readonly words: readonly PageWord[]; readonly outcome: ReadOutcome };


/** How a document's turn in the queue ended. */
type Turn = "joined" | "switched" | "halted" | "stopped";

/** A document's working copy, reading and removed kinds, as they are joined. */
interface Base {
  readonly working: Uint8Array<ArrayBuffer>;
  readonly texts: readonly PageText[];
  readonly images: readonly PlacedImage[];
  readonly pictures: readonly (readonly Picture[])[];
  readonly removed: readonly RemovalKind[];
}

/**
 * The queue over `host`. `wake` has it look for work; `readNext` and `retry` are the user's
 * commands; `halt` ends a reading in order, taking the mark off what was in hand, and resolves
 * once it is ended; `resume` lets it read again after a halt; `pause` and `unpause` do the same
 * around a model stage, `pause` letting the page in hand finish first (T17); `landed` tells it of
 * each change.
 */
export function ocrQueueOf(host: QueueHost) {
  const { store, folder, ocr: client, view, dispatch } = host;
  let running: Promise<void> | undefined;
  let again = false;
  let halted = false;
  let paused = false;
  /** The page being read now, and whether the worker has been asked for it: a pause lets a page asked for finish. */
  let pageInHand: Promise<unknown> | undefined;
  let asking = false;
  /** Documents whose stored working copy is as preparation made it, since this Session read a page of them: their layer step needs no preparation first (T16). */
  const plain = new Set<DocumentId>();
  /** The user asked a stopped queue to read on: a loading mark found from before does not stop it again. */
  let fresh = false;
  let stamp: OcrStamp | undefined;
  /** The document the worker holds open now. */
  let opened: DocumentId | undefined;
  /** The document whose turn it is, from the moment the loop picks it. */
  let turn: DocumentId | undefined;
  let idleWaiters: (() => void)[] = [];

  const settings = () => view()?.settings;
  const isOff = () => settings()?.ocr === "off";
  /** Whether nothing more is asked of the worker: checked just before each request, so none starts a worker during a halt or a model stage. */
  const stopping = () => halted || paused;

  function stopped(code: OcrStopCode | "interrupted", interrupted?: { readonly document: DocumentId; readonly page: PageIndex }): Turn {
    dispatch({ type: "ocrStopped", code, ...(interrupted && { interrupted }) });
    return "stopped";
  }

  /** Writes a page's stored words, or removes them, and waits for the write to land. */
  async function writePage(document: DocumentId, page: PageIndex, content: OcrPage | undefined): Promise<boolean> {
    host.file(ocrPageFile(folder, document, page), content === undefined ? undefined : pageContent(content));
    return host.flush();
  }

  /** The worker holds `document` open, with `bytes` and `pictures`; false when it went away. */
  async function ensureOpen(document: DocumentId, base: Pick<Base, "working" | "pictures">): Promise<"opened" | "halted" | "failed"> {
    if (opened === document) return "opened";
    if (stopping()) return "halted";
    const answer = await client.open(document, base.working, base.pictures);
    if (answer === "dropped") return "halted";
    if (answer === "worker-failed") return "failed";
    opened = document;
    return "opened";
  }

  /**
   * Step 2: the engine, unless the worker holds one. The loading mark is written, and waited for,
   * before the engine is asked for, and taken away when the worker answers. A mark found from
   * before means the tab went away while the engine loaded: once, it is loaded again; twice, the
   * queue stops until the user asks (T15).
   */
  async function ensureEngine(): Promise<"ready" | Turn> {
    if (client.hasEngine()) return "ready";
    opened = undefined;
    const found = fresh ? undefined : await readLoading(store, folder).catch(() => undefined);
    fresh = false;
    if (found === 2) return stopped("engine-load");
    const attempt: Attempt = found === 1 ? 2 : 1;
    host.file(loadingFile(folder), loadingContent(attempt));
    if (!(await host.flush())) return stopped("save-failed");
    // A halt or a pause that came while the mark was written asks for nothing more.
    const answer = stopping() ? "dropped" : await client.engine();
    host.file(loadingFile(folder), undefined);
    const landed = await host.flush();
    if (answer === "dropped") return "halted";
    if (answer === "worker-failed") return stopped("engine-load");
    if ("failed" in answer) return stopped(answer.failed);
    if (!landed) return stopped("save-failed");
    stamp = answer.stamp;
    return "ready";
  }

  /**
   * One try at a page: the engine and the document open in the worker, its `progress` mark written
   * and waited for, and the page asked for. A worker that went away counts as the engine failing on
   * the page; the page in hand of a reading that ends in order is left with no outcome.
   */
  async function askPage(document: DocumentId, base: Base, page: PageIndex, attempt: Attempt): Promise<ReadAnswer | Turn> {
    // A pause between a page's two tries leaves its first try's mark, so it is read again as its second (T15).
    if (stopping()) return "halted";
    const engine = await ensureEngine();
    if (engine !== "ready") return engine;
    const open = await ensureOpen(document, base);
    if (open === "halted") return "halted";
    if (!(await writePage(document, page, { outcome: { progress: attempt }, words: [] }))) return stopped("save-failed");
    asking = true;
    const answer = stopping() ? "dropped" : open === "failed" ? "worker-failed" : await client.page(document, page);
    asking = false;
    if (answer === "dropped") {
      // The project closes, or its documents are prepared again: the page in hand has no outcome.
      await writePage(document, page, undefined);
      return "halted";
    }
    if (answer !== "worker-failed") return answer;
    opened = undefined;
    return { words: [], outcome: { failed: "engine-error" } };
  }

  /**
   * Step 3 for one page: asked for, on its second attempt when it was under way as the tab went
   * away, or once more when the engine gave it no words (T15); then its answer written and waited for.
   */
  async function readPage(document: DocumentId, base: Base, page: PageIndex, before: OcrPage | undefined): Promise<OcrPage | Turn> {
    const first: Attempt = progressOf(before) === undefined ? 1 : 2;
    let read = await askPage(document, base, page, first);
    if (typeof read !== "string" && read.outcome !== "read" && first === 1) read = await askPage(document, base, page, 2);
    if (typeof read === "string") return read;
    const final: OcrPage = { ...(stamp && { stamp }), outcome: read.outcome, words: read.words };
    return (await writePage(document, page, final)) ? final : stopped("save-failed");
  }

  /** Waits until no operation runs, or the queue is halted: the join starts only then (T14). */
  function idle(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (halted || view()?.parts.operation.operation === "idle") resolve();
        else idleWaiters.push(check);
      };
      check();
    });
  }

  /**
   * Step 6, the join: the project's hidden values as they are now spread into the document's text,
   * with the code adding uses, in one change that removes `ocr`. The record is written first: if it
   * cannot be, the document stays still being read and the queue stops (T14).
   */
  async function join(id: DocumentId, base: Base, unread: PagesNotRead): Promise<Turn> {
    await idle();
    if (halted) return "halted";
    dispatch({ type: "joinStarted", document: id });
    const from = view()?.parts.record.present.project;
    const document = from && everyDocument(from).find((each) => each.id === id);
    if (from === undefined || document === undefined) return "halted";
    const [first, ...rest] = base.texts;
    if (first === undefined) return stopped("save-failed");
    let change: SessionChange;
    try {
      const places = await findPlaces(host.pdf, hiddenTextKeys(from), [{ id, texts: base.texts }]);
      const [spread] = spreadToAdded(from, [document], new Map([[id, { texts: [first, ...rest], images: base.images }]]), places);
      if (spread === undefined) return stopped("save-failed");
      change = { type: "documentJoined", document: id, marks: spread.marks, review: spread.review, unread };
      await saveProject(store, { folder, project: marks({ project: from, edits: new Map() }, change).project }, READER_TAG);
    } catch {
      return stopped("save-failed");
    }
    host.change(change);
    return "joined";
  }

  /** The base the layer is written on: the stored working copy when it is known to be as preparation made it, or else the document prepared again, since the stored copy may hold our layer already (T16). */
  async function baseFor(document: ProjectDocument, stored: Base, isPlain: boolean): Promise<Base | undefined> {
    if (isPlain) return stored;
    const original = await findOriginal(store, folder, document);
    const prepared = original === undefined ? undefined : await prepareOriginal(original, document.format, { client: host.pdf, codec: host.codec });
    if (prepared === undefined || "code" in prepared) return undefined;
    const { preparedBytes, reading, removed } = prepared;
    return { working: preparedBytes, texts: reading.texts, images: reading.images, pictures: reading.pictures ?? [], removed };
  }

  /** Saves the working copy and its text in the tag folder (step 5). */
  async function saveWorking(id: DocumentId, base: Base): Promise<boolean> {
    const [first, ...rest] = base.texts;
    if (first === undefined) return false;
    const files: PreparedFiles = { preparedBytes: base.working, reading: { texts: [first, ...rest], images: base.images, pictures: base.pictures }, removed: base.removed };
    return savePrepared(store, folder, READER_TAG, id, files).then(
      () => true,
      () => false,
    );
  }

  /** Step 4 on `base`: the layer written by the worker; or a stop, when the worker went away, which is not the step failing its checks. */
  async function layerOn(document: DocumentId, base: Base, words: readonly (readonly PageWord[])[]): Promise<Layered | "layer-failed" | Turn> {
    const open = await ensureOpen(document, base);
    if (open === "halted" || stopping()) return "halted";
    const layered = open === "failed" ? "worker-failed" : await client.layer(document, words);
    if (layered === "dropped") return "halted";
    if (layered !== "worker-failed") return layered;
    // As when it ran out of memory: the pages read stay read, and the queue stops until the user asks.
    opened = undefined;
    return stopped("engine-load");
  }

  /** The layer step failed: every page is named as not read, and the document joins on the working copy as preparation made it (T24). */
  async function joinWithoutLayer(id: DocumentId, plain: Base, stored: Base, pages: ReadonlyMap<PageIndex, OcrPage>): Promise<Turn> {
    const withPictures = pagesWithPictures(stored.pictures);
    const saved = (await markLayerFailed(id, pages, withPictures)) && (plain === stored || (await saveWorking(id, plain)));
    return saved ? join(id, plain, { pages: withPictures, all: withPictures.length > 0 }) : stopped("save-failed");
  }

  /** Records each page that was read as `layer-failed`, and waits for the writes. */
  async function markLayerFailed(id: DocumentId, pages: ReadonlyMap<PageIndex, OcrPage>, withPictures: readonly PageIndex[]): Promise<boolean> {
    for (const [path, content] of layerFailedWrites(folder, id, pages, withPictures)) host.file(path, content);
    return host.flush();
  }

  /** Steps 4 to 6 once every page has a final outcome: the layer step, saving, and the join. */
  async function finish(document: ProjectDocument, stored: Base, pages: Map<PageIndex, OcrPage>): Promise<Turn> {
    const unread = unreadOf(pages, pagesWithPictures(stored.pictures));
    const words = layerWords(pages, stored.texts.length);
    if (!words.some((page) => page.length > 0)) return join(document.id, stored, unread);
    const base = await baseFor(document, stored, plain.has(document.id));
    if (base === undefined) return joinWithoutLayer(document.id, stored, stored, pages);
    // A document prepared again is opened again, with its new working copy.
    if (base !== stored) opened = undefined;
    const layered = await layerOn(document.id, base, words);
    if (layered === "layer-failed") return joinWithoutLayer(document.id, base, stored, pages);
    if (typeof layered === "string") return layered;
    const result: Base = { ...base, working: layered.bytes, texts: layered.texts };
    for (const [path, content] of unplacedWrites(folder, document.id, pages, layered.unplaced)) host.file(path, content);
    plain.delete(document.id);
    if (!(await saveWorking(document.id, result)) || !(await host.flush())) return stopped("save-failed");
    return join(document.id, result, unread);
  }

  /** A page found on its second attempt was being read when the tab went away twice: it is not read, and the queue stops unless the user asked it to read on (T15). */
  async function interruptedTwice(id: DocumentId, withPictures: readonly PageIndex[], pages: Map<PageIndex, OcrPage>): Promise<Turn | undefined> {
    const page = withPictures.find((each) => progressOf(pages.get(each)) === 2);
    if (page === undefined) return undefined;
    const failed: OcrPage = { outcome: { failed: "interrupted" }, words: [] };
    if (!(await writePage(id, page, failed))) return stopped("save-failed");
    pages.set(page, failed);
    dispatch({ type: "ocrPageDone", document: id, page, outcome: { failed: "interrupted" } });
    return fresh ? undefined : stopped("interrupted", { document: id, page });
  }

  /** Step 3: each page with no final outcome read in turn, checking the setting, a halt or pause, and what is to be read next before each. How the turn ended, if it did. */
  async function readPages(id: DocumentId, stored: Base, withPictures: readonly PageIndex[], pages: Map<PageIndex, OcrPage>): Promise<Turn | undefined> {
    for (const page of withPictures) {
      if (isDone(pages, page)) continue;
      if (isOff() || stopping()) break;
      if (view()?.parts.ocr.order[0] !== id) return "switched";
      const reading = readPage(id, stored, page, pages.get(page));
      pageInHand = reading;
      const read = await reading.finally(() => {
        pageInHand = undefined;
      });
      if (typeof read === "string") return read;
      pages.set(page, read);
      plain.add(id);
      dispatch({ type: "ocrPageDone", document: id, page, outcome: outcomeOf(read) });
    }
    return stopping() ? "halted" : undefined;
  }

  /** Pages left unread because OCR is off: `none`, with no notice. */
  function noneLeft(id: DocumentId, withPictures: readonly PageIndex[], pages: Map<PageIndex, OcrPage>): void {
    for (const page of withPictures) {
      if (isDone(pages, page)) continue;
      const none: OcrPage = { outcome: "none", words: [] };
      pages.set(page, none);
      host.file(ocrPageFile(folder, id, page), pageContent(none));
      dispatch({ type: "ocrPageDone", document: id, page, outcome: "none" });
    }
  }

  /** One document's turn: its pages read until each has a final outcome, or OCR is turned off, then the rest of its reading. */
  async function read(id: DocumentId): Promise<Turn> {
    const project = view()?.parts.record.present.project;
    const document = project && everyDocument(project).find((each) => each.id === id && each.ocr === "pending");
    if (document === undefined) return "joined";
    const files = await preparedFilesOf(store, folder, document).catch(() => undefined);
    if (files === undefined) {
      host.unavailable();
      return "halted";
    }
    const stored: Base = { working: files.working, texts: files.texts, images: files.images, pictures: files.pictures, removed: files.removed };
    const withPictures = pagesWithPictures(stored.pictures);
    const pages = await readOcrPages(store, folder, id, withPictures);
    dispatch({ type: "ocrStarted", document: id, of: withPictures.length, done: withPictures.filter((page) => isDone(pages, page)).length });
    if (!isOff()) {
      const stop = (await interruptedTwice(id, withPictures, pages)) ?? (await readPages(id, stored, withPictures, pages));
      if (stop !== undefined) return stop;
    }
    noneLeft(id, withPictures, pages);
    if (!(await host.flush())) return stopped("save-failed");
    return finish(document, stored, pages);
  }

  /** What the queue does next: nothing, as the Session closes, its documents are prepared again or it is halted; wait, with nothing to read or stopped; or read a document. */
  function next(): { readonly kind: "end" } | { readonly kind: "wait" } | { readonly kind: "read"; readonly document: DocumentId } {
    const now = view();
    if (now === undefined || ends(now)) return { kind: "end" };
    const document = firstToRead(now);
    return document === undefined ? { kind: "wait" } : { kind: "read", document };
  }

  /** Whether the queue reads nothing now: it is halted or paused, the Session closes, or its documents are prepared again. */
  const ends = ({ parts }: SessionView) => stopping() || parts.operation.closing || parts.operation.operation === "updating";

  /** The first document of the queue; none while it is stopped, as a stopped queue reads on only when the user asks. With OCR off, what waits joins unread. */
  const firstToRead = ({ parts, settings }: SessionView) => (parts.ocr.stopped !== undefined && !fresh && settings.ocr === "on" ? undefined : parts.ocr.order[0]);

  function endWorker(): void {
    client.end();
    opened = undefined;
  }

  async function loop(): Promise<void> {
    for (;;) {
      again = false;
      const step = next();
      if (step.kind === "end") return;
      if (step.kind === "wait") {
        endWorker();
        if (!again) return;
        continue;
      }
      turn = step.document;
      const ended = await read(step.document).finally(() => {
        turn = undefined;
      });
      // The user's "Try again" is for the turn it started: a later stop stops the queue again.
      fresh = false;
      if (ended === "stopped") endWorker();
      if (ended === "halted" || ended === "stopped") return;
    }
  }

  /** Ends a reading in order: an answer in flight is dropped, the mark on what was in hand taken off, and the loop ended. */
  async function halt(): Promise<void> {
    halted = true;
    client.drop();
    for (const check of idleWaiters.splice(0)) check();
    await running;
    opened = undefined;
  }

  function wake(): void {
    again = true;
    if (running !== undefined || stopping()) return;
    running = loop()
      .catch(() => {
        dispatch({ type: "ocrStopped", code: "save-failed" });
      })
      .finally(() => {
        running = undefined;
        if (again && !stopping()) wake();
      });
  }

  return {
    wake,
    /** Tells the queue of each change that lands: a join waiting for the operation in hand to end may start. */
    landed(change: SessionChange): void {
      const waiting = idleWaiters;
      idleWaiters = [];
      for (const check of waiting) check();
      // A queue a removed document stopped reads on (T40).
      if (change.type === "ocrQueued" || change.type === "documentRemoved") wake();
    },
    readNext(document: DocumentId): Result<void> {
      if (view()?.parts.ocr.order.includes(document) === true) {
        dispatch({ type: "ocrNext", document });
        wake();
      }
      return { ok: true, value: undefined };
    },
    retry(): Result<void> {
      if (view()?.parts.ocr.stopped !== undefined) {
        fresh = true;
        wake();
      }
      return { ok: true, value: undefined };
    },
    halt,
    resume(): void {
      halted = false;
      wake();
    },
    /**
     * `document` is about to be removed: the worker's copy of it is forgotten, and when it is being
     * read, its reading is ended as `halt` ends one, any answer in flight dropped (T16, T40). Called
     * in the same task as the removal when it returns undefined, so the queue cannot pick the
     * document in between; otherwise the returned promise resolves once the reading is ended, and
     * `resume` lets the queue read on.
     */
    forget(document: DocumentId): Promise<void> | undefined {
      plain.delete(document);
      if (opened === document) opened = undefined;
      return turn === document ? halt() : undefined;
    },
    /**
     * A model stage is about to start: the page in hand finishes, its answer written, and the
     * worker is then ended, with whatever else it held, a layer step included, which starts again
     * at step 4 on `unpause` (T17). Resolves once the worker is ended.
     */
    async pause(): Promise<void> {
      paused = true;
      // A page that fails is the loop's to report: the worker is ended all the same.
      if (asking) await pageInHand?.catch(() => undefined);
      // Unpaused while the page finished: the stage did not start, and the reading went on.
      if (!paused) return;
      client.end();
      opened = undefined;
    },
    unpause(): void {
      paused = false;
      wake();
    },
  };
}

const outcomeOf = ({ outcome }: OcrPage): "none" | "read" | { readonly failed: OcrPageErrorCode } => (typeof outcome === "object" && "progress" in outcome ? "none" : outcome);

/** The attempt a page's file says is under way, if one is. */
const progressOf = (page: OcrPage | undefined): Attempt | undefined => (page !== undefined && typeof page.outcome === "object" && "progress" in page.outcome ? page.outcome.progress : undefined);

/** Whether a page's file holds a final outcome. */
const isDone = (pages: ReadonlyMap<PageIndex, OcrPage>, page: PageIndex): boolean => {
  const outcome = pages.get(page)?.outcome;
  return outcome !== undefined && isFinal(outcome);
};
