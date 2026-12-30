// Preparing documents again for this build: the only code that does. A document's working copy,
// text and images in the tag folder are derived from its original, so any that is missing or
// damaged is made again, and its marks are placed again on the text it now has
// (docs/designs/pdf-leak-suite.md, parts 3 and 4).
import type { PageText, RemovalKind } from "../../../model/document";
import { readerErrorCodes, type ReaderErrorCode } from "../../../model/errors";
import type { PageIndex } from "../../../model/geometry";
import type { Mark } from "../../../model/marks";
import { everyDocument, type DocumentId, type ProjectDocument } from "../../../model/project";
import { reanchor } from "../../../model/textAnchor";
import { textsByPage } from "../../../model/pageText";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { sha256 } from "../../hash";
import type { PageWord } from "../../../ocr-protocol/messages";
import type { OcrClient } from "../../ocr-client/client";
import { prepareOriginal, type Preparers } from "../../intake";
import { layerWords, pagesWithPictures, readOcrPages, unplacedWrites } from "../../stored/ocr";
import { findOriginal, readImages, readTexts, readUnlocked, readWorking, savePrepared, type PreparedFiles } from "../../stored/projects";
import { readAgain } from "../../textDocument";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";

interface UpdateHost {
  readonly store: Store;
  readonly folder: string;
  readonly preparers: Preparers;
  view(): SessionView | undefined;
  dispatch(change: SessionChange, ...effects: (() => void)[]): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Saves now; resolves once every change so far is written. */
  flush(): Promise<boolean>;
  /** Runs once the update has finished, with the documents it made again. */
  updated(documents: ReadonlySet<DocumentId>): void;
  /** Runs as each document's marks are placed on its prepared page texts, before anything else can act on it. */
  prepared(document: DocumentId, texts: readonly PageText[]): void;
  /** The OCR worker, which writes a read document's layer again from its stored words. */
  readonly ocr: Pick<OcrClient, "open" | "layer" | "close">;
  /** Writes a file through the save queue. */
  file(path: string, content: string | undefined): void;
  /** Ends the reading in hand, in order, before documents are prepared again; and lets it read again after. */
  pauseReading(): Promise<void>;
  resumeReading(): void;
  /** The model stage going now, which resolves as it ends: the layer step waits for it (docs/designs/ocr-and-images.md, T17). */
  modelStage(): Promise<void> | undefined;
}

/** A document's marks placed again on `texts`, and the ids of those that could not be; the same array when none moved. */
function placed(marks: readonly Mark[], texts: readonly PageText[]): { readonly marks: readonly Mark[]; readonly lost: readonly number[] } {
  const pages = textsByPage(texts);
  const lost: number[] = [];
  let moved = false;
  const again = marks.map((mark): Mark => {
    if (mark.target.kind !== "text") return mark;
    const target = reanchor(mark.target, pages);
    if (target === "lost") {
      lost.push(mark.id);
      return mark;
    }
    moved ||= target !== mark.target;
    return target === mark.target ? mark : { ...mark, target };
  });
  return { marks: moved ? again : marks, lost };
}

const sameKinds = (a: readonly RemovalKind[], b: readonly RemovalKind[]) => a.length === b.length && a.every((kind, index) => kind === b[index]);

/** A document's prepared files in the tag folder, or undefined when one is missing or damaged, or a text's page text is not what its working copy reads as. */
export async function preparedFilesOf(store: Store, folder: string, document: ProjectDocument) {
  const [texts, images, working] = await Promise.all([
    readTexts(store, folder, READER_TAG, document),
    readImages(store, folder, READER_TAG, document),
    readWorking(store, folder, READER_TAG, document),
  ]);
  if (texts === undefined || typeof texts === "string" || texts.removed === undefined || !Array.isArray(images) || working === undefined) return undefined;
  if (document.format === "text" && readAgain(working, texts.pages[0]) === undefined) return undefined;
  return { texts: texts.pages, removed: texts.removed, working, images, pictures: texts.pictures ?? [] };
}

/**
 * Dispatches what a document's prepared files say: its removed kinds and lost marks, and its marks,
 * visible places and what its draft began with placed again when they moved; then tells `prepared`.
 * The lost marks of what the draft began with are kept for Discard, which lists them as lost
 * (docs/designs/phased-workbench.md, slice 2).
 */
export function anchorDocument(
  host: Pick<UpdateHost, "dispatch" | "change" | "prepared">,
  document: ProjectDocument,
  { texts, removed }: { readonly texts: readonly PageText[]; readonly removed: readonly RemovalKind[] },
  workingChanged: boolean,
  unread?: readonly PageIndex[],
): void {
  const marks = placed(document.marks, texts);
  const visible = placed(document.visible, texts);
  const start = document.draft?.start;
  const began = start && { marks: placed(start.marks, texts), visible: placed(start.visible, texts) };
  const startMoved = start !== undefined && began !== undefined && (began.marks.marks !== start.marks || began.visible.marks !== start.visible);
  // A lost visible place is listed as lost too; it blocks nothing (docs/designs/phased-workbench.md, section 3, rule 9).
  const lost = [...marks.lost, ...visible.lost];
  const startLost = began && [...began.marks.lost, ...began.visible.lost];
  host.dispatch({ type: "documentPrepared", document: document.id, removed, lost, ...(startLost && { startLost }), ...(unread !== undefined && { unread }) });
  if (workingChanged || marks.marks !== document.marks || visible.marks !== document.visible || startMoved) {
    const placedStart = start && began && { ...start, marks: began.marks.marks, visible: began.visible.marks };
    host.change({ type: "reanchored", document: document.id, marks: marks.marks, visible: visible.marks, ...(placedStart && { start: placedStart }), workingChanged });
  }
  host.prepared(document.id, texts);
}

