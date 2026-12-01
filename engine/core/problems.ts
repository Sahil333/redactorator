import type { ErrorCode } from "../api/errors";
import type { Problem } from "../api/state";
import type { LibraryChange } from "./library/changes";
import type { SessionChange } from "./session/changes";

/** Problems of the open project that last until it closes: the notice that its table of stand-ins can't be read. */
const untilClosed = (current: readonly Problem[]) => current.filter(({ error }) => error.code === "stand-ins-unreadable");

/**
 * The problems that outlive the command that caused them. A store load replaces them with its own;
 * a project that opens, is taken to be changed, or is imported clears them. A failed approval, and
 * the notice that the table of stand-ins can't be read, which is raised after its project opens,
 * go with their project. The app shows the newest.
 */
export function problems(current: readonly Problem[], change: LibraryChange, revision: number): readonly Problem[] {
  switch (change.type) {
    case "storeLoaded":
      return [...untilClosed(current), ...change.problems.map((error) => ({ error, raisedAt: revision }))];
    case "storeLoadFailed":
      return [...untilClosed(current), { error: { code: "projects-read-failed" }, raisedAt: revision }];
    case "problemRaised":
      return [...current, { error: change.error, raisedAt: revision }];
    case "opened":
      return [];
    case "changeStarted":
    case "imported":
      return untilClosed(current);
    case "closed":
      return without(current, ["approval-failed", "stand-ins-unreadable"]);
    default:
      return current;
  }
}

const without = (current: readonly Problem[], codes: readonly ErrorCode[]) =>
  current.some(({ error }) => codes.includes(error.code)) ? current.filter(({ error }) => !codes.includes(error.code)) : current;

/** A failed approval is a problem until the next approval starts, or its project closes. */
export function approvalProblems(current: readonly Problem[], change: SessionChange, revision: number): readonly Problem[] {
  switch (change.type) {
    case "approvalFailed":
      return [...current, { error: { code: "approval-failed" }, raisedAt: revision }];
    case "planning":
      return without(current, ["approval-failed"]);
    default:
      return current;
  }
}
