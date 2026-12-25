import type { Project } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { saveProject } from "../../stored/projects";
import type { SessionChange } from "../changes";

interface Saving {
  readonly store: Store;
  readonly folder: string;
  /** The project record as it is now; undefined once the Session is closed. */
  latest(): Project | undefined;
  dispatch(change: SessionChange): void;
}

/**
 * Saving one Session's project record and its other files: its findings files and its table of
 * stand-ins. Every change is saved as it is made; changes made while a save is under way are
 * saved together next. A failed save is tried again by the next change or flush. The project is
 * "saved" only once the record and every file are written.
 */
export function saver({ store, folder, latest, dispatch }: Saving) {
  let unsaved = false;
  // True while a write waits behind the one under way; it will write the latest project.
  let queued = false;
  let writing = Promise.resolve(true);
  /**
   * The files still to write, by path, with their content, or undefined to remove one;
   * in the order each was last asked for, so a crash leaves the files as they were at some step.
   */
  const files = new Map<string, string | undefined>();

  /** Writes the project record if it changed; false if that failed. */
  async function saveRecord(): Promise<boolean> {
    if (!unsaved) return true;
    unsaved = false;
    const project = latest();
    if (project === undefined) return true;
    try {
      await saveProject(store, { folder, project }, READER_TAG);
      return true;
    } catch {
      unsaved = true;
      return false;
    }
  }

  /** Writes and removes the files waiting, one after another; false at the first that failed, which waits with those after it. */
  async function saveFiles(): Promise<boolean> {
    for (const [path, content] of [...files]) {
      try {
        if (content === undefined) await store.remove(path);
        else await store.write(path, content);
      } catch {
        return false;
      }
      // Asked for again while it was written, it stays for the next round.
      if (files.get(path) === content) files.delete(path);
    }
    return true;
  }

  /** Saves now. Resolves once every change so far is written: true if they all landed. */
  function flush(): Promise<boolean> {
    if ((!unsaved && files.size === 0) || queued) return writing;
    queued = true;
    // Writes go one after another, so an older project or file never lands after a newer one.
    writing = writing.then(async () => {
      queued = false;
      const landed = (await saveRecord()) && (await saveFiles());
      if (!landed) dispatch({ type: "saveFailed" });
      else if (!unsaved && files.size === 0) dispatch({ type: "saved" });
      return landed;
    });
    return writing;
  }

  /**
   * The one write that makes a version exist (docs/designs/phased-workbench.md, section 7, step 6):
   * once every write asked for before it has landed, `make` builds the record from the project as it
   * is then, and that record is written; `landed` runs with it at once, before any later write.
   * "failed" when a write before it, or its own, failed; "refused" when `make` gave no record.
   */
  function commit(make: (latest: Project) => Project | undefined, landed: (project: Project) => void): Promise<"landed" | "failed" | "refused"> {
    const result = writing.then(async () => {
      if (!(await saveRecord()) || !(await saveFiles())) return "failed" as const;
      const current = latest();
      const project = current && make(current);
      if (project === undefined) return "refused" as const;
      try {
        await saveProject(store, { folder, project }, READER_TAG);
      } catch {
        return "failed" as const;
      }
      landed(project);
      return "landed" as const;
    });
    writing = result.then((outcome) => outcome !== "failed");
    return result;
  }

  return {
    flush,
    commit,
    /** The effect of every change to the project record. */
    changed: () => {
      unsaved = true;
      void flush();
    },
    /** Writes `content` to the file at `path`, or removes it when undefined, after every write asked for so far. */
    file(path: string, content: string | undefined) {
      files.delete(path);
      files.set(path, content);
      dispatch({ type: "filing" });
      void flush();
    },
  };
}
