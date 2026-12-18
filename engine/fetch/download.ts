// The download worker's steps (docs/designs/model-stage.md, Technical Plan, section 11): status,
// agree, download, check and remove. What needs the worker's own interfaces, fetching a piece with
// its stall timer and telling a full disk from another failed write, is given by fetchWorker.ts.
import type { FetchErrorCode, FetchReply, FetchRequest, KeptBytes, ListedPiece, ModelFiles } from "../fetch-protocol/messages";
import { sha256 } from "../storage/hash";
import type { Store } from "../storage/store";

export interface DownloadHost {
  readonly store: Store;
  readonly files: ModelFiles;
  /**
   * The piece's bytes, exactly its size; or a failure, with the HTTP status when there was one.
   * `received` is told the bytes received so far as they arrive, at most a few times a second.
   */
  fetchPiece(piece: ListedPiece, received: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer> | { readonly status?: number }>;
  /** Whether a write failed for want of space. */
  isFull(error: unknown): boolean;
  reply(reply: FetchReply): void;
}

/** A step that ends early with its failure's code; of a download, with the bytes it kept. */
class Failed extends Error {
  constructor(
    readonly code: FetchErrorCode,
    readonly status?: number,
    readonly kept?: KeptBytes,
  ) {
    super(code);
  }
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** The files directly in `folder`; none when it was never made. Asking makes no folder. */
async function filesIn(store: Store, folder: string): Promise<readonly string[]> {
  let parent = "";
  for (const name of folder.split("/")) {
    if (!(await store.folders(parent)).includes(name)) return [];
    parent = parent === "" ? name : `${parent}/${name}`;
  }
  return store.files(folder);
}

const isStored = async (store: Store, path: string) => (await store.read(path)) !== undefined;

const bytesInAll = ({ files }: ModelFiles) => files.reduce((sum, file) => sum + file.pieces.reduce((size, piece) => size + piece.size, 0), 0);

async function status({ store, files }: DownloadHost): Promise<FetchReply> {
  const markers = await Promise.all(files.files.map((file) => isStored(store, file.marker)));
  // A list with no files has nothing to load, so the model is never stored.
  const stored = markers.length > 0 && markers.every(Boolean);
  return { type: "status", stored, agreed: await isStored(store, files.agreed), bytesInAll: bytesInAll(files) };
}

async function write(host: DownloadHost, path: string, data: Uint8Array<ArrayBuffer> | string): Promise<void> {
  try {
    await host.store.write(path, data);
  } catch (error) {
    throw new Failed(host.isFull(error) ? "storage-full" : "storage-failed");
  }
}

/** Fetches, checks and stores one piece. A wrong hash is never stored. */
async function storePiece(host: DownloadHost, piece: ListedPiece, received: (bytes: number) => void): Promise<void> {
  const fetched = await host.fetchPiece(piece, received);
  if (!(fetched instanceof Uint8Array)) throw new Failed("fetch-failed", fetched.status);
  if ((await sha256(fetched)) !== piece.sha256) throw new Failed("hash-mismatch");
  await write(host, piece.path, fetched);
}

/** Deletes the folders under `folder` that hold no current file: an older model's pieces. */
async function removeOlder({ store, files }: DownloadHost): Promise<void> {
  const current = new Set(files.files.flatMap(({ pieces }) => pieces.map(({ path }) => folderOf(path))));
  for (const name of await store.folders(files.folder)) {
    if (!current.has(`${files.folder}/${name}`)) await store.remove(`${files.folder}/${name}`);
  }
}

/** The pieces of `file` not stored yet: none once its marker is there. */
async function missingPieces(store: Store, file: ModelFiles["files"][number]): Promise<readonly ListedPiece[]> {
  if (await isStored(store, file.marker)) return [];
  const stored = await filesIn(store, folderOf(file.marker));
  return file.pieces.filter(({ path }) => !stored.includes(path.slice(path.lastIndexOf("/") + 1)));
}

/**
 * Stores each piece not stored yet, one after another, then each file's marker; no retry. It
 * reports the bytes stored after each piece, and as `receiving` those of the piece being fetched as
 * they arrive; a failure carries the bytes stored.
 */
async function download(host: DownloadHost): Promise<FetchReply> {
  const { files } = host.files;
  // A list with no files has nothing to fetch.
  if (files.length === 0) return { type: "failed", code: "fetch-failed" };
  const missing = await Promise.all(files.map((file) => missingPieces(host.store, file)));
  const of = bytesInAll(host.files);
  let done = of - missing.flat().reduce((size, piece) => size + piece.size, 0);
  host.reply({ type: "progress", done, of });
  try {
    for (const [at, file] of files.entries()) {
      for (const piece of missing[at] ?? []) {
        await storePiece(host, piece, (bytes) => host.reply({ type: "receiving", done: done + bytes, of }));
        done += piece.size;
        host.reply({ type: "progress", done, of });
      }
      await write(host, file.marker, "");
    }
  } catch (error) {
    throw error instanceof Failed ? new Failed(error.code, error.status, { done, of }) : error;
  }
  await removeOlder(host);
  return { type: "ready" };
}

/** Whether the piece is stored, and its hash is right. */
async function isRight(store: Store, piece: ListedPiece): Promise<boolean> {
  const bytes = await store.read(piece.path);
  return bytes !== undefined && (await sha256(bytes)) === piece.sha256;
}

/** Deletes `wrong`, the pieces of `file` found missing or wrong, and first its marker, so it is not taken as stored meanwhile. */
async function removeWrong(store: Store, file: ModelFiles["files"][number], wrong: readonly ListedPiece[]): Promise<void> {
  if (wrong.length > 0) await store.remove(file.marker);
  for (const piece of wrong) await store.remove(piece.path);
}

/** Hashes every stored piece, one after another; deletes each one missing or wrong, with its file's marker. */
async function check({ store, files }: DownloadHost): Promise<FetchReply> {
  let removed = 0;
  for (const file of files.files) {
    const wrong: ListedPiece[] = [];
    for (const piece of file.pieces) if (!(await isRight(store, piece))) wrong.push(piece);
    await removeWrong(store, file, wrong);
    removed += wrong.length;
  }
  return { type: "checked", removed };
}

async function step(host: DownloadHost, request: FetchRequest): Promise<FetchReply | undefined> {
  switch (request.type) {
    case "status":
      return status(host);
    case "agree":
      await write(host, host.files.agreed, "");
      return undefined;
    case "download":
      return download(host);
    case "check":
      return check(host);
    case "remove":
      await host.store.remove(host.files.folder);
      return { type: "removed" };
  }
}

/** Answers `request`: a reply for each step but `agree`, which answers only when it fails. */
export async function answer(host: DownloadHost, request: FetchRequest): Promise<void> {
  try {
    const reply = await step(host, request);
    if (reply !== undefined) host.reply(reply);
  } catch (error) {
    host.reply(
      error instanceof Failed
        ? { type: "failed", code: error.code, ...(error.status === undefined ? {} : { status: error.status }), ...(error.kept === undefined ? {} : { kept: error.kept }) }
        : { type: "failed", code: "storage-failed" },
    );
  }
}
