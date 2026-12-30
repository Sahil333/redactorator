import type { ErrorCode, Refusal, Result } from "../../../api/errors";
import type { AllowancePort, IncomingFile, Session } from "../../../api/facade";
import type { HeldFile } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { keepClaimed } from "../../claim";
import { chosenDocuments, type Intake } from "../../intake";
import { writeOriginals, type NewDocument, type WaitingWritten, type Written } from "../../stored/projects";
import { writeWaiting, type NewWaiting } from "../../stored/waiting";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { queuedFiles } from "./remove";

/**
 * What adding documents uses: where the project is kept, intake, the account's allowance, the
 * Session's gate, how changes and files land, the removals under way, and whether a newer release
 * keeps a record of the project, when no file of a removed document is deleted.
 */
interface AddHost {
  readonly store: Store;
  readonly folder: string;
  readonly allowance: AllowancePort;
  readonly newer: boolean;
  /** Intake, which gives a file the project holds as removed its old id (T43). */
  intake(files: readonly IncomingFile[], held: readonly HeldFile[]): Promise<Intake>;
  allowed(command: "addDocuments"): Result<SessionView>;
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

type Added = Awaited<ReturnType<Session["documents"]["add"]>>;

const refusals = (files: readonly string[], code: ErrorCode): Refusal[] => files.map((file) => ({ file, error: { code } }));

/**
 * Adding chosen files to the project: intake within the allowance's budget, then writing those that
 * need a password, which the project lists and does not count
 * (docs/designs/password-protected-pdfs.md, section 3), then writing each other file
 * and claiming the written documents, and only then the documents the claim granted join, with no
 * marks; the others are refused with the reason. Each joined one is then searched for the
 * project's hidden values (`effects/proposals.ts`). `settled` resolves once no add is under way.
 */
export function adderOf({ store, folder, allowance, newer, intake, allowed, dispatch, change, file, flush, removals }: AddHost): Pick<Session["documents"], "add"> & { settled(): Promise<unknown> } {
  let underWay: Promise<unknown> = Promise.resolve();

  /** Ends the add with nothing added: `refused` are every chosen file it refuses. */
  function failed(refused: readonly Refusal[]): Added {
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
    await removals();
    for (const { id } of again) for (const path of queuedFiles(folder, id)) file(path, undefined);
    return flush();
  }

  /** Saves the files that need a password with the project, which lists them. One under a removed document's old id is written only once that removal's deletes are done. */
  async function listWaiting(files: readonly NewWaiting[]): Promise<WaitingWritten> {
    if (files.length === 0) return { listed: [], refused: [] };
    await removals();
    const written = await writeWaiting(store, folder, files);
    if (written.listed.length > 0) dispatch({ type: "waitingListed", files: written.listed });
    return written;
  }

  async function run(files: readonly IncomingFile[], { record, waiting }: SessionView["parts"]): Promise<Added> {
    const from = record.present.project;
    // An id a waiting file has is not handed out again.
    const listed = new Set(waiting.map(({ id }) => id));
    const held = (from.held ?? []).filter(({ id }) => !listed.has(id));
    const taken = await intake(files, held);
    const refused = [...taken.refused, ...(await listWaiting(taken.waiting)).refused];
    const refuseAll = (code: ErrorCode) => failed([...refused, ...refusals(taken.added.map(({ file }) => file), code)]);
    const heldIds = new Set(held.map(({ id }) => id));
    if (!(await clearHeld(taken.added.filter(({ id }) => heldIds.has(id))))) return refuseAll("add-save-failed");
    let written: Written;
    try {
      written = await writeOriginals(store, { folder, project: from }, taken.added, READER_TAG, keepClaimed(allowance));
    } catch {
      return refuseAll("add-save-failed");
    }
    const { documents } = written;
    change({ type: "documentsAdded", documents });
    const kept = new Set(documents.map(({ id }) => id));
    for (const { id, removed } of taken.added) if (kept.has(id)) dispatch({ type: "documentPrepared", document: id, removed, lost: [] });
    const toRead = documents.filter(({ ocr }) => ocr === "pending").map(({ id }) => id);
    if (toRead.length > 0) dispatch({ type: "ocrQueued", documents: toRead });
    return { ok: true, value: { added: [...kept], reading: toRead, refused: [...refused, ...written.refused] } };
  }

  return {
    add(files) {
      const at = allowed("addDocuments");
      if (!at.ok) return Promise.resolve(at);
      const added = new Promise<Added>((resolve) =>
        dispatch({ type: "addStarted", files: chosenDocuments(files, allowance.budget()) }, () => resolve(run(files, at.value.parts).catch(() => failed(refusals(files.map(({ name }) => name), "add-save-failed"))))),
      );
      underWay = added;
      return added;
    },
    settled: () => underWay,
  };
}
