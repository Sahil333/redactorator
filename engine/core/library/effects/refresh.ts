import type { EngineError, Result } from "../../../api/errors";
import type { ProjectSummary } from "../../../api/state";
import { everyDocument, phaseOf } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { listProjects, type ProjectEntries } from "../../stored/projects";
import { countNeedPassword } from "../../stored/waiting";
import type { LibraryHost } from "../host";

export const readFailed: EngineError = { code: "projects-read-failed" };

/** The projects in `store` as Home lists them, each with how many of its files need a password. */
export async function projectSummaries(store: Store): Promise<ProjectSummary[]> {
  const summary = async (entry: ProjectEntries[number]): Promise<ProjectSummary> => {
    if ("problem" in entry) return { folder: entry.folder, unreadable: entry.problem };
    const { folder, project } = entry;
    // A document still being read counts as one of the project's, with no marks and not approved.
    const documents = everyDocument(project);
    return {
      folder,
      id: project.id,
      name: project.name,
      archived: project.archived,
      marks: documents.reduce((sum, document) => sum + document.marks.length, 0),
      approved: documents.filter((document) => phaseOf(document) === "approved").length,
      documents: documents.length,
      needPassword: await countNeedPassword(store, folder, project),
    };
  };
  return Promise.all((await listProjects(store, READER_TAG)).map(summary));
}

/** Lists the projects again. Only the newest list lands: one started later may finish first. */
export function refresh(host: LibraryHost): Promise<Result<void>> {
  return new Promise((resolve) => host.dispatch({ type: "refreshStarted" }, () => resolve(listAgain(host))));
}

async function listAgain(host: LibraryHost): Promise<Result<void>> {
  const { list, place } = host.state().library;
  const newest = () => host.state().library.list.started === list.started;
  if (place.store === undefined) return { ok: true, value: undefined };
  try {
    const projects = await projectSummaries(place.store);
    if (newest()) host.dispatch({ type: "listed", projects });
    return { ok: true, value: undefined };
  } catch {
    if (newest()) host.dispatch({ type: "problemRaised", error: readFailed });
    return { ok: false, error: readFailed };
  }
}
