// The folder on this computer that holds the projects, once the user picks one, and each
// account's subfolder of it and of the browser's own storage (docs/designs/accounts-and-offline.md,
// Technical Plan, section 10). Chrome can remember a picked folder only as a handle kept in
// IndexedDB.

import { isAccountId, type AccountId } from "./account/client";
import { keep, kept } from "./keyValue";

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

/** The top of the browser's own storage, where each account's subfolder and the downloaded model live. */
export const browserFolder = (): Promise<FileSystemDirectoryHandle> => navigator.storage.getDirectory();

/** The subfolder of `root` that holds `accountId`'s projects and settings, made if need be. */
export const accountFolder = (root: FileSystemDirectoryHandle, accountId: AccountId) => root.getDirectoryHandle(accountId, { create: true });

/** Whether `folder` holds a project: a folder of its own. Project folders never start with a dot; the settings' folder does. */
async function holdsProjects(folder: FileSystemDirectoryHandle): Promise<boolean> {
  for await (const [name, handle] of folder.entries()) {
    if (handle.kind === "directory" && !name.startsWith(".")) return true;
  }
  return false;
}

/** Whether `root` also holds projects made by an account other than `accountId`, in that account's subfolder. */
export async function otherAccounts(root: FileSystemDirectoryHandle, accountId: AccountId): Promise<boolean> {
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
