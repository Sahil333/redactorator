import type { User } from "./state";

// The project that was open when the app was left for sign-in or payment, or for one of the gate's
// pages, so it opens again when the app comes back. Only the project's id, per user, in this
// tab's own storage: never anything from a document, and nothing in an address.

const key = (userId: User["id"]) => `reopen-project/${userId}`;

export const rememberOpenProject = (userId: User["id"], projectId: string): void => sessionStorage.setItem(key(userId), projectId);

/** The project to open again for `userId`, forgotten as it is read, so it opens once. */
export function takeOpenProject(userId: User["id"]): string | undefined {
  const projectId = sessionStorage.getItem(key(userId)) ?? undefined;
  sessionStorage.removeItem(key(userId));
  return projectId;
}
