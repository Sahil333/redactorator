// The folder on this computer that holds the projects, once the user picks one, and each
// account's subfolder of it and of the browser's own storage, or the picked folder itself when it
// is the account's own (docs/designs/accounts-and-offline.md, Technical Plan, section 10). Chrome can remember a picked folder only as a handle kept in
// IndexedDB.

import { isAccountId, type AccountId } from "./account/client";
import { forget, keep, kept } from "./keyValue";

// Chrome's folder picker and permission calls, which TypeScript's DOM types leave out.
declare global {
  interface Window {
    showDirectoryPicker(options: { readonly id?: string; readonly mode: FileSystemPermissionMode }): Promise<FileSystemDirectoryHandle>;
  }
  type FileSystemPermissionMode = "read" | "readwrite";
  interface FileSystemHandle {
    queryPermission(options: { readonly mode: FileSystemPermissionMode }): Promise<PermissionState>;
    requestPermission(options: { readonly mode: FileSystemPermissionMode }): Promise<PermissionState>;
  }
}

/** The key the account's projects folder is remembered under: each account on this browser remembers its own. */
const rememberedKey = (accountId: AccountId) => `projects-folder/${accountId}`;

/** The projects folder `accountId` picked on an earlier visit, if any. */
export async function rememberedFolder(accountId: AccountId): Promise<FileSystemDirectoryHandle | undefined> {
  const folder = await kept(rememberedKey(accountId));
  return folder instanceof FileSystemDirectoryHandle ? folder : undefined;
}

/** Remembers `folder` as where `accountId`'s projects are kept, for later visits. */
export const rememberFolder = (accountId: AccountId, folder: FileSystemDirectoryHandle) => keep(rememberedKey(accountId), folder);

/** Forgets the projects folder `accountId` picked on this browser, as a sign-out with no connection does. */
export const forgetFolder = (accountId: AccountId) => forget(rememberedKey(accountId));

/**
 * The folder that holds `accountId`'s projects and settings: `root` itself when it is that folder,
 * as a person may pick it, since the folders show in Finder by their ids; otherwise the subfolder of
 * `root` named by the id, made if need be.
 */
export const accountFolder = async (root: FileSystemDirectoryHandle, accountId: AccountId) =>
  root.name === accountId ? root : root.getDirectoryHandle(accountId, { create: true });

/** Whether `folder` is another account's own folder, by its name: picked, the app would show that account's projects to this one. */
export const isAnotherAccountsFolder = (folder: FileSystemDirectoryHandle, accountId: AccountId) => folder.name !== accountId && isAccountId(folder.name);

/** Whether `folder` holds a project: a folder of its own. Project folders never start with a dot; the settings' folder does. */
async function holdsProjects(folder: FileSystemDirectoryHandle): Promise<boolean> {
  for await (const [name, handle] of folder.entries()) {
    if (handle.kind === "directory" && !name.startsWith(".")) return true;
  }
  return false;
}

/** Whether `root` also holds projects made by an account other than `accountId`, in that account's subfolder. */
export async function otherAccounts(root: FileSystemDirectoryHandle, accountId: AccountId): Promise<boolean> {
  // The account's own folder, picked, holds no other account's; a page cannot see the folders beside it.
  if (root.name === accountId) return false;
  for await (const [name, handle] of root.entries()) {
    if (name !== accountId && isAccountId(name) && handle instanceof FileSystemDirectoryHandle && (await holdsProjects(handle))) return true;
  }
  return false;
}

/** Asks the user to pick a folder; undefined when they cancel. */
export async function pickFolder(id: string, mode: FileSystemPermissionMode): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    return await window.showDirectoryPicker({ id, mode });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return undefined;
    throw error;
  }
}

/** Whether `folder` is still there: it may have been moved, renamed or deleted since it was picked. */
export async function stillThere(folder: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    await folder.entries().next();
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return false;
    throw error;
  }
}
