import type { RestoredPdf } from "../../api/facade";
import type { Pixels } from "../../model/document";
import type { PageIndex } from "../../model/geometry";
import type { RestoreRecord } from "../../model/restore";
import { isFileNumber, READER_TAG, type FileNumber, type PdfReply, type PdfRequest } from "../../pdf-protocol/messages";
import { parsePdfReply } from "../../pdf-protocol/parse";
import type { ClientError } from "../pdf-client/errors";
import type { WorkerChannel } from "../ports";

/**
 * The engine-side client for the restore worker: a PDF worker of its own, started from the same
 * script as the project's (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7). It
 * does not report to the engine's worker status, so a file that stops it leaves the project's
 * worker and documents as they are.
 */
export interface RestoreClient {
  /** Restores the AI's PDF in `bytes`, whose array is left as it was, and keeps it open in the worker. */
  restore(bytes: Uint8Array, records: readonly RestoreRecord[]): Promise<RestoredPdf | ClientError>;
  /** Draws a page of a restored PDF that is open. */
  page(id: RestoredPdf["id"], page: PageIndex, scale: number): Promise<Pixels | ClientError>;
  /** Closes a restored PDF; the worker ends once no restored PDF is open and no restore runs. */
  close(id: RestoredPdf["id"]): void;
  /** Ends the worker, if one runs, and settles what waits on it. */
  stop(): void;
}

type Waiting =
  | { readonly kind: "restore"; readonly id: FileNumber; readonly settle: (answer: RestoredPdf | ClientError) => void }
  | { readonly kind: "page"; readonly id: FileNumber; readonly page: PageIndex; readonly settle: (answer: Pixels | ClientError) => void };

/** A worker the client started: its channel, what is held until it says it is ready, and the restored PDFs it keeps open. */
interface Started {
  readonly channel: WorkerChannel;
  held: [PdfRequest, ArrayBuffer[]][] | undefined;
  readonly open: Set<FileNumber>;
  readonly waiting: Waiting[];
}

// A restore the worker could not finish, because it stopped, could not start or sent nonsense: the
// file could not be written. A page asked of a stopped worker can no longer be drawn.
const failed: ClientError = { code: "restore-failed" };
const stopped: ClientError = { code: "worker-stopped" };

/** The restore client over the workers `start` makes: one at a time, started at the first restore. */
export function restoreClient(start: () => WorkerChannel): RestoreClient {
  let worker: Started | undefined;
  let last = 0;

  function end(): void {
    const ended = worker;
    worker = undefined;
    if (ended === undefined) return;
    ended.channel.terminate();
    for (const each of ended.waiting.splice(0)) each.settle(each.kind === "restore" ? failed : stopped);
  }

  /** Ends the worker once it keeps nothing open and nothing waits on it. */
  function endIfIdle(started: Started): void {
    if (worker === started && started.open.size === 0 && started.waiting.length === 0) end();
  }

  function post(started: Started, request: PdfRequest, transfer: ArrayBuffer[] = []): void {
    if (started.held !== undefined) started.held.push([request, transfer]);
    else started.channel.post(request, transfer);
  }

  /** Takes the oldest request about `id` that `fits`. */
  function take(started: Started, id: FileNumber, fits: (each: Waiting) => boolean): Waiting | undefined {
    const at = started.waiting.findIndex((each) => each.id === id && fits(each));
    return at === -1 ? undefined : started.waiting.splice(at, 1)[0];
  }

  function receive(started: Started, reply: PdfReply): void {
    switch (reply.type) {
      case "ready":
        // A worker of another build reads PDFs otherwise than this one.
        if (reply.readerTag !== READER_TAG) {
          end();
          return;
        }
        for (const [request, transfer] of started.held ?? []) started.channel.post(request, transfer);
        started.held = undefined;
        return;
      case "restored": {
        const request = take(started, reply.file, (each) => each.kind === "restore");
        if (request?.kind !== "restore") break;
        started.open.add(reply.file);
        request.settle({ id: reply.file, pages: reply.pages, bytes: new Uint8Array(reply.bytes), count: reply.count });
        return;
      }
      case "rendered": {
        const request = take(started, reply.file, (each) => each.kind === "page" && each.page === reply.page);
        if (request?.kind !== "page") break;
        request.settle(reply.image);
        // Its PDF may have been closed while the page was drawn.
        endIfIdle(started);
        return;
      }
      case "error":
        if (reply.file === undefined) break;
        take(started, reply.file, () => true)?.settle(reply.error);
        endIfIdle(started);
        return;
      default:
        break;
    }
    // Anything else answers nothing the restore worker was asked.
    end();
  }

  /** The worker, started now if none runs; undefined if it cannot start. */
  function workerOf(): Started | undefined {
    if (worker !== undefined) return worker;
    let channel: WorkerChannel;
    try {
      channel = start();
    } catch {
      return undefined;
    }
    const started: Started = { channel, held: [], open: new Set(), waiting: [] };
    const ifCurrent = (then: () => void) => {
      if (worker === started) then();
    };
    channel.onMessage((data) =>
      ifCurrent(() => {
        const reply = parsePdfReply(data);
        if (reply === undefined) end();
        else receive(started, reply);
      }),
    );
    channel.onMessageError(() => ifCurrent(end));
    channel.onError(() => ifCurrent(end));
    worker = started;
    return started;
  }

  return {
    restore(bytes, records) {
      const id = last + 1;
      const started = workerOf();
      if (started === undefined || !isFileNumber(id)) return Promise.resolve(failed);
      last = id;
      // Sent as a copy, so the caller's array is not detached.
      const copy = bytes.slice().buffer;
      return new Promise((settle) => {
        started.waiting.push({ kind: "restore", id, settle });
        post(started, { type: "restore", file: id, bytes: copy, records }, [copy]);
      });
    },
    page(id, page, scale) {
      const started = worker;
      if (started === undefined || !isFileNumber(id) || !started.open.has(id)) return Promise.resolve(stopped);
      return new Promise((settle) => {
        started.waiting.push({ kind: "page", id, page, settle });
        post(started, { type: "restorePage", file: id, page, scale });
      });
    },
    close(id) {
      const started = worker;
      if (started === undefined || !isFileNumber(id) || !started.open.delete(id)) return;
      post(started, { type: "restoreClose", file: id });
      endIfIdle(started);
    },
    stop: end,
  };
}
