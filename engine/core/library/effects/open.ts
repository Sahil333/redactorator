import type { EngineError, Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { StandInTable } from "../../../model/standIns";
import type { Store } from "../../../storage/store";
import { clearRemoved } from "../../session/effects/remove";
import { openSession } from "../../session/facade";
import { migrateToTag, readProject } from "../../stored/projects";
import { readStandIns, standInsFile } from "../../stored/standIns";
import type { LibraryHost } from "../host";
import { readFailed, refresh } from "./refresh";

export function raised(host: LibraryHost, error: EngineError): Result<never> {
  host.dispatch({ type: "problemRaised", error });
  return { ok: false, error };
}

/** Opening clears every problem, so the notice that the table of stand-ins can't be read is raised after it. */
function noticeUnreadable(host: LibraryHost, folder: string, standIns: StandInTable | "unreadable") {
  if (standIns === "unreadable") host.dispatch({ type: "problemRaised", error: { code: "stand-ins-unreadable", data: { file: standInsFile(folder) } } });
}

/**
 * Locks a listed project and reads it again, since another tab may have changed or deleted it
 * since, with its table of stand-ins; the Session holds the lock until it closes. A project last
 * saved by an older build is first copied into this build's tag folder, with its marks' letters,
 * and its Session then prepares every document again. A table that can't be read leaves the
 * project open, with a notice that names its file once the project has opened. What removing a
 * document left behind is cleared first.
 */
export async function openProject(host: LibraryHost, listed: { readonly folder: string; readonly id: string; readonly name: string }, store: Store): Promise<Result<Session>> {
  const hold = await host.lock.acquire(listed.id);
  if (hold === undefined) return raised(host, { code: "open-elsewhere", data: { name: listed.name, doing: "open it" } });
  let current: Awaited<ReturnType<typeof readProject>>;
  let standIns: Awaited<ReturnType<typeof readStandIns>>;
  try {
    [current, standIns] = await Promise.all([readProject(store, listed.folder, READER_TAG), readStandIns(store, listed.folder)]);
  } catch {
    hold.release();
    return raised(host, readFailed);
  }
  // A removed document's delete that did not land is tried again before anything can be added (T40).
  if (current !== undefined && "project" in current) await clearRemoved(store, listed.folder, current.project).catch(() => undefined);
  // While this one was read, projects began to move into another store, where it would be left
  // behind, or another project opened, whose lock would never be let go once this one replaced it.
  const { library, session } = host.state();
  if (library.place.store !== store || session !== undefined) {
    hold.release();
    return { ok: false, error: { code: library.place.store === store ? "session-open" : "busy-moving" } };
  }
  if (current !== undefined && "project" in current && current.project.id === listed.id) {
    let migrated: Awaited<ReturnType<typeof migrateToTag>> | undefined;
    try {
      migrated = current.source === READER_TAG ? undefined : await migrateToTag(store, current, READER_TAG);
    } catch {
      hold.release();
      return raised(host, { code: "change-failed" });
    }
    const project = migrated?.project ?? current.project;
    const opened = openSession(host.session, { store, folder: listed.folder, project, migrated: migrated !== undefined, standIns }, hold, () => {
      host.dispatch({ type: "closed" });
      void refresh(host);
    });
    host.dispatch({ type: "opened", session: opened });
    noticeUnreadable(host, listed.folder, standIns);
    opened.begin();
    return { ok: true, value: opened.session };
  }
  hold.release();
  const gone = raised(host, { code: "project-gone", data: { name: listed.name } });
  await refresh(host);
  return gone;
}
