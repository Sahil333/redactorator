import type { EngineError, Result } from "../../../api/errors";
import type { DemoPage, Session } from "../../../api/facade";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { StandInTable } from "../../../model/standIns";
import type { Store } from "../../../storage/store";
import { clearRemoved } from "../../session/effects/remove";
import { demoModel } from "../../detect-client/demoModel";
import { openSession, type SessionHost } from "../../session/facade";
import { hasNewerRecord, inRecord, readProject, type Kept } from "../../stored/projects";
import { readStandIns, standInsFile } from "../../stored/standIns";
import { removeUnnamed } from "../../stored/versions";
import { clearLocked, clearUnlocked, listWaiting, waitingIds } from "../../stored/waiting";
import type { LibraryHost } from "../host";
import { readFailed, refresh } from "./refresh";

export function raised(host: LibraryHost, error: EngineError): Result<never> {
  host.dispatch({ type: "problemRaised", error });
  return { ok: false, error };
}

/**
 * Opening clears every problem, so its notices are raised after it: that the table of stand-ins
 * can't be read, that a newer release has worked on the project, that an earlier one changed it on
 * its own, and that its approved documents are to be approved once more.
 */
function notices(host: LibraryHost, folder: string, standIns: StandInTable | "unreadable", newer: boolean, kept: Kept) {
  if (standIns === "unreadable") host.dispatch({ type: "problemRaised", error: { code: "stand-ins-unreadable", data: { file: standInsFile(folder) } } });
  if (newer) host.dispatch({ type: "problemRaised", error: { code: "newer-release" } });
  if (kept.earlier) host.dispatch({ type: "problemRaised", error: { code: "earlier-release" } });
  if (kept.again) host.dispatch({ type: "problemRaised", error: { code: "approve-again" } });
}

/**
 * The project in `folder` as it is stored now, its table of stand-ins, its waiting files, and
 * whether a newer release keeps a record of it. What an add of a waiting file, or its removal, left
 * behind is cleared (docs/designs/password-protected-pdfs.md, section 7), and what removing a
 * document did, its deletes tried again before anything can be added (T40), unless that
 * newer record is there: then no file of a removed document, no waiting file and no unlocked copy
 * is deleted.
 */
async function readForOpening(store: Store, folder: string) {
  const [current, standIns, newer] = await Promise.all([readProject(store, folder, READER_TAG), readStandIns(store, folder), hasNewerRecord(store, folder)]);
  if (current === undefined || !("project" in current)) return { current, standIns, newer, waiting: [] };
  if (!newer) {
    const { project } = current;
    // In this order, and with no document's id given to `clearRemoved`, which deletes versions.
    await clearLocked(store, folder, project).catch(() => undefined);
    await clearRemoved(store, folder, project, await waitingIds(store, folder, project).catch(() => [])).catch(() => undefined);
    await clearUnlocked(store, folder, project).catch(() => undefined);
  }
  return { current, standIns, newer, waiting: await listWaiting(store, folder, current.project) };
}

/** What a Session is given: with `demo`, the demo's own model in place of the downloaded one, always ready. */
const givenTo = (host: SessionHost, demo: readonly DemoPage[] | undefined): SessionHost =>
  demo === undefined ? host : { ...host, state: () => ({ ...host.state(), model: { is: "ready" } }), model: demoModel(demo) };

/**
 * Locks a listed project and reads it again, since another tab may have changed or deleted it
 * since, with its table of stand-ins; the Session holds the lock until it closes. A project of an
 * earlier format is first taken over, `project-4.json` written, and one last written by a build of
 * another reader has its Session prepare every document again. A table that can't be read leaves the
 * project open, with a notice that names its file once the project has opened. What removing a
 * document left behind is cleared first, unless a newer release keeps a record of the project:
 * then no file of a removed document is deleted, and a notice says that its work is not shown
 * (docs/designs/phased-workbench.md, section 10). `demo` gives the Session a model of its own, for
 * the tour's project as it is made (docs/designs/walkthrough.md, section 8).
 */
export async function openProject(host: LibraryHost, listed: { readonly folder: string; readonly id: string; readonly name: string }, store: Store, demo?: readonly DemoPage[]): Promise<Result<Session>> {
  const hold = await host.lock.acquire(listed.id);
  if (hold === undefined) return raised(host, { code: "open-elsewhere", data: { name: listed.name, doing: "open it" } });
  let read: Awaited<ReturnType<typeof readForOpening>>;
  try {
    read = await readForOpening(store, listed.folder);
  } catch {
    hold.release();
    return raised(host, readFailed);
  }
  const { current, standIns, newer, waiting } = read;
  // While this one was read, projects began to move into another store, where it would be left
  // behind, or another project opened, whose lock would never be let go once this one replaced it.
  const { library, session } = host.state();
  if (library.place.store !== store || session !== undefined) {
    hold.release();
    return { ok: false, error: { code: library.place.store === store ? "session-open" : "busy-moving" } };
  }
  if (current !== undefined && "project" in current && current.project.id === listed.id) {
    let kept: Kept;
    try {
      kept = await inRecord(store, current, READER_TAG, true);
    } catch {
      hold.release();
      return raised(host, { code: "change-failed" });
    }
    const { project, migrated } = kept;
    // A version folder a closed tab left, which no record names, goes; not while a newer record is there.
    if (!newer) await removeUnnamed(store, listed.folder, project);
    const opened = openSession(givenTo(host.session, demo), { store, folder: listed.folder, project, migrated, standIns, newer, waiting }, hold, () => {
      host.dispatch({ type: "closed" });
      void refresh(host);
    });
    host.dispatch({ type: "opened", session: { ...opened, hasDemoModel: demo !== undefined } });
    notices(host, listed.folder, standIns, newer, kept);
    opened.begin();
    return { ok: true, value: opened.session };
  }
  hold.release();
  const gone = raised(host, { code: "project-gone", data: { name: listed.name } });
  await refresh(host);
  return gone;
}
