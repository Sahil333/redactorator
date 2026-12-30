import type { ErrorCode, Refusal, Result } from "../../../api/errors";
import type { Added, AllowancePort, IncomingFile, Session } from "../../../api/facade";
import type { WaitingFile } from "../../../api/state";
import { readerErrorCodes } from "../../../model/errors";
import type { DocumentId, HeldFile, Project } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { keepClaimed } from "../../claim";
import { chosenDocuments, type Intake, type OpenedFile, type OpenedIntake } from "../../intake";
import type { PdfClient } from "../../pdf-client/client";
import { writeOriginals, type NewDocument, type WaitingWritten, type Written } from "../../stored/projects";
import { readWaiting, removeWaiting, storeCannotClean, writeWaiting, type NewWaiting } from "../../stored/waiting";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { queuedFiles } from "./remove";

/**
 * What adding documents uses: where the project is kept, intake of chosen files and of those a
 * password opened, the worker that tries it, the account's allowance, the
 * Session's gate and its latest state, how changes and files land, the removals under way, and whether a newer release
 * keeps a record of the project, when no file of a removed document, and no waiting file, is deleted.
 */
interface AddHost {
  readonly store: Store;
  readonly folder: string;
  readonly allowance: AllowancePort;
  readonly newer: boolean;
  readonly client: Pick<PdfClient, "tryPassword">;
  /** Intake, which gives a file the project holds as removed its old id (T43). */
  intake(files: readonly IncomingFile[], held: readonly HeldFile[]): Promise<Intake>;
  /** Intake of the waiting files the password opens; `held`, the ids of the documents removed from the project. */
  intakeOpened(files: readonly OpenedFile[], password: string, held: ReadonlySet<DocumentId>): Promise<OpenedIntake>;
  allowed(command: "addDocuments"): Result<SessionView>;
  view(): SessionView | undefined;
  dispatch(change: SessionChange, ...effects: (() => void)[]): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes a file through the save queue, or removes it when `content` is undefined. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true when all landed. */
  flush(): Promise<boolean>;
  /** Resolves once no removal is under way, whose deletes could meet a removed file's id added again. */
  removals(): Promise<unknown>;
}

const refusals = (files: readonly string[], code: ErrorCode): Refusal[] => files.map((file) => ({ file, error: { code } }));

/** What came of the files intake accepted: the documents that joined, those of them still to be read, and the files left out, with why. */
interface Joined extends Pick<Added, "added" | "reading"> {
  readonly left: readonly NewDocument[];
  readonly why: ErrorCode;
}

/** The code for which a file a password opened can't be cleaned: the reader's own refusals, never that it stopped or could not save (docs/designs/password-protected-pdfs.md, section 5). */
const cannotClean = (code: ErrorCode) => (code === "encrypted" ? undefined : readerErrorCodes.find((each) => each === code));

/**
 * Adding files to the project: `add`, those the user chose, and `unlock`, the waiting files a
 * password opens. Each goes through intake within the allowance's budget, then writing each
 * file and claiming the written documents, and only then the documents the claim granted join, with
 * no marks; the others are refused with the reason. Each joined one is then searched for the
 * project's hidden values (`effects/proposals.ts`). Chosen files that need a password are written
 * first, which the project lists and does not count (docs/designs/password-protected-pdfs.md,
 * section 3). `settled` resolves once no add is under way, its last deletes included.
 */
