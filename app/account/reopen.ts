import type { AccountId } from "./client";

// The project that was open when the app was left for sign-in or payment, or for one of the gate's
// pages, so it opens again when the app comes back. Only the project's id, per account, in this
// tab's own storage: never anything from a document, and nothing in an address.

const key = (accountId: AccountId) => `reopen-project/${accountId}`;

export const rememberOpenProject = (accountId: AccountId, projectId: string): void => sessionStorage.setItem(key(accountId), projectId);

/** The project to open again for `accountId`, forgotten as it is read, so it opens once. */
export function takeOpenProject(accountId: AccountId): string | undefined {
  const projectId = sessionStorage.getItem(key(accountId)) ?? undefined;
  sessionStorage.removeItem(key(accountId));
  return projectId;
}
