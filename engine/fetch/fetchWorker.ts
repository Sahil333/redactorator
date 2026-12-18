// The Web Worker entry of the download (docs/designs/model-stage.md, Technical Plan, section 11):
// the only file in the engine that calls `fetch`. The app's account client, `app/account/client.ts`,
// is the only other caller. It fetches `model-files.json`, the app's
// own file, and each piece that file lists, each with a plain GET that carries no credentials and
// no referrer. It is never sent anything from a document: its requests carry a step's name only.
import { privateStore } from "../browser-store/store";
import type { FetchErrorCode, FetchReply, ListedPiece, ModelFiles } from "../fetch-protocol/messages";
import { parseFetchRequest, parseModelFiles } from "../fetch-protocol/parse";
import { answer, type DownloadHost } from "./download";

const plain: RequestInit = { credentials: "omit", referrerPolicy: "no-referrer" };

/** How often, at most, the bytes received of a piece are told while it arrives. */
const RECEIVED_EVERY_MS = 250;

/**
 * The piece's bytes, or a failure: an HTTP error, a connection that fails, more or fewer bytes
 * than the piece's size, or `stallSeconds` with no bytes. `received` is told the bytes received so
 * far while they arrive, at most once each `RECEIVED_EVERY_MS`.
 */
async function fetchPiece(piece: ListedPiece, stallSeconds: number, received: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer> | { readonly status?: number }> {
  const stopped = new AbortController();
  let stall = setTimeout(() => stopped.abort(), stallSeconds * 1000);
  try {
    const response = await fetch(piece.address, { ...plain, signal: stopped.signal });
    if (!response.ok || response.body === null) return { status: response.status };
    const bytes = new Uint8Array(piece.size);
    let at = 0;
    const reader = response.body.getReader();
    let told = performance.now();
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      clearTimeout(stall);
      stall = setTimeout(() => stopped.abort(), stallSeconds * 1000);
      if (at + read.value.length > piece.size) return {};
      bytes.set(read.value, at);
      at += read.value.length;
      if (performance.now() - told >= RECEIVED_EVERY_MS) {
        told = performance.now();
        received(at);
      }
    }
    return at === piece.size ? bytes : {};
  } catch {
    return {};
  } finally {
    clearTimeout(stall);
    stopped.abort();
  }
}

/** The list of pieces, or undefined when it could not be had; asked again at the next request. */
async function modelFiles(): Promise<ModelFiles | undefined> {
  try {
    const response = await fetch("/model-files.json", plain);
    return response.ok ? parseModelFiles(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

const reply = (message: FetchReply) => postMessage(message);

let files = modelFiles();
let host: Promise<DownloadHost> | undefined;

/** What the steps are given; or why there is nothing to give, when the list or the store could not be had. */
async function hostOf(): Promise<DownloadHost | FetchErrorCode> {
  const listed = await files;
  if (listed === undefined) {
    files = modelFiles();
    return "fetch-failed";
  }
  host ??= privateStore().then((store) => ({
    store,
    files: listed,
    fetchPiece: (piece, received) => fetchPiece(piece, listed.stallSeconds, received),
    isFull: (error) => error instanceof DOMException && error.name === "QuotaExceededError",
    reply,
  }));
  try {
    return await host;
  } catch {
    host = undefined;
    return "storage-failed";
  }
}

// One request at a time, in the order sent.
let queue = Promise.resolve();

/** A message it cannot read is a fault: it throws, and the core sees the worker fail. */
addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = parseFetchRequest(event.data);
  if (request === undefined) throw new Error("The download worker was sent a message it cannot read");
  queue = queue.then(async () => {
    const ready = await hostOf();
    if (typeof ready === "string") reply({ type: "failed", code: ready });
    else await answer(ready, request);
  });
});
