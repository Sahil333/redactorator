import type { EngineState } from "../../api/state";
import type { CheckReport } from "../../model/check";
import type { Appearance, DocumentModel, Edit, ImageFormat, OcrRange, PageText, Pixels, Source, WrittenStandIn } from "../../model/document";
import type { PageIndex } from "../../model/geometry";
import {
  isAttemptNumber,
  isFileNumber,
  isMatchNumber,
  isPreparationNumber,
  READER_TAG,
  type AttemptNumber,
  type DocumentFound,
  type FileNumber,
  type MatchNumber,
  type PreparationNumber,
  type PdfError,
  type PdfReply,
  type PdfRequest,
  type TriedAnswer,
} from "../../pdf-protocol/messages";
import { parsePdfReply } from "../../pdf-protocol/parse";
import type { WorkerChannel } from "../ports";
import type { PreparedFiles } from "../stored/projects";
import type { ClientError, ClientErrorCode } from "./errors";
import { notRunning, Waiting } from "./waiting";

export interface WorkerStatus {
  readonly state: EngineState["worker"]["status"];
  readonly error?: ClientError;
}

/** A cleaned file the worker wrote and gave out, the stand-ins it holds, and what its check found. */
interface Applied {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly model: DocumentModel;
  readonly written: readonly WrittenStandIn[];
  readonly warnings: CheckReport;
}

