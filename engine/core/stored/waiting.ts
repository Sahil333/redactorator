// A project's waiting files (docs/designs/password-protected-pdfs.md, Technical Plan, section 2):
// each has a folder of its own, `.localguard/locked/<document id>/`, with the user's file as it was
// chosen and its `entry.json`. The entry is written last and deleted first, so a folder without one
// is an add or a removal that did not finish. The project's record does not mention them.
// A file is a document or a waiting file, never both (section 5): a folder whose id is a document's
// is what its add left behind, so what lists, counts or clears waiting files is given the documents.
import type { Refusal } from "../../api/errors";
import type { IncomingFile } from "../../api/facade";
import type { WaitingFile } from "../../api/state";
import type { ReaderErrorCode } from "../../model/errors";
import { everyDocument, isDocumentId, type DocumentId, type Project } from "../../model/project";
import type { Store } from "../../storage/store";
import { parseWaitingEntry, waitingEntryJson, type WaitingEntry } from "../formats/waiting";
import { sha256 } from "../hash";
import { recordsIn, UNLOCKED_FOLDER, unlockedId, unlockedPath, type WaitingWritten } from "./projects";

const LOCKED_FOLDER = "locked";
const FILE = "file.pdf";
const ENTRY = "entry.json";

// Bytes that are not UTF-8 would read as another name, so they make the entry unreadable.
const decoder = new TextDecoder("utf-8", { fatal: true });

const lockedPath = (folder: string, id: DocumentId) => `${recordsIn(folder, "root")}/${LOCKED_FOLDER}/${id}`;

/** A chosen file to be listed as one that needs a password. Its bytes are not kept: `chosen` is read again as it is written. */
export interface NewWaiting extends Omit<WaitingEntry, "added" | "now"> {
  readonly chosen: Pick<IncomingFile, "read">;
}

/** The ids of the folders in `locked/`: none when it is not there, as in every project made before there were waiting files. */
async function lockedIds(store: Store, folder: string): Promise<DocumentId[]> {
  const records = recordsIn(folder, "root");
  if (!(await store.folders(records)).includes(LOCKED_FOLDER)) return [];
  return (await store.folders(`${records}/${LOCKED_FOLDER}`)).filter(isDocumentId);
}

const documentIds = (project: Project): ReadonlySet<DocumentId> => new Set(everyDocument(project).map(({ id }) => id));

/** The ids of the project's waiting files, never a document's. */
export async function waitingIds(store: Store, folder: string, project: Project): Promise<DocumentId[]> {
  const documents = documentIds(project);
  return (await lockedIds(store, folder)).filter((id) => !documents.has(id));
}

/** The entry in the folder at `path`, or why it can't be read. */
async function readEntry(store: Store, path: string): Promise<ReturnType<typeof parseWaitingEntry>> {
  const stored = await store.read(`${path}/${ENTRY}`);
  return stored === undefined ? "damaged" : parseWaitingEntry(decoder.decode(stored));
}

/** A waiting file, and what the list is ordered by: when it was added, then its path. */
interface Listed {
  readonly waiting: WaitingFile;
  readonly added: string;
  readonly path: string;
}

/** The waiting file in the folder of `id`; undefined when it has no entry. One whose entry or copy can't be used is listed as unusable. */
async function readListed(store: Store, folder: string, id: DocumentId): Promise<Listed | undefined> {
  const unusable: Listed = { waiting: { id, file: id, state: "unusable" }, added: "", path: id };
  try {
    const path = lockedPath(folder, id);
    const names = await store.files(path);
    if (!names.includes(ENTRY)) return undefined;
    const entry = await readEntry(store, path);
    if (typeof entry === "string") return unusable;
    const { file, from, added, now } = entry;
    // A folder copied by hand holds another's id, which would give two documents one id.
    const state = entry.id === id && names.includes(FILE) ? now : ({ state: "unusable" } as const);
    return { waiting: { id, file, ...(from !== undefined && { from }), ...state }, added, path: from === undefined ? file : `${from}/${file}` };
  } catch {
    return unusable;
  }
}

/** The project's waiting files, in the order they were added, then by path. */
export async function listWaiting(store: Store, folder: string, project: Project): Promise<WaitingFile[]> {
  const ids = await waitingIds(store, folder, project);
  const listed = (await Promise.all(ids.map((id) => readListed(store, folder, id)))).filter((each) => each !== undefined);
  const inOrder = (a: Listed, b: Listed) => (a.added === b.added ? a.path.localeCompare(b.path) : a.added < b.added ? -1 : 1);
  return listed.toSorted(inOrder).map(({ waiting }) => waiting);
}

