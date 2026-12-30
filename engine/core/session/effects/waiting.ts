// Removing a waiting file, one the project lists that is not a document
// (docs/designs/password-protected-pdfs.md, section 7).
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { DocumentId } from "../../../model/project";
import type { Store } from "../../../storage/store";
import { removeWaiting } from "../../stored/waiting";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { clearFilesOf } from "./remove";

/** What removing a waiting file uses: where the project is kept, whether a newer release keeps a record of it, when nothing of a waiting file is deleted, and the gate. */
interface WaitingHost {
  readonly store: Store;
  readonly folder: string;
  readonly newer: boolean;
  allowed(command: "removeWaiting"): Result<SessionView>;
  dispatch(change: SessionChange): void;
}

/** `waiting.remove`, and `settled`, which resolves once no such removal is under way. */
export function waitingRemoverOf({ store, folder, newer, allowed, dispatch }: WaitingHost): Pick<Session["waiting"], "remove"> & { settled(): Promise<unknown> } {
  let underWay: Promise<unknown> = Promise.resolve();

  async function remove(id: DocumentId): Promise<Result<void>> {
    const at = allowed("removeWaiting");
    if (!at.ok) return at;
    if (!at.value.parts.waiting.some((each) => each.id === id)) return { ok: false, error: { code: "unknown-waiting-file" } };
    if (newer) return { ok: false, error: { code: "newer-release" } };
    try {
      await removeWaiting(store, folder, id);
    } catch {
      return { ok: false, error: { code: "change-failed" } };
    }
    // What a password's add that could not be undone may have left under its id.
    await clearFilesOf(store, folder, id);
    dispatch({ type: "waitingRemoved", id });
    return { ok: true, value: undefined };
  }

  return {
    remove(id) {
      const removing = remove(id);
      underWay = Promise.allSettled([underWay, removing]);
      return removing;
    },
    settled: () => underWay,
  };
}
