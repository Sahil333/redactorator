import type { PageText, Picture } from "../../model/document";
import type { OcrEngineErrorCode } from "../../model/errors";
import type { PageIndex } from "../../model/geometry";
import type { DocumentId } from "../../model/project";
import { isOcrRequestNumber, type OcrReply, type OcrRequest, type OcrRequestNumber, type OcrStamp, type PageWord, type ReadOutcome, type Unplaced } from "../../ocr-protocol/messages";
import { parseOcrReply } from "../../ocr-protocol/parse";
import type { WorkerChannel } from "../ports";

/**
 * Why a request has no answer: the Session stopped waiting for it (`drop`), so its answer will be
 * dropped when it comes; or the worker failed, could not start, or sent something it cannot read.
 */
export type NoAnswer = "dropped" | "worker-failed";

/** The working copy with our layer, every page's text, and the words left out of the layer. */
export interface Layered {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly texts: readonly PageText[];
  readonly unplaced: readonly Unplaced[];
}

/**
 * The engine-side client for the OCR worker (docs/designs/ocr-and-images.md, T13): one request at
 * a time, each with a number of its own. It starts the worker with the first request, and a new
 * one after the worker failed or was ended.
 */
export interface OcrClient {
  open(document: DocumentId, bytes: Uint8Array, pictures: readonly (readonly Picture[])[]): Promise<"opened" | NoAnswer>;
  /** Loads the engine, which runs its self-test: its stamp, or why it could not be used. */
  engine(): Promise<{ readonly stamp: OcrStamp } | { readonly failed: OcrEngineErrorCode } | NoAnswer>;
  page(document: DocumentId, page: PageIndex): Promise<{ readonly words: readonly PageWord[]; readonly outcome: ReadOutcome } | NoAnswer>;
  layer(document: DocumentId, pages: readonly (readonly PageWord[])[]): Promise<Layered | "layer-failed" | NoAnswer>;
  close(document: DocumentId): void;
  /** Whether the worker alive now holds an engine. */
  hasEngine(): boolean;
  /** Stops waiting for the answer in flight: it resolves now as "dropped", and its answer is dropped when it comes. */
  drop(): void;
  /** Ends the worker, if one is alive; a request in flight resolves as "dropped". */
  end(): void;
}

interface Waiting {
  readonly request: OcrRequestNumber;
  readonly settle: (reply: OcrReply | NoAnswer) => void;
}

/** The OCR client over the workers `start` makes. */
export function ocrClient(start: () => WorkerChannel): OcrClient {
  let channel: WorkerChannel | undefined;
  // The worker listens only once MuPDF has loaded; what is sent before it says so waits here.
  let held: [OcrRequest, ArrayBuffer[]][] | undefined;
  let engineLoaded = false;
  let requests = 0;
  let waiting: Waiting | undefined;

  function settle(answer: OcrReply | NoAnswer): void {
    const now = waiting;
    waiting = undefined;
    now?.settle(answer);
  }

  function failed(own: WorkerChannel): void {
    if (channel !== own) return;
    own.terminate();
    channel = undefined;
    held = undefined;
    engineLoaded = false;
    settle("worker-failed");
  }

  function received(own: WorkerChannel, data: unknown): void {
    if (channel !== own) return;
    const reply = parseOcrReply(data);
    if (reply === undefined) failed(own);
    else if (reply.type === "ready") {
      for (const [request, transfer] of held ?? []) own.post(request, transfer);
      held = undefined;
    }
    // An answer to a request no longer waited for is dropped (T16).
    else if (reply.request === waiting?.request) settle(reply);
  }

  function worker(): WorkerChannel | undefined {
    if (channel !== undefined) return channel;
    let own: WorkerChannel;
    try {
      own = start();
    } catch {
      return undefined;
    }
    channel = own;
    held = [];
    own.onMessage((data) => received(own, data));
    own.onMessageError(() => failed(own));
    own.onError(() => failed(own));
    return own;
  }

  function send(to: WorkerChannel, request: OcrRequest, transfer: ArrayBuffer[] = []): void {
    if (held !== undefined) held.push([request, transfer]);
    else to.post(request, transfer);
  }

  function ask(make: (request: OcrRequestNumber) => OcrRequest, transfer: ArrayBuffer[] = []): Promise<OcrReply | NoAnswer> {
    const to = worker();
    const request = requests + 1;
    if (to === undefined || !isOcrRequestNumber(request)) return Promise.resolve("worker-failed");
    requests = request;
    // One request at a time: one still waited for is dropped.
    settle("dropped");
    return new Promise((resolve) => {
      waiting = { request, settle: resolve };
      send(to, make(request), transfer);
    });
  }

  /** Whatever answer is not the one `kind` expects is the worker's fault. */
  function expect<T>(answer: OcrReply | NoAnswer, take: (reply: OcrReply) => T | undefined): T | NoAnswer {
    if (typeof answer === "string") return answer;
    const taken = take(answer);
    if (taken !== undefined) return taken;
    if (channel !== undefined) failed(channel);
    return "worker-failed";
  }

  return {
    async open(document, bytes, pictures) {
      const copy = bytes.slice().buffer;
      const answer = await ask((request) => ({ type: "open", request, document, bytes: copy, pictures }), [copy]);
      return expect(answer, (reply) => (reply.type === "opened" ? ("opened" as const) : undefined));
    },
    async engine() {
      const answer = await ask((request) => ({ type: "engine", request }));
      return expect(answer, (reply) => {
        if (reply.type === "engineReady") {
          engineLoaded = true;
          return { stamp: reply.stamp };
        }
        return reply.type === "engineFailed" ? { failed: reply.code } : undefined;
      });
    },
    async page(document, page) {
      const answer = await ask((request) => ({ type: "page", request, document, page }));
      return expect(answer, (reply) => (reply.type === "words" ? { words: reply.words, outcome: reply.outcome } : undefined));
    },
    async layer(document, pages) {
      const answer = await ask((request) => ({ type: "layer", request, document, pages }));
      return expect(answer, (reply): Layered | "layer-failed" | undefined => {
        if (reply.type === "layerFailed") return "layer-failed";
        return reply.type === "layered" ? { bytes: new Uint8Array(reply.bytes), texts: reply.texts, unplaced: reply.unplaced } : undefined;
      });
    },
    close(document) {
      if (channel !== undefined) send(channel, { type: "close", document });
    },
    hasEngine: () => channel !== undefined && engineLoaded,
    drop: () => settle("dropped"),
    end() {
      const own = channel;
      channel = undefined;
      held = undefined;
      engineLoaded = false;
      own?.terminate();
      settle("dropped");
    },
  };
}