/**
 * Why the worker refused to prepare a document again; any failure that is not the reader's own
 * counts as preparation failing, and so do an image file's refusals, which say why a file is not added.
 */
const readerCode = (code: string): ReaderErrorCode => {
  const known = readerErrorCodes.find((each) => each === code);
  return known === undefined || known === "image-too-large" || known === "image-frames" ? "prepare-failed" : known;
};

/**
 * The update: `update()` prepares again, one at a time, every document whose files in the tag
 * folder are missing or damaged, then saves the project. One that fails is marked failed, and the
 * rest carry on. A second call while one runs waits for it; `settled` resolves once none runs.
 */
export function updaterOf(host: UpdateHost) {
  const { store, folder, preparers, view, dispatch } = host;
  let underWay: Promise<void> | undefined;

  /**
   * A joined document with stored words gets our layer again on its prepared copy, written by the
   * OCR worker from the words with no engine (T19); its marks are then placed on the text after the
   * layer. When the step fails its checks, the prepared copy is kept and every page with pictures is
   * named as not read. A worker that gave no answer fails the preparation, so nothing is saved
   * without the layer and the next update tries again. A document still being read is only prepared
   * again: its reading starts again at step 1.
   */
  async function withLayer(document: ProjectDocument, prepared: PreparedFiles): Promise<{ readonly files: PreparedFiles; readonly unread?: readonly PageIndex[] }> {
    if (document.ocr === "pending") return { files: prepared };
    const withPictures = pagesWithPictures(prepared.reading.pictures ?? []);
    const stored = await readOcrPages(store, folder, document.id, withPictures);
    const words = layerWords(stored, prepared.reading.texts.length);
    if (!words.some((page) => page.length > 0)) return { files: prepared };
    const layered = await layerStep(document.id, prepared, words);
    if (layered === "dropped" || layered === "worker-failed") throw new Error("The OCR worker gave no answer");
    if (typeof layered === "string") return { files: prepared, unread: withPictures };
    for (const [path, content] of unplacedWrites(folder, document.id, stored, layered.unplaced)) host.file(path, content);
    const [first, ...rest] = layered.texts;
    if (first === undefined) return { files: prepared, unread: withPictures };
    return { files: { ...prepared, preparedBytes: layered.bytes, reading: { ...prepared.reading, texts: [first, ...rest] } } };
  }

  /** The layer step in the OCR worker once no model stage runs; a model stage that starts during it ends it, and it starts again once that stage ends (T17). */
  async function layerStep(document: DocumentId, prepared: PreparedFiles, words: readonly (readonly PageWord[])[]): ReturnType<OcrClient["layer"]> {
    for (;;) {
      const stage = host.modelStage();
      if (stage !== undefined) {
        await stage;
        continue;
      }
      const opened = await host.ocr.open(document, prepared.preparedBytes, prepared.reading.pictures ?? []);
      const answer = opened === "opened" && host.modelStage() === undefined ? await host.ocr.layer(document, words) : opened;
      host.ocr.close(document);
      if (answer === "opened" || (answer === "dropped" && host.modelStage() !== undefined)) continue;
      return answer;
    }
  }

  async function reprepare(document: ProjectDocument): Promise<void> {
    const failed = (code: ReaderErrorCode) => dispatch({ type: "preparationFailed", document: document.id, code });
    const original = await findOriginal(store, folder, document);
    if (original === undefined) return failed("open-failed");
    // What was stored before, read on its own: the files may be here in part.
    const [texts, working] = await Promise.all([
      readTexts(store, folder, READER_TAG, document).catch(() => undefined),
      readWorking(store, folder, READER_TAG, document).catch(() => undefined),
    ]);
    const removedBefore = texts === undefined || typeof texts === "string" ? undefined : texts.removed;
    const prepared = await prepareOriginal(original, document.format, preparers, () => readUnlocked(store, folder, document.id));
    if ("code" in prepared) return failed(readerCode(prepared.code));
    const { files, unread } = await withLayer(document, prepared);
    try {
      await savePrepared(store, folder, READER_TAG, document.id, files);
    } catch {
      return failed("prepare-failed");
    }
    const workingChanged =
      working === undefined || removedBefore === undefined || !sameKinds(removedBefore, files.removed) || (await sha256(working)) !== (await sha256(files.preparedBytes));
    // The record may have changed while the worker prepared, so the marks placed are its latest.
    const project = view()?.parts.record.present.project;
    const latest = project && everyDocument(project).find(({ id }) => id === document.id);
    if (latest !== undefined) anchorDocument(host, latest, { texts: files.reading.texts, removed: files.removed }, workingChanged, unread);
  }

  async function run(): Promise<void> {
    const remade = new Set<DocumentId>();
    // The queue starts again only once this has settled (T13); an answer in flight is dropped (T16).
    await host.pauseReading();
    try {
      const project = view()?.parts.record.present.project;
      for (const document of project === undefined ? [] : everyDocument(project)) {
        if ((await preparedFilesOf(store, folder, document).catch(() => undefined)) !== undefined) continue;
        remade.add(document.id);
        await reprepare(document).catch(() => dispatch({ type: "preparationFailed", document: document.id, code: "prepare-failed" }));
      }
    } finally {
      dispatch({ type: "updateFinished" });
      await host.flush();
      host.updated(remade);
      host.resumeReading();
    }
  }

  return {
    update(): Promise<void> {
      underWay ??= new Promise<void>((resolve) => dispatch({ type: "updateStarted" }, () => resolve(run()))).finally(() => {
        underWay = undefined;
      });
      return underWay;
    },
    settled: () => underWay ?? Promise.resolve(),
  };
}
