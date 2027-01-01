import { isRecord } from "../../engine/model/guards";
import { change, kept } from "../keyValue";
import { userFolder } from "../projectsFolder";
import { isAccountId, isStrings, type AccountId, type Granted } from "./client";

// What the browser keeps of a visitor's documents, and how it tells a visitor from someone who
// signed out (docs/designs/try-before-sign-in.md, sections 2 and 3). Nothing here sends a request.

/** The documents a visitor may add, ever, in one browser. */
export const visitorDocuments = 3;

/** The ids of the documents a visitor added, never cleared by the app. Ids, not a number, so a removed file comes back to its project for free. */
const documentsKey = "visitor-documents";

// The kept value's shape.
const version = 1;

/** The kept ids; a value of another shape or version counts as one that cannot be read. */
function idsIn(value: unknown): readonly string[] {
  if (value === undefined) return [];
  if (!isRecord(value) || value.version !== version || !isStrings(value.ids)) throw new Error("The visitor's documents cannot be read");
  return value.ids;
}

const roomIn = (ids: readonly string[]) => Math.max(0, visitorDocuments - ids.length);

/** Whether `file`, which says whose the visitor's folder is, names an account. */
async function namesOwner(file: FileSystemFileHandle): Promise<boolean> {
  const text = await (await file.getFile()).text();
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) && isAccountId(value.owner);
  } catch {
    return false;
  }
}

/** Whether someone has signed in on this browser: an account's folder is in its storage, or one owns the visitor's. */
async function someoneSignedIn(): Promise<boolean> {
  for await (const [name, handle] of (await navigator.storage.getDirectory()).entries()) {
    if (isAccountId(name)) return true;
    if (name === "visitor.json" && handle instanceof FileSystemFileHandle && (await namesOwner(handle))) return true;
  }
  return false;
}

/** Makes the folder that tells this browser from a visitor's, as soon as `accountId` is signed in. The app goes on without it. */
export async function noteSignedIn(accountId: AccountId): Promise<void> {
  try {
    await userFolder(await navigator.storage.getDirectory(), accountId);
  } catch {
    // The account's app says itself when its projects cannot be kept.
  }
}

/**
 * How many documents a visitor may still add here; undefined where someone has signed in, and
 * "unknown" when the browser's storage cannot be read. When only the count cannot be read it is
 * whole, and the claim refuses.
 */
export async function visitorHere(): Promise<number | undefined | "unknown"> {
  try {
    if (await someoneSignedIn()) return undefined;
  } catch {
    return "unknown";
  }
  try {
    return roomIn(idsIn(await kept(documentsKey)));
  } catch {
    return visitorDocuments;
  }
}

/**
 * Takes this tab's share of the lock a visitor's app holds while it runs, so that the visitor's
 * folder is neither moved nor deleted under it, and gives what lets it go. It waits for a tab that
 * is moving or deleting the folder.
 */
export function asVisitor(): Promise<() => void> {
  return new Promise((taken, failed) => {
    const { promise: over, resolve: letGo } = Promise.withResolvers<void>();
    navigator.locks
      .request("redactorator-visitor-app", { mode: "shared" }, () => {
        taken(letGo);
        return over;
      })
      .catch(failed);
  });
}

/**
 * Counts a visitor's new documents, as the server does a free account's (server/claim.ts): ids
 * counted before at no cost, then new ones until 3 are; with `allOrNothing`, every new one or none.
 */
export async function claimHere(ids: readonly string[], allOrNothing: boolean): Promise<Granted | "no-answer"> {
  try {
    const { ids: counted } = await change(documentsKey, (value) => {
      const before = idsIn(value);
      const fresh = ids.filter((id) => !before.includes(id));
      const room = roomIn(before);
      return { version, ids: [...before, ...(allOrNothing && fresh.length > room ? [] : fresh.slice(0, room))] };
    });
    return { granted: ids.filter((id) => counted.includes(id)), remaining: roomIn(counted) };
  } catch {
    return "no-answer";
  }
}
