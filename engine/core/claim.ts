// The two ways the engine claims documents from the account's allowance
// (docs/designs/accounts-and-offline.md, section 8): the write step's `keep`, which adding files and
// making a project from them share, and import's `allowed`, before it copies.
import type { AllowancePort } from "../api/facade";
import type { Allowed, Keep } from "./stored/projects";

/** Keeps the written documents the allowance grants; with no answer, none. */
export const keepClaimed =
  (allowance: AllowancePort): Keep =>
  async (ids) => {
    if (ids.length === 0) return { kept: [], reason: "free-limit" };
    const granted = await allowance.claim(ids, false);
    return granted === "unreachable" ? { kept: [], reason: "count-unreachable" } : { kept: granted, reason: "free-limit" };
  };

/**
 * Allows a project's documents only when the allowance grants every one. A refused claim grants
 * just the ids the account had counted before, so the rest are those it has not added.
 */
export const allowedClaimed =
  (allowance: AllowancePort): Allowed =>
  async (ids) => {
    if (ids.length === 0) return undefined;
    const granted = await allowance.claim(ids, true);
    if (granted === "unreachable") return "count-unreachable";
    if (granted.length === ids.length) return undefined;
    const left = allowance.budget();
    return { needed: ids.length - granted.length, left: left === "unlimited" ? 0 : left };
  };
