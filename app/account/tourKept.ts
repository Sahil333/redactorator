import type { AccountId, TourState } from "./client";
import type { User } from "./state";

// What the browser keeps of the tour (docs/designs/try-before-sign-in.md, section 7): the demo
// project of a tour under way, by user, and a visitor's answer to its offer. A project id and one of
// three words, never anything from a document. Nothing here sends a request.

const demoKey = (userId: User["id"]) => `tour-demo/${userId}`;

/** The id of the demo project `userId`'s tour made, kept while it lives: one left by a closed tab is deleted at the next start. */
export const keptDemo = (userId: User["id"]): string | undefined => localStorage.getItem(demoKey(userId)) ?? undefined;
export const keepDemo = (userId: User["id"], projectId: string): void => localStorage.setItem(demoKey(userId), projectId);
export const forgetDemo = (userId: User["id"]): void => localStorage.removeItem(demoKey(userId));

/** Hands a visitor's demo to the account their projects moved to, whose app deletes it as it starts. */
export function handDemoTo(accountId: AccountId): void {
  const demo = keptDemo("visitor");
  if (demo !== undefined) keepDemo(accountId, demo);
  forgetDemo("visitor");
}

const answerKey = "visitor-tour";

/** A visitor's answer to the tour's offer, or that they hid the tour button; "new" until they answer. */
export function visitorsTour(): TourState {
  const kept = localStorage.getItem(answerKey);
  return kept === "answered" || kept === "hidden" ? kept : "new";
}

/** Keeps a visitor's answer. A hidden button stays hidden, as it does for an account. */
export function keepVisitorsTour(tour: Exclude<TourState, "new">): void {
  if (visitorsTour() === "hidden") return;
  try {
    localStorage.setItem(answerKey, tour);
  } catch {
    // With no room to keep it, it holds until the page is loaded again.
  }
}

/** The visitor's answer for the first account whose app opens, forgotten as it is read; undefined when there is none. */
export function takeVisitorsTour(): Exclude<TourState, "new"> | undefined {
  const tour = visitorsTour();
  localStorage.removeItem(answerKey);
  return tour === "new" ? undefined : tour;
}
