import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Library } from "../engine/api/facade";
import type { LibraryState } from "../engine/api/state";
import type { createBrowserEngine } from "../engine/host-browser/createBrowserEngine";
import { folderStore } from "../engine/host-browser/stores";
import type { Store } from "../engine/storage/store";
import type { AccountId } from "./account/client";
import type { FolderProblem } from "./errors";
import { accountFolder, isAnotherAccountsFolder, otherAccounts, pickFolder, rememberedFolder, rememberFolder, stillThere } from "./projectsFolder";

// Projects are kept until the browser is told otherwise; Chrome decides without asking the user.
export const keepStorage = () => void navigator.storage.persist().catch(() => undefined);

type FirstStore = Parameters<typeof createBrowserEngine>[0];

/** The remembered folder, when the user must act before the page can use it. */
export interface Waiting {
  /** `reopen`: Chrome asks again, on a later visit, before the page may use it. `missing`: it was moved, renamed or deleted since it was picked. */
  readonly kind: "reopen" | "missing";
  readonly name: string;
}

/** The account's projects kept in the browser's own storage, in the account's subfolder beside the downloaded model. */
const inBrowser = async (accountId: AccountId) => folderStore(await accountFolder(await navigator.storage.getDirectory(), accountId));

/**
 * The store for the account's folder in `folder`, or `folder` itself when it is the account's own
 * folder, and whether `folder` also holds another
 * account's projects. Another account's folder that can't be read only goes unmentioned: it never
 * keeps this account from its own projects.
 */
async function inFolder(folder: FileSystemDirectoryHandle, accountId: AccountId) {
  const [store, others] = await Promise.all([accountFolder(folder, accountId).then(folderStore), otherAccounts(folder, accountId).catch(() => false)]);
  return { store, others };
}

interface First {
  readonly first: FirstStore;
  readonly waiting?: Waiting;
  readonly others: boolean;
}

/** Where the account's projects are first kept: in the remembered folder, if the page may use it, adopting what is still inside Chrome; otherwise inside Chrome. */
async function firstStore(folder: FileSystemDirectoryHandle | undefined, accountId: AccountId): Promise<First> {
  if (folder === undefined) return { first: { store: await inBrowser(accountId) }, others: false };
  const { name } = folder;
  if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted") return { first: {}, waiting: { kind: "reopen", name }, others: false };
  if (!(await stillThere(folder))) return { first: {}, waiting: { kind: "missing", name }, others: false };
  const { store, others } = await inFolder(folder, accountId);
  return { first: { store, adoptFrom: await inBrowser(accountId), folderName: name }, others };
}

/**
 * The folder the account's projects are kept in, as far as the browser decides it: the one the
 * account remembered from an earlier visit, Chrome's permission to use it, picking folders, and
 * asking the browser to keep what is stored inside it. Every store is the account's folder: a
 * subfolder of a folder, or the picked folder when it is the account's own. A picked folder that is
 * another account's own is refused. `onFirst` gets the store to start with once it is known. `onProblem` gets what went
 * wrong, or undefined once projects live in a newly picked folder.
 */
export function useProjectsFolder(
  accountId: AccountId,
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
    rememberedFolder(accountId)
      .then((folder) => {
        folderRef.current = folder;
        return firstStore(folder, accountId);
      })
      .then(
        ({ first, waiting: card, others: shared }) => {
          if (!live) return;
          setWaiting(card);
          foundOthers(shared);
          found(first);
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
  }, [accountId]);

  // A folder on disk keeps its files whatever the browser does.
  const keptInBrowser = library?.place.kind === "browser" && (library.projects?.length ?? 0) > 0;
  useEffect(() => {
    if (keptInBrowser) keepStorage();
  }, [keptInBrowser]);

  /** Projects now live in the account's folder in `folder`, or in `folder` itself when it is that; those still inside Chrome move in. */
  async function moveInto(library: Library, folder: FileSystemDirectoryHandle) {
    const { store, others: shared } = await inFolder(folder, accountId);
    folderRef.current = folder;
    setWaiting(undefined);
    foundOthers(shared);
    await library.folders.switchTo(store, { name: folder.name, adoptFrom: await inBrowser(accountId) });
    onProblem(undefined);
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
        const folder = await pickFolder("redactorator-projects", "readwrite");
        if (folder === undefined) return;
        if (isAnotherAccountsFolder(folder, accountId)) {
          onProblem({ code: "another-account", data: { name: folder.name } });
          return;
        }
        // The folder picked is checked before the account's subfolder is made in it, so a refused pick leaves nothing behind.
        const checked = await library.folders.check(folderStore(folder));
        if (!checked.ok) onProblem({ code: "folder-not-chosen" });
        else if (checked.value === "one-project") onProblem({ code: "one-project", data: { name: folder.name } });
        else {
          await rememberFolder(accountId, folder);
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
