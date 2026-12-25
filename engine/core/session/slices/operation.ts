import type { SessionState } from "../../../api/state";
import type { SessionChange } from "../changes";

export interface OperationPart {
  readonly operation: SessionState["operation"];
  readonly save: SessionState["save"];
  /** While the Session closes, it takes no more commands. */
  readonly closing: boolean;
  readonly adding: SessionState["adding"];
}

export const firstOperation: OperationPart = { operation: "idle", save: "saved", closing: false, adding: [] };

/** The records that change the project record: each is saved as it is made. */
const changesRecord = new Set<SessionChange["type"]>([
  "markAdded",
  "markSpread",
  "markRetyped",
  "markRemoved",
  "proposalsAnswered",
  "linked",
  "undo",
  "redo",
  "approved",
  "draftStarted",
  "runStarted",
  "runEnded",
  "draftDiscarded",
  "versionFileKept",
  "documentsAdded",
  "reanchored",
  "findingsApplied",
  "profileSet",
  "projectRenamed",
  "documentJoined",
  "documentRemoved",
]);

/** What the Session does after each record that starts or ends an operation. */
const operationAfter: Partial<Record<SessionChange["type"], SessionState["operation"]>> = {
  addStarted: "adding",
  documentsAdded: "idle",
  addFailed: "idle",
  planning: "planning",
  planned: "confirming",
  approved: "idle",
  applyStarted: "applying",
  applied: "idle",
  applyFailed: "idle",
  updateStarted: "updating",
  updateFinished: "idle",
  findingsApplying: "marking",
  findingsApplied: "idle",
  findingsNotApplied: "idle",
  joinStarted: "joining",
  versionWriting: "applying",
};

/** The operation after `change`: a join, saved or not, ends the join and no other operation. */
function operationOf(operation: SessionState["operation"], change: SessionChange): SessionState["operation"] {
  // A join ends only the join: an update the document's missing files started meanwhile goes on.
  if (change.type === "ocrStopped" || change.type === "documentJoined") return operation === "joining" ? "idle" : operation;
  // An approval that fails or is cancelled ends only the approval: its search may have found a
  // reading missing and started an update, which goes on.
  if (change.type === "approvalFailed" || change.type === "approvalCancelled") return operation === "planning" || operation === "confirming" ? "idle" : operation;
  // A version's file ends only its own hold on the worker.
  if (change.type === "versionWritten") return operation === "applying" ? "idle" : operation;
  return operationAfter[change.type] ?? operation;
}

function saveAfter(save: SessionState["save"], change: SessionChange): SessionState["save"] {
  if (changesRecord.has(change.type) || change.type === "filing") return "saving";
  if (change.type === "saved") return "saved";
  return change.type === "saveFailed" ? "failed" : save;
}

function closingAfter(closing: boolean, change: SessionChange): boolean {
  if (change.type === "closeStarted") return true;
  return change.type === "closeFailed" ? false : closing;
}

function addingAfter(adding: OperationPart["adding"], change: SessionChange): OperationPart["adding"] {
  if (change.type === "addStarted") return change.files;
  const ended = change.type === "documentsAdded" || change.type === "addFailed";
  return ended && adding.length > 0 ? [] : adding;
}

/** What the Session is doing, whether the project is saved, whether the Session is closing, and the files being added. */
export function operation(part: OperationPart, change: SessionChange): OperationPart {
  const next: OperationPart = {
    operation: operationOf(part.operation, change),
    save: saveAfter(part.save, change),
    closing: closingAfter(part.closing, change),
    adding: addingAfter(part.adding, change),
  };
  return next.operation === part.operation && next.save === part.save && next.closing === part.closing && next.adding === part.adding ? part : next;
}