/** How many of the project's files need a password; 0 when they can't be listed, which never keeps a project off Home. */
export async function countNeedPassword(store: Store, folder: string, project: Project): Promise<number> {
  const waiting = await listWaiting(store, folder, project).catch((): WaitingFile[] => []);
  return waiting.filter(({ state }) => state === "needs-password").length;
}

async function writeOne(store: Store, folder: string, { chosen, ...file }: NewWaiting, added: string): Promise<WaitingFile> {
  const bytes = await chosen.read();
  if ((await sha256(bytes)) !== file.sha256) throw new Error("The file changed while it was added");
  const path = lockedPath(folder, file.id);
  const now = { state: "needs-password" } as const;
  await store.write(`${path}/${FILE}`, bytes);
  await store.write(`${path}/${ENTRY}`, waitingEntryJson({ ...file, added, now }));
  return { id: file.id, file: file.file, ...(file.from !== undefined && { from: file.from }), ...now };
}

/** Writes each of `files` into a folder of its own. One that can't be written is refused alone, and what was written of it removed. */
export async function writeWaiting(store: Store, folder: string, files: readonly NewWaiting[]): Promise<WaitingWritten> {
  const added = new Date().toISOString();
  const listed: WaitingFile[] = [];
  const refused: Refusal[] = [];
  for (const each of files) {
    try {
      listed.push(await writeOne(store, folder, each, added));
    } catch {
      await removeWaiting(store, folder, each.id).catch(() => undefined);
      refused.push({ file: each.file, error: { code: "add-save-failed" } });
    }
  }
  return { listed, refused };
}

/** A waiting file's bytes and their SHA-256; undefined when they can't be read, or are not the ones its entry records. */
export async function readWaiting(store: Store, folder: string, id: DocumentId): Promise<{ readonly bytes: Uint8Array<ArrayBuffer>; readonly sha256: string } | undefined> {
  const path = lockedPath(folder, id);
  try {
    const [entry, bytes] = await Promise.all([readEntry(store, path), store.read(`${path}/${FILE}`)]);
    if (typeof entry === "string" || bytes === undefined || (await sha256(bytes)) !== entry.sha256) return undefined;
    return { bytes, sha256: entry.sha256 };
  } catch {
    return undefined;
  }
}

/** Records in a waiting file's entry that it can't be cleaned, and why, so that no later password is tried on it. */
export async function storeCannotClean(store: Store, folder: string, id: DocumentId, code: ReaderErrorCode): Promise<void> {
  const path = lockedPath(folder, id);
  const entry = await readEntry(store, path);
  if (typeof entry !== "string") await store.write(`${path}/${ENTRY}`, waitingEntryJson({ ...entry, now: { state: "cannot-clean", code } }));
}

/** Deletes a waiting file, its entry first. */
export async function removeWaiting(store: Store, folder: string, id: DocumentId): Promise<void> {
  const path = lockedPath(folder, id);
  await store.remove(`${path}/${ENTRY}`);
  await store.remove(path);
}

/**
 * Deletes, as the project opens, each folder in `locked/` whose id is a document, as its add had
 * finished, and each with no entry, as its add or removal had not (section 7, steps 1 and 2). One
 * that can't be read or deleted waits for the next opening.
 */
export async function clearLocked(store: Store, folder: string, project: Project): Promise<void> {
  const documents = documentIds(project);
  const clear = async (id: DocumentId) => {
    if (documents.has(id) || !(await store.files(lockedPath(folder, id))).includes(ENTRY)) await removeWaiting(store, folder, id);
  };
  await Promise.allSettled((await lockedIds(store, folder)).map(clear));
}

/** Deletes, as the project opens, each unlocked copy whose id is not a document's (section 7, step 4). */
export async function clearUnlocked(store: Store, folder: string, project: Project): Promise<void> {
  const records = recordsIn(folder, "root");
  if (!(await store.folders(records)).includes(UNLOCKED_FOLDER)) return;
  const documents = documentIds(project);
  const left = (await store.files(`${records}/${UNLOCKED_FOLDER}`)).flatMap((name) => unlockedId(name) ?? []).filter((id) => !documents.has(id));
  await Promise.allSettled(left.map((id) => store.remove(unlockedPath(folder, id))));
}
