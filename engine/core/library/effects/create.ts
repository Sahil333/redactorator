import type { Refusal, Result } from "../../../api/errors";
import type { DemoPage, IncomingFile, Session } from "../../../api/facade";
import type { ProjectSummary } from "../../../api/state";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { keepClaimed } from "../../claim";
import { createProject, unnamed } from "../../stored/projects";
import { writeWaiting } from "../../stored/waiting";
import type { LibraryHost } from "../host";
import { openProject } from "./open";
import { projectSummaries, refresh } from "./refresh";

/** A new project's name, "Unnamed (n)": the lowest n that no listed project, archived ones included, has as its name. */
export const newName = (projects: readonly ProjectSummary[]): string => unnamed(projects.flatMap((entry) => ("name" in entry ? [entry.name] : [])));

/**
 * Makes a project in `store` of the chosen files that can be added and that the allowance grants,
 * and of those that need a password, which are listed in it, and opens it. Its name is chosen from the store as it is then, since another tab may have made a
 * project since this one listed them. Its result has no Session when no file could be added or
 * none was granted, or the project could not be made or opened; what went wrong in making or
 * opening it is a problem, and the refusals still come back. `demo`: what the Session's own model
 * finds, for the tour's project.
 */
export async function createFrom(host: LibraryHost, files: readonly IncomingFile[], store: Store, demo?: readonly DemoPage[]): Promise<Result<{ readonly session?: Session; readonly refused: readonly Refusal[] }>> {
  let refused: readonly Refusal[] = [];
  try {
    const taken = await host.intake(files, (at) => host.dispatch({ type: "createProgress", at }));
    refused = taken.refused;
    if (taken.added.length === 0 && taken.waiting.length === 0) return { ok: true, value: { refused } };
    const name = newName(await projectSummaries(store));
    const made = await createProject(store, name, taken.added, READER_TAG, keepClaimed(host.allowance), (folder) => writeWaiting(store, folder, taken.waiting));
    refused = [...refused, ...made.refused];
    if (made.stored === undefined) return { ok: true, value: { refused } };
    const { folder, project } = made.stored;
    await refresh(host);
    const opened = await openProject(host, { folder, id: project.id, name: project.name }, store, demo);
    return { ok: true, value: opened.ok ? { session: opened.value, refused } : { refused } };
  } catch {
    host.dispatch({ type: "problemRaised", error: { code: "change-failed" } });
    return { ok: true, value: { refused } };
  } finally {
    host.dispatch({ type: "createEnded" });
  }
}