export function adderOf({ store, folder, allowance, newer, client, intake, intakeOpened, allowed, view, dispatch, change, file, flush, removals }: AddHost): Pick<Session["documents"], "add"> & Pick<Session["waiting"], "unlock"> & { settled(): Promise<unknown> } {
  let underWay: Promise<unknown> = Promise.resolve();
  /** The deletes of the `locked/` folders of the files the last password added. */
  let clearing: Promise<unknown> = Promise.resolve();

  /** Resolves once no delete is under way that a waiting file, or a document under a removed one's id, could meet. */
  const deletesDone = () => Promise.all([removals(), clearing]);

  /** Ends the add with nothing added: `refused` are every file it refuses. */
  function failed(refused: readonly Refusal[]): Result<Added> {
    dispatch({ type: "addFailed" });
    return { ok: true, value: { added: [], reading: [], refused } };
  }

  /**
   * Clears what a removed document left under each id of `again`, files added again under their old
   * ids, in case a delete of its removal had not landed (T43); false when that could not be saved.
   * Nothing is cleared while a newer release keeps a record of the project, whose files they may be
   * (docs/designs/phased-workbench.md, section 10).
   */
  async function clearHeld(again: readonly NewDocument[]): Promise<boolean> {
    if (again.length === 0 || newer) return true;
    await deletesDone();
    for (const { id } of again) for (const path of queuedFiles(folder, id)) file(path, undefined);
    return flush();
  }

  /** Saves the files that need a password with the project, which lists them. One under a removed document's old id is written only once that removal's deletes are done. */
  async function listWaiting(files: readonly NewWaiting[]): Promise<WaitingWritten> {
    if (files.length === 0) return { listed: [], refused: [] };
    await deletesDone();
    const written = await writeWaiting(store, folder, files);
    if (written.listed.length > 0) dispatch({ type: "waitingListed", files: written.listed });
    return written;
  }

  /** Writes the files intake accepted, claims them, and lands the documents the claim granted, which ends the add; when they can't be written, none joins. */
  async function join(project: Project, added: readonly NewDocument[]): Promise<Joined> {
    const held = new Set((project.held ?? []).map(({ id }) => id));
    let written: Written;
    try {
      if (!(await clearHeld(added.filter(({ id }) => held.has(id))))) throw new Error("What a removed document left could not be cleared");
      written = await writeOriginals(store, { folder, project }, added, READER_TAG, keepClaimed(allowance));
    } catch {
      dispatch({ type: "addFailed" });
      return { added: [], reading: [], left: added, why: "add-save-failed" };
    }
    const { documents } = written;
    change({ type: "documentsAdded", documents });
    const kept = new Set(documents.map(({ id }) => id));
    for (const { id, removed } of added) if (kept.has(id)) dispatch({ type: "documentPrepared", document: id, removed, lost: [] });
    const reading = documents.filter(({ ocr }) => ocr === "pending").map(({ id }) => id);
    if (reading.length > 0) dispatch({ type: "ocrQueued", documents: reading });
    return { added: [...kept], reading, left: written.left, why: written.reason };
  }

  async function run(files: readonly IncomingFile[], { record, waiting }: SessionView["parts"]): Promise<Result<Added>> {
    const { project } = record.present;
    // An id a waiting file has is not handed out again.
    const listed = new Set(waiting.map(({ id }) => id));
    const taken = await intake(files, (project.held ?? []).filter(({ id }) => !listed.has(id)));
    const { refused } = await listWaiting(taken.waiting);
    const { added, reading, left, why } = await join(project, taken.added);
    return { ok: true, value: { added, reading, refused: [...taken.refused, ...refused, ...refusals(left.map(({ file }) => file), why)] } };
  }

  /** The project's copy of a waiting file can't be used: it is listed as that, and refused. */
  function unusable({ id, file }: Pick<WaitingFile, "id" | "file">): Refusal {
    dispatch({ type: "waitingChanged", id, to: { state: "unusable" } });
    return { file, error: { code: "unreadable-file" } };
  }

  /** Tries `password` on each of `files`, in order: those it opens, and those whose copy can't be used; or the code of a worker that stopped. */
  async function tryEach(files: readonly WaitingFile[], password: string): Promise<Result<{ readonly opened: readonly OpenedFile[]; readonly refused: readonly Refusal[] }>> {
    const opened: OpenedFile[] = [];
    const refused: Refusal[] = [];
    for (const { id, file } of files) {
      const stored = await readWaiting(store, folder, id);
      const answer = stored === undefined ? "unreadable" : await client.tryPassword(stored.bytes, password);
      if (typeof answer !== "string") return { ok: false, error: { code: answer.code } };
      if (answer === "unreadable") refused.push(unusable({ id, file }));
      else if (answer !== "wrong")
        opened.push({
          id,
          file,
          async read() {
            const now = await readWaiting(store, folder, id);
            if (now === undefined) throw new Error("The stored copy can't be used");
            return now;
          },
        });
    }
    return { ok: true, value: { opened, refused } };
  }

  /** Lists each file a password opened that can't be cleaned as that, and one whose copy can't be used; the first is stored, unless a newer release keeps a record of the project. */
  async function markRefused(refused: OpenedIntake["refused"]): Promise<void> {
    for (const { id, file, error } of refused) {
      const code = cannotClean(error.code);
      if (error.code === "unreadable-file") unusable({ id, file });
      if (code === undefined) continue;
      if (!newer) await storeCannotClean(store, folder, id, code).catch(() => undefined);
      dispatch({ type: "waitingChanged", id, to: { state: "cannot-clean", code } });
    }
  }

  /** Deletes the `locked/` folders of the files that joined, once the record that has them as documents is written; else the next opening does. */
  async function clearJoined(joined: readonly DocumentId[]): Promise<void> {
    if (joined.length === 0 || !(await flush()) || newer) return;
    await Promise.allSettled(joined.map((id) => removeWaiting(store, folder, id)));
  }

  /** One password, tried on `only` or on every file that needs one, in the steps of docs/designs/password-protected-pdfs.md, section 4. */
  async function runUnlock(password: string, only: DocumentId | undefined): Promise<Result<Added>> {
    await deletesDone();
    // Asked for now, as a removal that was under way may have taken a file off the list.
    const parts = view()?.parts;
    if (parts === undefined) return { ok: false, error: { code: "session-closed" } };
    const files = parts.waiting.filter(({ id, state }) => state === "needs-password" && (only === undefined || id === only));
    const tried: Awaited<ReturnType<typeof tryEach>> = files.length === 0 ? { ok: false, error: { code: "unknown-waiting-file" } } : await tryEach(files, password);
    if (!tried.ok) {
      dispatch({ type: "addFailed" });
      return tried;
    }
    const { opened, refused } = tried.value;
    if (opened.length === 0) return failed(refused);
    dispatch({ type: "addStarted", files: opened.map((each) => each.file) });
    const { project } = parts.record.present;
    const taken = await intakeOpened(opened, password, new Set((project.held ?? []).map(({ id }) => id)));
    await markRefused(taken.refused);
    const { added, reading, left, why } = await join(project, taken.added);
    clearing = clearJoined(added);
    return { ok: true, value: { added, reading, refused: [...refused, ...taken.refused, ...refusals(left.map(({ file }) => file), why)] } };
  }

  /** Starts an add, when one may start: `names` are listed as being prepared while `work` goes on. */
  function start(names: readonly string[], work: (parts: SessionView["parts"]) => Promise<Result<Added>>): Promise<Result<Added>> {
    const at = allowed("addDocuments");
    if (!at.ok) return Promise.resolve(at);
    const added = new Promise<Result<Added>>((resolve) => dispatch({ type: "addStarted", files: names }, () => resolve(work(at.value.parts))));
    underWay = added;
    return added;
  }

  return {
    add: (files) =>
      start(
        chosenDocuments(files, allowance.budget()),
        (parts) => run(files, parts).catch(() => failed(refusals(files.map(({ name }) => name), "add-save-failed"))),
      ),
    unlock: (password, only) =>
      start([], () =>
        runUnlock(password, only).catch(() => {
          dispatch({ type: "addFailed" });
          return { ok: false, error: { code: "change-failed" } };
        }),
      ),
    settled: () => underWay.then(() => clearing),
  };
}