/** The PDF worker's requests. `render`, `text` and `apply` act on the document opened last, and are refused once it is closed. */
export interface PdfClient {
  /** Calls `listener` now with the current status, then on each change, until the returned function is called. */
  onStatus(listener: (status: WorkerStatus) => void): () => void;
  /** Starts the worker, if no request has started it yet. */
  start(): void;
  /** Makes the file's working copy and reads it; the caller's bytes are left as they were. */
  prepare(bytes: Uint8Array): Promise<PreparedFiles | ClientError>;
  /** Whether `password` opens the file, or with none whether it needs one; the caller's bytes are left as they were. */
  tryPassword(bytes: Uint8Array, password?: string): Promise<TriedAnswer | ClientError>;
  /** The file without its password, or why it could not be made; the caller's bytes are left as they were. */
  unlock(bytes: Uint8Array, password: string): Promise<Uint8Array<ArrayBuffer> | ClientError>;
  /** Every place each key is in each document's text. */
  match(keys: readonly string[], documents: readonly { readonly texts: readonly PageText[] }[]): Promise<readonly DocumentFound[] | ClientError>;
  open(bytes: Uint8Array, ocr: readonly (readonly OcrRange[])[]): Promise<DocumentModel | ClientError>;
  /** Lets go of the document opened last, as one that is no PDF opens: nothing draws or writes it from then on. */
  close(): void;
  render(source: Source, page: PageIndex, scale: number): Promise<Pixels | ClientError>;
  text(page: PageIndex): Promise<PageText | ClientError>;
  /** Writes the output, checks it and keeps it open, so `render` can draw it. */
  apply(edits: readonly Edit[], appearance: Appearance, hadLayer: boolean): Promise<Applied | ClientError>;
  /** Keeps open as the output, so `render` can draw it, a file `apply` made earlier for the open document. */
  show(bytes: Uint8Array): Promise<ClientError | undefined>;
  /** Wraps an image file's pixels as a one-page PDF and prepares it, as `prepare` does a file (docs/designs/ocr-and-images.md, T38). */
  wrap(image: Pixels): Promise<PreparedFiles | ClientError>;
  /** The output `apply` made, drawn at one pixel a point, and written as a PNG or a JPEG; for a WebP, the pixels alone (T39). */
  encode(format: ImageFormat): Promise<Encoded | ClientError>;
  /** A WebP file without the colour profile Chrome's encoder adds (T39). */
  cutProfile(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | ClientError>;
}

/** An image file's cleaned page as drawn, and its file in PNG or JPEG; for a JPEG, the working copy drawn the same way. */
export interface Encoded {
  readonly image: Pixels;
  readonly bytes?: Uint8Array<ArrayBuffer>;
  readonly before?: Pixels;
}

/** A request about an open file, waiting for its answer. `about` is what the answer names besides the file. */
type FileRequest = { readonly file: FileNumber; readonly about: string } & (
  | { readonly kind: "open"; readonly settle: (answer: DocumentModel | ClientError) => void }
  | { readonly kind: "render"; readonly settle: (answer: Pixels | ClientError) => void }
  | { readonly kind: "text"; readonly settle: (answer: PageText | ClientError) => void }
  | { readonly kind: "apply"; readonly settle: (answer: Applied | ClientError) => void }
  | { readonly kind: "show"; readonly settle: (answer: ClientError | undefined) => void }
  | { readonly kind: "encode"; readonly settle: (answer: Encoded | ClientError) => void }
  | { readonly kind: "cut"; readonly settle: (answer: Uint8Array<ArrayBuffer> | ClientError) => void }
);

const staleHandle: ClientError = { code: "stale-handle" };

const renderAbout = (source: Source, page: PageIndex) => `${source}:${page}`;
const textAbout = (page: PageIndex) => `${page}`;

export function pdfClient(startWorker: () => WorkerChannel): PdfClient {
  let status: WorkerStatus = { state: "unstarted" };
  // Started by the first request or by `start`, so a page that never needs MuPDF never loads it.
  let channel: WorkerChannel | undefined;
  const listeners = new Set<(status: WorkerStatus) => void>();
  // The worker listens only once MuPDF has loaded; anything sent before it says so would be lost.
  let held: [PdfRequest, ArrayBuffer[]][] | undefined = [];
  let latestFile = 0;
  let isClosed = false;
  const preparations = new Waiting<PreparationNumber, PreparedFiles>(isPreparationNumber);
  const attempts = new Waiting<AttemptNumber, TriedAnswer>(isAttemptNumber);
  const unlocks = new Waiting<AttemptNumber, Uint8Array<ArrayBuffer>>(isAttemptNumber);
  const matches = new Waiting<MatchNumber, readonly DocumentFound[]>(isMatchNumber);
  // Oldest first. The worker answers in the order it is asked, so the oldest that fits an answer is the one it answers.
  const asked: FileRequest[] = [];

  function setStatus(next: WorkerStatus) {
    status = next;
    for (const listener of listeners) listener(next);
  }

  function doneApplying() {
    if (status.state === "applying") setStatus({ state: "ready" });
  }

  function stop(code: ClientErrorCode) {
    // Fail closed: nothing the worker sends later can land, and its copy of the document is freed.
    channel?.terminate();
    const error: ClientError = { code };
    setStatus({ state: "stopped", error });
    preparations.stop(error);
    attempts.stop(error);
    unlocks.stop(error);
    matches.stop(error);
    for (const request of asked.splice(0)) request.settle(error);
  }

  function post(request: PdfRequest, transfer: ArrayBuffer[] = []) {
    const to = start();
    if (held !== undefined) held.push([request, transfer]);
    else to.post(request, transfer);
  }

  function take<K extends FileRequest["kind"]>(kind: K, file: FileNumber, about = ""): Extract<FileRequest, { readonly kind: K }> | undefined {
    const request = asked.find(
      (each): each is Extract<FileRequest, { readonly kind: K }> => each.kind === kind && each.file === file && each.about === about,
    );
    if (request !== undefined) asked.splice(asked.indexOf(request), 1);
    return request;
  }

  function takeOldest(file: FileNumber): FileRequest | undefined {
    const index = asked.findIndex((each) => each.file === file);
    return index === -1 ? undefined : asked.splice(index, 1)[0];
  }

  /** Asks about the document opened last; with no document open, there is nothing to ask about. */
  function aboutOpenFile<T>(ask: (file: FileNumber, settle: (answer: T | ClientError) => void) => void): Promise<T | ClientError> {
    const file = latestFile;
    if (status.state === "stopped") return Promise.resolve(notRunning);
    if (isClosed || !isFileNumber(file)) return Promise.resolve(staleHandle);
    return new Promise((settle) => ask(file, settle));
  }

  function ready(from: WorkerChannel) {
    setStatus({ state: "ready" });
    for (const [request, transfer] of held ?? []) from.post(request, transfer);
    held = undefined;
  }

  // An answer about a document closed, or opened before the last one, is of no use to whoever asked.
  const isStale = (file: FileNumber) => isClosed || file !== latestFile;

  function answerAboutFile(reply: Extract<PdfReply, { readonly type: "opened" | "rendered" | "text" | "applied" | "shown" | "encoded" | "cut" }>) {
    const stale = isStale(reply.file);
    switch (reply.type) {
      case "opened":
        take("open", reply.file)?.settle(stale ? staleHandle : reply.document);
        break;
      case "rendered":
        take("render", reply.file, renderAbout(reply.source, reply.page))?.settle(stale ? staleHandle : reply.image);
        break;
      case "text":
        take("text", reply.file, textAbout(reply.page))?.settle(stale ? staleHandle : reply.text);
        break;
      case "applied":
        if (!stale) doneApplying();
        take("apply", reply.file)?.settle(stale ? staleHandle : { bytes: new Uint8Array(reply.bytes), model: reply.output, written: reply.written, warnings: reply.warnings });
        break;
      case "shown":
        take("show", reply.file)?.settle(stale ? staleHandle : undefined);
        break;
      default:
        answerImage(reply, stale);
    }
  }

  /** The answers that make an image file's cleaned file. */
  function answerImage(reply: Extract<PdfReply, { readonly type: "encoded" | "cut" }>, stale: boolean) {
    if (reply.type === "cut") {
      take("cut", reply.file)?.settle(stale ? staleHandle : new Uint8Array(reply.bytes));
      return;
    }
    const { image, bytes, before } = reply;
    take("encode", reply.file)?.settle(stale ? staleHandle : { image, ...(bytes !== undefined && { bytes: new Uint8Array(bytes) }), ...(before !== undefined && { before }) });
  }

  function failAboutFile(file: FileNumber, error: PdfError) {
    const stale = isStale(file);
    const request = takeOldest(file);
    // Ending the apply on another request's error would let a second apply start while it runs (issue #23).
    if (!stale && request?.kind === "apply") doneApplying();
    if (request !== undefined) request.settle(stale ? staleHandle : error);
    // It answers nothing asked, but it is about the open document, so it is still shown.
    else if (!stale) setStatus({ state: status.state, error });
  }

  /** The worker could not read a request, so it cannot say which one failed. */
  function unknownRequest(message: string | undefined) {
    const state = status.state === "applying" ? "ready" : status.state;
    setStatus({ state, error: { code: "unknown-request", ...(message === undefined ? {} : { message }) } });
  }

  function receive(reply: PdfReply, from: WorkerChannel) {
    switch (reply.type) {
      case "ready":
        // A worker of another build would read and prepare documents otherwise than this one stores them.
        if (reply.readerTag === READER_TAG) ready(from);
        else stop("unexpected-reply");
        break;
      case "prepared":
        preparations.answer(reply.preparation, { preparedBytes: new Uint8Array(reply.preparedBytes), reading: reply.reading, removed: reply.removed });
        break;
      case "refused":
        preparations.answer(reply.preparation, reply.error);
        break;
      case "tried":
        attempts.answer(reply.attempt, reply.answer);
        break;
      case "unlocked":
        unlocks.answer(reply.attempt, new Uint8Array(reply.bytes));
        break;
      case "not-unlocked":
        unlocks.answer(reply.attempt, reply.error);
        break;
      case "matched":
        matches.answer(reply.match, reply.found);
        break;
      case "error":
        if (reply.file === undefined) unknownRequest(reply.error.message);
        else failAboutFile(reply.file, reply.error);
        break;
      case "restored":
        // Only the restore worker is asked to restore.
        stop("unexpected-reply");
        break;
      default:
        answerAboutFile(reply);
    }
  }

  function start(): WorkerChannel {
    if (channel !== undefined) return channel;
    const begun = startWorker();
    channel = begun;
    begun.onMessage((data) => {
      const reply = parsePdfReply(data);
      if (reply === undefined) stop("unexpected-reply");
      else receive(reply, begun);
    });
    begun.onMessageError(() => stop("unreadable-reply"));
    begun.onError(() => stop("worker-stopped"));
    setStatus({ state: "starting" });
    return begun;
  }

  return {
    onStatus(listener) {
      listeners.add(listener);
      listener(status);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      start();
    },
    prepare(bytes) {
      // Sent as a copy, so the caller's array is not detached.
      const copy = bytes.slice().buffer;
      return preparations.ask((preparation) => post({ type: "prepare", preparation, bytes: copy }, [copy]));
    },
    tryPassword(bytes, password) {
      const copy = bytes.slice().buffer;
      return attempts.ask((attempt) => post({ type: "tryPassword", attempt, bytes: copy, ...(password !== undefined && { password }) }, [copy]));
    },
    unlock(bytes, password) {
      const copy = bytes.slice().buffer;
      return unlocks.ask((attempt) => post({ type: "unlock", attempt, bytes: copy, password }, [copy]));
    },
    match(keys, documents) {
      const pages = documents.map(({ texts }) => texts.map((text) => text.chars.map((char) => char.c)));
      return matches.ask((match) => post({ type: "match", match, keys, documents: pages }));
    },
    open(bytes, ocr) {
      const file = latestFile + 1;
      if (status.state === "stopped" || !isFileNumber(file)) return Promise.resolve(notRunning);
      latestFile = file;
      isClosed = false;
      // An apply still under way was for the document being left: its answer will be stale.
      doneApplying();
      const copy = bytes.slice().buffer;
      return new Promise((settle) => {
        asked.push({ kind: "open", file, about: "", settle });
        post({ type: "open", file, bytes: copy, ocr }, [copy]);
      });
    },
    close() {
      isClosed = true;
      doneApplying();
    },
    render(source, page, scale) {
      return aboutOpenFile<Pixels>((file, settle) => {
        asked.push({ kind: "render", file, about: renderAbout(source, page), settle });
        post({ type: "render", file, source, page, scale });
      });
    },
    text(page) {
      return aboutOpenFile<PageText>((file, settle) => {
        asked.push({ kind: "text", file, about: textAbout(page), settle });
        post({ type: "text", file, page });
      });
    },
    apply(edits, appearance, hadLayer) {
      return aboutOpenFile<Applied>((file, settle) => {
        setStatus({ state: "applying" });
        asked.push({ kind: "apply", file, about: "", settle });
        post({ type: "apply", file, edits, appearance, hadLayer });
      });
    },
    show(bytes) {
      return aboutOpenFile<undefined>((file, settle) => {
        // Sent as a copy, so the engine's kept file is not detached.
        const copy = bytes.slice().buffer;
        asked.push({ kind: "show", file, about: "", settle });
        post({ type: "show", file, bytes: copy }, [copy]);
      });
    },
    wrap(image) {
      return preparations.ask((preparation) => post({ type: "wrap", preparation, image }, [image.rgba.buffer]));
    },
    encode(format) {
      return aboutOpenFile<Encoded>((file, settle) => {
        asked.push({ kind: "encode", file, about: "", settle });
        post({ type: "encode", file, format });
      });
    },
    cutProfile(bytes) {
      return aboutOpenFile<Uint8Array<ArrayBuffer>>((file, settle) => {
        const copy = bytes.slice().buffer;
        asked.push({ kind: "cut", file, about: "", settle });
        post({ type: "cutProfile", file, bytes: copy }, [copy]);
      });
    },
  };
}
