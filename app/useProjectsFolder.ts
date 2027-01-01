import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Library } from "../engine/api/facade";
import type { LibraryState } from "../engine/api/state";
import type { createBrowserEngine } from "../engine/host-browser/createBrowserEngine";
import { folderStore } from "../engine/host-browser/stores";
import { visitorFolder, visitorsFolder } from "../engine/host-browser/visitorFolder";
import type { Store } from "../engine/storage/store";
import type { User } from "./account/state";
import type { FolderProblem } from "./errors";
import { isAnotherAccountsFolder, otherAccounts, pickFolder, rememberedFolder, rememberFolder, stillThere, userFolder } from "./projectsFolder";

// Projects are kept until the browser is told otherwise; Chrome decides without asking the user.
export const keepStorage = () => void navigator.storage.persist().catch(() => undefined);

type FirstStore = Parameters<typeof createBrowserEngine>[0];

/** The remembered folder, when the user must act before the page can use it. */
export interface Waiting {
  /** `reopen`: Chrome asks again, on a later visit, before the page may use it. `missing`: it was moved, renamed or deleted since it was picked. */
  readonly kind: "reopen" | "missing";
  readonly name: string;
}

/**
 * The stores of the user's projects in the browser's own storage, beside the downloaded model: the one
 * they are kept in, then any other that may hold some. An account that took a visitor's projects over
 * keeps its own in the visitor's folder, and may have some in the folder named by its id. Everybody
 * else has the folder named by their id. `isShut`: nobody can be told whose the visitor's folder is,
 * so it is left alone.
 */
async function inBrowser(userId: User["id"]): Promise<{ readonly stores: readonly [Store, ...Store[]]; readonly isShut: boolean }> {
  const root = await navigator.storage.getDirectory();
  const own = folderStore(await userFolder(root, userId));
  if (userId === "visitor") return { stores: [own], isShut: false };
  const visitors = await visitorFolder();
  if (typeof visitors === "object" && visitors.owner === userId) return { stores: [folderStore(await userFolder(root, visitorsFolder)), own], isShut: false };
  return { stores: [own], isShut: visitors === "unreadable" };
}

/**
 * The store for the account's folder in `folder`, or `folder` itself when it is the account's own
 * folder, and whether `folder` also holds another
 * account's projects. Another account's folder that can't be read only goes unmentioned: it never
 * keeps this account from its own projects.
 */
async function inFolder(folder: FileSystemDirectoryHandle, userId: User["id"]) {
  const [store, others] = await Promise.all([userFolder(folder, userId).then(folderStore), otherAccounts(folder, userId).catch(() => false)]);
  return { store, others };
}

interface First {
  readonly first: FirstStore;
  readonly waiting?: Waiting;
  readonly others: boolean;
  /** The visitor's folder cannot be read, which is said once the account's own projects are open. */
  readonly isShut: boolean;
}

/** Where the account's projects are first kept: in the remembered folder, if the page may use it, adopting what is still inside Chrome; otherwise inside Chrome. */
async function firstStore(folder: FileSystemDirectoryHandle | undefined, userId: User["id"]): Promise<First> {
  if (folder === undefined) {
    const { stores: [store, ...adoptFrom], isShut } = await inBrowser(userId);
    return { first: { store, adoptFrom }, others: false, isShut };
  }
  const { name } = folder;
  if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted") return { first: {}, waiting: { kind: "reopen", name }, others: false, isShut: false };
  if (!(await stillThere(folder))) return { first: {}, waiting: { kind: "missing", name }, others: false, isShut: false };
  const { store, others } = await inFolder(folder, userId);
  const { stores, isShut } = await inBrowser(userId);
  return { first: { store, adoptFrom: stores, folderName: name }, others, isShut };
}

/**
 * The folder the account's projects are kept in, as far as the browser decides it: the one the
 * account remembered from an earlier visit, Chrome's permission to use it, picking folders, and
 * asking the browser to keep what is stored inside it. Every store is the account's folder: a
 * subfolder of a folder, or the picked folder when it is the account's own. A picked folder that is
 * another account's own is refused. `onFirst` gets the store to start with once it is known. `onProblem` gets what went
 * wrong, or undefined once projects live in a newly picked folder with nothing wrong.
 */
