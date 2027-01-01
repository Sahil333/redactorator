// The folder a visitor's projects are kept in, and `visitor.json` beside it, which says whose the
// folder has become (docs/designs/try-before-sign-in.md, section 5). Used with no engine running.
import { folderStore, privateStore } from "../browser-store/store";
import { projectSummaries } from "../core/library/effects/refresh";
import { isName, isRecord } from "../model/guards";
import { RECORDS_FOLDER } from "../model/project";
import type { Store } from "../storage/store";

/** The folder's name, which is also the id the app knows a visitor by, so the compiler holds the two together. */
export const visitorsFolder = "visitor";
const ownerFile = "visitor.json";
const version = 1;

/**
 * What `visitor.json` says of the visitor's folder: nothing, the account that owns it, or that it is
 * being deleted. "unreadable" is a file that is there and says none of these, or a later version's.
 */
export type VisitorFolder = "none" | "deleting" | "unreadable" | { readonly owner: string };

function parsed(text: string): VisitorFolder {
  // The browser makes a file before it writes it, so a tab closed then leaves an empty one.
  if (text === "") return "none";
  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value) || value.version !== version) return "unreadable";
    if (value.deleting === true) return "deleting";
    return isName(value.owner) ? { owner: value.owner } : "unreadable";
  } catch {
    return "unreadable";
  }
}

/** Whose the visitor's folder is. It fails only when the browser's storage as a whole cannot be read. */
export async function visitorFolder(): Promise<VisitorFolder> {
  const store = await privateStore();
  try {
    const file = await store.read(ownerFile);
    return file === undefined ? "none" : parsed(new TextDecoder().decode(file));
  } catch {
    return "unreadable";
  }
}

/** A visitor's project as the move page lists it; with no name when its record cannot be read. */
export interface VisitorProject {
  readonly folder: string;
  readonly name?: string;
  /** Its files, those that wait for a password among them. */
  readonly documents: number;
}

/** The visitor's folder as a store, or undefined when there is none: looking makes none. */
async function visitorStore(): Promise<Store | undefined> {
  const root = await navigator.storage.getDirectory();
  for await (const [name, handle] of root.entries()) if (name === visitorsFolder && handle instanceof FileSystemDirectoryHandle) return folderStore(handle);
  return undefined;
}

/** The projects in the visitor's folder, by name, those that cannot be read last. */
export async function listVisitor(): Promise<readonly VisitorProject[]> {
  const store = await visitorStore();
  if (store === undefined) return [];
  const projects = (await projectSummaries(store)).map(
    (listed): VisitorProject =>
      "unreadable" in listed ? { folder: listed.folder, documents: 0 } : { folder: listed.folder, name: listed.name, documents: listed.documents + listed.needPassword },
  );
  return projects.toSorted((a, b) => Number(a.name === undefined) - Number(b.name === undefined) || (a.name ?? "").localeCompare(b.name ?? "") || a.folder.localeCompare(b.folder));
}

/** The lock a visitor's app shares while it runs, and that whoever moves or deletes the folder has alone. */
export const visitorLock = "redactorator-visitor-app";

/** Runs `act` while no tab runs a visitor's app or answers for the folder; "open" when one does. */
const alone = <T>(act: () => Promise<T>): Promise<T | "open"> => navigator.locks.request(visitorLock, { ifAvailable: true }, async (lock) => (lock === null ? "open" : act()));

/**
 * What came of an answer about the folder: "done"; "open", with a visitor's app running in another
 * tab; "answered", when the folder has an owner already or its projects are gone; "failed"; or the
 * projects there are now, when they are not those the person was shown.
 */
export type Answered = "done" | "open" | "answered" | "failed" | readonly VisitorProject[];

/** Why the projects `shown` cannot be answered for as they were shown; undefined when they can. */
async function outdated(state: VisitorFolder, shown: readonly VisitorProject[]): Promise<Answered | undefined> {
  if (state !== "none") return "answered";
  const now = await listVisitor();
  if (now.length === 0) return "answered";
  return JSON.stringify(now) === JSON.stringify(shown) ? undefined : now;
}

const write = async (says: { readonly owner: string } | { readonly deleting: true }) => (await privateStore()).write(ownerFile, JSON.stringify({ version, ...says }));

/** Names `owner` as the account the visitor's folder belongs to, which moves the projects `shown` with nothing copied. */
export async function takeOver(owner: string, shown: readonly VisitorProject[]): Promise<Answered> {
  try {
    return await alone(async () => {
      const why = await outdated(await visitorFolder(), shown);
      if (why !== undefined) return why;
      await write({ owner });
      return "done";
    });
  } catch {
    return "failed";
  }
}

/** Deletes the folder whole, whatever is in it, and then the file that says it is being deleted. */
async function removeAll(): Promise<void> {
  const store = await privateStore();
  await store.remove(visitorsFolder);
  await store.remove(ownerFile);
}

/** Deletes the visitor's folder with the projects `shown`; a deletion under way is gone on with, whatever it has left. */
export async function deleteVisitor(shown: readonly VisitorProject[]): Promise<Answered> {
  try {
    return await alone(async () => {
      const state = await visitorFolder();
      if (state !== "deleting") {
        const why = await outdated(state, shown);
        if (why !== undefined) return why;
        await write({ deleting: true });
      }
      await removeAll();
      return "done";
    });
  } catch {
    return "failed";
  }
}

/** Finishes a deletion that a closed tab cut short. One that fails again is left for the next start: it keeps nobody from the app. */
export async function finishDeletion(): Promise<void> {
  try {
    if ((await visitorFolder()) !== "deleting") return;
    await alone(async () => {
      if ((await visitorFolder()) === "deleting") await removeAll();
    });
  } catch {
    // Nothing is read from a folder being deleted.
  }
}

/** Removes the settings of a visitor who left no project, whose own mark types may hold words they typed, unless a visitor's app is running. */
export async function forgetVisitorSettings(): Promise<void> {
  await alone(async () => {
    if ((await visitorFolder()) === "none" && (await listVisitor()).length === 0) await (await privateStore()).remove(`${visitorsFolder}/${RECORDS_FOLDER}`);
  });
}
