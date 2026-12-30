// Removing a document from a project (docs/designs/ocr-and-images.md, T40), in a fixed order: the
// record is saved first; then the document's stored words and findings files are deleted through
// the Session's save queue, behind every write still waiting; then its other files in this build's
// tag folder, and its original. A delete that fails is tried again when the project next opens
// (`clearRemoved`). Older builds' tag folders are left as they are. While a later release keeps a
// record of the project in a format this one does not read, no file of a removed document is
// deleted at all (docs/designs/phased-workbench.md, section 10).
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { everyDocument, type DocumentId, type Project } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { sha256 } from "../../hash";
import { everyFindingsFile } from "../../stored/findings";
import { ocrDocumentFolder } from "../../stored/ocr";
import { originalPath, preparedPaths, recordsIn, unlockedPath } from "../../stored/projects";
import { versionsPath } from "../../stored/versions";
import { removeWaiting } from "../../stored/waiting";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";

/** What removal uses: where the project is kept, whether a newer release keeps a record of it, the gate, how changes and files land, and the reading queue. */
interface RemoveHost {
  readonly store: Store;
  readonly folder: string;
  readonly newer: boolean;
  allowed(command: "remove", document: DocumentId): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes a file through the save queue, or removes it when `content` is undefined. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true when all landed. */
  flush(): Promise<boolean>;
  /** The reading queue's part: it forgets the document, ending a reading of it, and reads on. */
  readonly reading: { forget(document: DocumentId): Promise<void> | undefined; resume(): void };
}

/**
 * A document's files that go through the save queue: its stored words, and its findings files in
 * this build's tag folder, format 4's and the format-3 ones it was taken over from. Adding a file
 * under a removed document's id clears them too (T43).
 */
export const queuedFiles = (folder: string, document: DocumentId): string[] => [
  ocrDocumentFolder(folder, document),
  ...everyFindingsFile(recordsIn(folder, READER_TAG), document),
  ...everyFindingsFile(recordsIn(folder, READER_TAG), document, "3"),
];

/** A document's files besides its original that are deleted from the store itself: its prepared files in this build's tag folder, its versions and its unlocked copy. */
const filesOf = (folder: string, id: DocumentId): string[] => [...preparedPaths(folder, READER_TAG, id), versionsPath(folder, id), unlockedPath(folder, id)];

/** Deletes every file the project keeps under `id` but an original and a folder in `locked/`; one that can't be deleted stays. Never for a document in the project, whose versions go too. */
export const clearFilesOf = (store: Store, folder: string, id: DocumentId): Promise<unknown> => Promise.allSettled([...queuedFiles(folder, id), ...filesOf(folder, id)].map((path) => store.remove(path)));

/** `documents.remove`, and `settled`, which resolves once no removal is under way. */
export function removerOf(host: RemoveHost): Pick<Session["documents"], "remove"> & { settled(): Promise<unknown> } {
  const { store, folder } = host;
  let underWay: Promise<unknown> = Promise.resolve();

  async function remove(id: DocumentId): Promise<Result<void>> {
    const asked = host.allowed("remove", id);
    if (!asked.ok) return asked;
    const halting = host.reading.forget(id);
    if (halting !== undefined) await halting;
    // Asked again once a reading of it has ended, as another command may have started meanwhile;
    // from here to the change nothing waits, so the queue cannot pick the document up again.
    const at = host.allowed("remove", id);
    const document = at.ok ? everyDocument(at.value.parts.record.present.project).find((each) => each.id === id) : undefined;
    if (document !== undefined) host.change({ type: "documentRemoved", document: id, held: { sha256: document.sha256, id } });
    if (halting !== undefined) host.reading.resume();
    if (!at.ok) return at;
    if (document === undefined) return { ok: false, error: { code: "unknown-document" } };
    if (host.newer) {
      await host.flush();
      return { ok: true, value: undefined };
    }
    for (const path of queuedFiles(folder, id)) host.file(path, undefined);
    // Until the record has landed, the document's working copy and original stay, so a project
    // whose record could not be saved still opens with it.
    // A folder in `locked/` its add left behind goes too, or it would be listed again as a waiting file.
    // Its versions go with it; the entry of its file keeps the last one's number (docs/designs/phased-workbench.md, section 8).
    if (await host.flush()) await Promise.allSettled([...filesOf(folder, id), originalPath(folder, document)].map((path) => store.remove(path)).concat(removeWaiting(store, folder, id)));
    return { ok: true, value: undefined };
  }

  return {
    remove(document) {
      const removing = remove(document);
      underWay = Promise.allSettled([underWay, removing]);
      return removing;
    },
    settled: () => underWay,
  };
}

/**
 * Tries again each delete of a removed document's that may not have landed, as the project opens:
 * the stored words, findings files and other files of each id in `held`, and any file in the
 * project's folder that no document lists whose bytes are a removed file's. `waiting`, the ids of
 * the waiting files and never a document's, whose versions this would delete, may have left the
 * same in an add cut short (docs/designs/password-protected-pdfs.md, section 7); those files are
 * not matched by their bytes, as the user may keep one in the project's folder. A delete that fails
 * waits for the next opening.
 */
export async function clearRemoved(store: Store, folder: string, project: Project, waiting: readonly DocumentId[]): Promise<void> {
  const held = project.held ?? [];
  const listed = new Set(everyDocument(project).map((document) => originalPath(folder, document)));
  const fingerprints = new Set(held.map((file) => file.sha256));
  const originals: string[] = [];
  for (const name of held.length === 0 ? [] : await store.files(folder)) {
    const path = originalPath(folder, { file: name });
    if (listed.has(path)) continue;
    const bytes = await store.read(path);
    if (bytes !== undefined && fingerprints.has(await sha256(bytes))) originals.push(path);
  }
  const ids = new Set([...held.map(({ id }) => id), ...waiting]);
  await Promise.all([...ids].map((id) => clearFilesOf(store, folder, id)));
  await Promise.allSettled(originals.map((path) => store.remove(path)));
}
