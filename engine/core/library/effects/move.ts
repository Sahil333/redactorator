import type { EngineError, Result } from "../../../api/errors";
import type { Settings } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import type { StoredFileProblem } from "../../formats/project";
import { listProjects, loadSettings, moveProjects } from "../../stored/projects";
import type { LibraryHost } from "../host";
import { projectSummaries, readFailed } from "./refresh";

const settingsProblems = (settings: Settings | StoredFileProblem): EngineError[] =>
  typeof settings === "string" ? [{ code: settings === "damaged" ? "settings-damaged" : "settings-newer" }] : [];

/** Moves every project and the settings from `from` into `into`; the problems say what stayed behind. */
async function moveIn(host: LibraryHost, from: Store, into: Store, name: string) {
  try {
    if ((await listProjects(from, READER_TAG)).length > 0) host.dispatch({ type: "moveStarted" });
    const leftBehind = await moveProjects(from, into, host.lock, READER_TAG);
    return { leftBehind, problems: leftBehind.map((project): EngineError => ({ code: "left-behind", data: { name: project, into: name } })) };
  } catch {
    return { leftBehind: [], problems: [{ code: "not-moved", data: { name } } satisfies EngineError] };
  }
}

/**
 * Reads the store projects now live in, called `name`, or "" for the browser's own: first moving in
 * the projects kept in each of `adoptFrom`, in turn, all of them the first time and later any left behind.
 */
export async function loadStore(host: LibraryHost, store: Store, adoptFrom: readonly Store[], name: string): Promise<Result<{ readonly leftBehind: readonly string[] }>> {
  const moved: Awaited<ReturnType<typeof moveIn>>[] = [];
  for (const from of adoptFrom) moved.push(await moveIn(host, from, store, name));
  try {
    const [projects, settings] = await Promise.all([projectSummaries(store), loadSettings(store)]);
    host.dispatch({ type: "storeLoaded", projects, settings, problems: [...settingsProblems(settings), ...moved.flatMap(({ problems }) => problems)] });
    return { ok: true, value: { leftBehind: moved.flatMap(({ leftBehind }) => leftBehind) } };
  } catch {
    host.dispatch({ type: "storeLoadFailed" });
    return { ok: false, error: readFailed };
  }
}