export function useProjectsFolder(
  userId: User["id"],
  library: LibraryState | undefined,
  onFirst: (first: FirstStore) => void,
  onProblem: (error: FolderProblem | undefined) => void,
) {
  const [waiting, setWaiting] = useState<Waiting | undefined>(undefined);
  // Whether the folder in use also holds projects made by another account, and how many times a
  // folder was found to hold them: counted, never reset, so the note shows again each time.
  const [others, setOthers] = useState({ holds: false, found: 0 });
  // The count whose note was dismissed: it stays away until a folder is found to hold them again.
  const [othersDismissed, setOthersDismissed] = useState<number | undefined>(undefined);
  const foundOthers = (holds: boolean) => setOthers(({ found: count }) => ({ holds, found: holds ? count + 1 : count }));
  // The remembered folder, to ask Chrome for again.
  const folderRef = useRef<FileSystemDirectoryHandle | undefined>(undefined);
  const found = useEffectEvent(onFirst);
  const failed = useEffectEvent(onProblem);

  useEffect(() => {
    let live = true;
    rememberedFolder(userId)
      .then((folder) => {
        folderRef.current = folder;
        return firstStore(folder, userId);
      })
      .then(
        ({ first, waiting: card, others: shared, isShut }) => {
          if (!live) return;
          setWaiting(card);
          foundOthers(shared);
          found(first);
          if (isShut) failed({ code: "visitor-unreadable" });
        },
        () => {
          if (!live) return;
          found({});
          failed({ code: "projects-read-failed" });
        },
      );
    return () => {
      live = false;
    };
  }, [userId]);

  // A folder on disk keeps its files whatever the browser does.
  const keptInBrowser = library?.place.kind === "browser" && (library.projects?.length ?? 0) > 0;
  useEffect(() => {
    if (keptInBrowser) keepStorage();
  }, [keptInBrowser]);

  /** Projects now live in the account's folder in `folder`, or in `folder` itself when it is that; those still inside Chrome move in. */
  async function moveInto(library: Library, folder: FileSystemDirectoryHandle) {
    const { store, others: shared } = await inFolder(folder, userId);
    folderRef.current = folder;
    setWaiting(undefined);
    foundOthers(shared);
    const { stores, isShut } = await inBrowser(userId);
    await library.folders.switchTo(store, { name: folder.name, adoptFrom: stores });
    onProblem(isShut ? { code: "visitor-unreadable" } : undefined);
  }

  return {
    waiting,
    /** The count of the note about another account's projects to show, or undefined for none. */
    others: others.holds && others.found !== othersDismissed ? others.found : undefined,
    /** Puts the note away until the folder is found to hold them again. */
    dismissOthers: () => setOthersDismissed(others.found),
    /** Asks for a folder to keep the projects in, remembers it, and moves the projects there. */
    chooseFolder: async (library: Library) => {
      try {
        const folder = await pickFolder("localguard-projects", "readwrite");
        if (folder === undefined) return;
        if (isAnotherAccountsFolder(folder, userId)) {
          onProblem({ code: "another-account", data: { name: folder.name } });
          return;
        }
        // The folder picked is checked before the account's subfolder is made in it, so a refused pick leaves nothing behind.
        const checked = await library.folders.check(folderStore(folder));
        if (!checked.ok) onProblem({ code: "folder-not-chosen" });
        else if (checked.value === "one-project") onProblem({ code: "one-project", data: { name: folder.name } });
        else {
          await rememberFolder(userId, folder);
          await moveInto(library, folder);
        }
      } catch {
        onProblem({ code: "folder-not-chosen" });
      }
    },
    /** Asks Chrome, on the user's click, to let the page use the remembered folder again. */
    reopenFolder: async (library: Library) => {
      const folder = folderRef.current;
      if (folder === undefined) return;
      if ((await folder.requestPermission({ mode: "readwrite" })) !== "granted") {
        onProblem({ code: "folder-not-allowed", data: { name: folder.name } });
        return;
      }
      try {
        if (await stillThere(folder)) await moveInto(library, folder);
        else setWaiting({ kind: "missing", name: folder.name });
      } catch {
        onProblem({ code: "projects-read-failed" });
      }
    },
    /** Asks for one project's folder, say one copied from another computer, to import. */
    pickProjectToImport: async (): Promise<Store | undefined> => {
      const folder = await pickFolder("redactorator-import", "read");
      return folder && folderStore(folder);
    },
  };
}
