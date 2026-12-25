import type { ErrorCode } from "../../api/errors";
import type { EngineState, SessionState } from "../../api/state";
import type { Stage } from "../../model/detection";
import { modelKinds } from "../../model/kinds";
import { modelSpec } from "../../model/modelSpec";
import { everyDocument, phaseOf, type DocumentId, type Settings } from "../../model/project";
import { holdsApproval } from "../../model/proposals";
import type { SessionParts } from "./slices";
import { proposalsIn } from "./slices/proposals";

/** What the Session's gate and selectors read: the PDF worker's status, the settings, the model's state and the open Session's state. */
export interface SessionView {
  readonly worker: EngineState["worker"];
  readonly settings: Settings;
  readonly model: EngineState["model"];
  readonly parts: SessionParts;
}

/**
 * The Session's commands, by what the gate asks of each. `add` is `marks.add`; `mark` is the other
 * mark commands and `labelling.link`; `history` is undo and redo, and `reviewHistory` the same while
 * a findings review is open on the document, when they act on its steps; `approve` is `approval.plan`, and
 * `confirm` its `confirm` and `cancel`; `addDocuments` is `documents.add`; `query` is the queries.
 * `run` and `stop` are `detection`'s; `findings` is `findings.setTicked`, `setAllTicked`,
 * `choose`, `setEdges` and `merge`, which act on one stage's review, and `confirmFindings`, `closeFindings`
 * and `dismissNotice` the other three: the first two act on every stage's review of a document.
 * `profile` is `profile.set` and `project.rename`, which change the project record alone.
 * `output.setMode` is a `query`: it changes no file and is taken at any time. `restore` is
 * `restore.text` and `restore.pdf`, which read the table only; `restore.page` is a query.
 * `standIns` is `standIns.link` and `standIns.split`, which change the table alone and are taken
 * at any time, a file being made included: it gives stand-ins from the table as it is then.
 * `remove` is `documents.remove`, which has rules of its own (`removing`). `answer` is
 * `proposals.answer`, which an approved document takes too; `search` is `proposals.search`, which
 * reads the documents' stored text. `version` is `versions.start`, `discard` `versions.discard`,
 * `versionMade` `versions.file` for a file made now, and `versionShow` `versions.show`.
 */
type SessionCommand =
  | "add"
  | "mark"
  | "history"
  | "reviewHistory"
  | "open"
  | "apply"
  | "approve"
  | "confirm"
  | "addDocuments"
  | "query"
  | "close"
  | "run"
  | "stop"
  | "findings"
  | "confirmFindings"
  | "closeFindings"
  | "dismissNotice"
  | "profile"
  | "restore"
  | "standIns"
  | "search"
  | "remove"
  | "answer"
  | "version"
  | "discard"
  | "versionMade"
  | "versionShow";

/** The commands for version files, which the PDF worker writes or opens. */
const versionFiles = ["versionMade", "versionShow"] as const;

/** Refused while documents are prepared again for this build: each would act on marks, working copies or page texts about to change. */
const waitsForUpdate = new Set<SessionCommand>([
  "add",
  "mark",
  "history",
  "open",
  "apply",
  "approve",
  "confirm",
  "addDocuments",
  "run",
  "findings",
  "reviewHistory",
  "confirmFindings",
  "closeFindings",
  "dismissNotice",
  "profile",
  "search",
  "answer",
  "version",
  "discard",
  ...versionFiles,
]);
/** Refused until the document's prepared files are read: approving lists what preparing it removed, and Auto mode reads its page texts. */
const waitsForPrepared = new Set<SessionCommand>(["approve", "run", "findings", "reviewHistory", "confirmFindings", "closeFindings", "dismissNotice"]);

/**
 * Refused on a document still being read: it takes no part in the project's work until it joins
 * (docs/designs/ocr-and-images.md, T3 and T4).
 */
const needsJoined = new Set<SessionCommand>([
  "add",
  "mark",
  "history",
  "open",
  "apply",
  "approve",
  "run",
  "findings",
  "reviewHistory",
  "confirmFindings",
  "closeFindings",
  "dismissNotice",
  "search",
  "answer",
  "version",
  "discard",
  ...versionFiles,
]);

/** Refused while the PDF worker is starting or stopped. */
const needsWorker = new Set<SessionCommand>(["history", "apply", "approve", ...versionFiles]);
/** Refused while another operation runs, with the code each gives; `documents.add` has its own codes. */
const oneOperation = new Set<SessionCommand>(["history", "open", "apply", "approve", "confirmFindings", "profile", "version", "discard", ...versionFiles]);
const busy: Partial<Record<SessionState["operation"], ErrorCode>> = { applying: "busy-applying", adding: "busy-adding", marking: "busy-marking", joining: "busy-joining" };
/** Why `documents.add` is refused while another operation runs; the app tells the user each of them. */
const addRefused: Partial<Record<SessionState["operation"], ErrorCode>> = {
  planning: "add-while-approving",
  confirming: "add-while-approving",
  applying: "add-while-applying",
  adding: "busy-adding",
  marking: "busy-marking",
  joining: "busy-joining",
};
/**
 * Refused during an approval's hold (docs/designs/phased-workbench.md, section 7, step 1): every
 * command that changes the project or its findings, every other operation (`documents.add` with its
 * own code), and every write or showing of a file in the PDF worker, which writes the approval's.
 */
const waitsForApproval = new Set<SessionCommand>(["add", "mark", "history", "apply", "approve", "run", "confirmFindings", "closeFindings", "profile", "answer", "version", "discard", "findings", "reviewHistory", "dismissNotice", ...versionFiles]);
/** Refused on a document that has a version and no draft: its marks, ticks and runs wait for New version. */
const waitsForDraft = new Set<SessionCommand>(["add", "mark", "history", "approve", "run", "findings", "reviewHistory", "confirmFindings", "closeFindings"]);
/**
 * Refused on a document while a run is going on it, or while any stage's findings review is open
 * on it: a new run, and approval (docs/designs/mark-during-review.md, section 1). Undo and redo
 * stop at the start of the run instead (`selectors.ts:nextStep`).
 */
const lockedByRun = new Set<SessionCommand>(["run", "approve"]);
/** Refused on a document while a run is going on it: Accept and Close wait for the end of the run (docs/designs/model-stage.md, appendix C, C-2 and C-3). */
const waitsForRun = new Set<SessionCommand>(["confirmFindings", "closeFindings"]);

/** Why `command` is refused during an approval's hold. */
function approving({ operation: { operation }, approval }: SessionView["parts"], command: SessionCommand): ErrorCode | undefined {
  if (command === "confirm") return operation === "confirming" ? undefined : "no-plan";
  if (operation !== "planning" && operation !== "confirming") return undefined;
  // No other document opens until the file is written: the PDF worker writes the one it has open.
  const writing = operation === "planning" || approval?.plan.file.state === "writing";
  return waitsForApproval.has(command) || (command === "open" && writing) ? "busy-approving" : undefined;
}

/**
 * Why `command` on `document` is refused by its phase (docs/designs/phased-workbench.md, section 2):
 * an approved document takes no marks, ticks, runs or approval until New version.
 */
function approvedAlready({ record }: SessionView["parts"], command: SessionCommand, document: DocumentId | undefined): ErrorCode | undefined {
  const found = waitsForDraft.has(command) ? everyDocument(record.present.project).find(({ id }) => id === document) : undefined;
  return found !== undefined && phaseOf(found) === "approved" ? "approved" : undefined;
}

/** Why approving needs more, or Discard waits: the document open, since the PDF worker writes its file, and no lost mark; Discard waits for a run on it. */
function versioning({ documents, viewer, detection, record }: SessionView["parts"], command: SessionCommand, document: DocumentId | undefined): ErrorCode | undefined {
  if (document === undefined) return undefined;
  if (command === "discard") return detection.get(document)?.run.state === "running" ? "busy-detecting" : undefined;
  if (command !== "approve") return undefined;
  // A lost mark holds approving only while the document still has it: marked again, it is gone.
  const marks = everyDocument(record.present.project).find(({ id }) => id === document)?.marks ?? [];
  if (documents.get(document)?.lost.some((lost) => marks.some(({ id }) => id === lost))) return "mark-lost";
  return viewer.handle?.document === document ? undefined : "stale-handle";
}

/**
 * Why `command` on `document` is refused by a run of Auto mode or by its findings reviews, open or
 * not: `findings` needs the review of `stage`; `reviewHistory`, Accept and Close need any stage's,
 * and only Accept and Close wait for the end of a run.
 */
function detecting(
  { detection, findings }: SessionView["parts"],
  command: SessionCommand,
  document: DocumentId | undefined,
  stage: Stage | undefined,
): ErrorCode | undefined {
  const isRunning = (id: DocumentId) => detection.get(id)?.run.state === "running";
  if (command === "run" && [...detection.keys()].some(isRunning)) return "busy-detecting";
  if (document === undefined) return undefined;
  const reviews = findings.present.get(document);
  if ((lockedByRun.has(command) || waitsForRun.has(command)) && isRunning(document)) return "busy-detecting";
  if (lockedByRun.has(command) && reviews !== undefined) return "findings-open";
  if (command === "findings") return stage !== undefined && reviews?.[stage] !== undefined ? undefined : "no-findings";
  return (command === "reviewHistory" || waitsForRun.has(command)) && reviews === undefined ? "no-findings" : undefined;
}

/** Why a run is refused for the model's state, when the settings ask for the model with at least one kind on (docs/designs/model-stage.md, Technical Plan, section 13). */
const modelRefusals: Readonly<Record<Exclude<EngineState["model"]["is"], "ready">, ErrorCode>> = {
  checking: "model-checking",
  absent: "model-absent",
  downloading: "model-downloading",
  failed: "model-failed",
};

function needsModel({ settings, model }: SessionView, command: SessionCommand, stage: Stage | undefined): ErrorCode | undefined {
  // A run of the pattern stage alone does not use the model.
  return command === "run" && stage !== "patterns" && modelKinds(modelSpec, settings) !== undefined && model.is !== "ready" ? modelRefusals[model.is] : undefined;
}

/** Why `command` on `document` is refused before its prepared files are read, or because preparing it failed. */
function preparing({ documents }: SessionView["parts"], command: SessionCommand, document: DocumentId | undefined): ErrorCode | undefined {
  if (document === undefined) return undefined;
  const status = documents.get(document);
  if (status === undefined) return waitsForPrepared.has(command) ? "busy-updating" : undefined;
  // A run reads the page texts that preparing the document made.
  return command === "run" ? status.failed : undefined;
}

/** Why `command` is refused while another operation runs. */
function running(command: SessionCommand, operation: SessionState["operation"]): ErrorCode | undefined {
  if (command === "addDocuments") return addRefused[operation];
  // Closing a findings review is no operation, but it would end the one being confirmed, and an
  // undo or redo in it would change what is being marked.
  if (command === "closeFindings" || command === "reviewHistory") return operation === "marking" ? "busy-marking" : undefined;
  return oneOperation.has(command) ? busy[operation] : undefined;
}

/** Whether `command` waits for the PDF worker, as it is now. */
function waitsForWorker({ status }: SessionView["worker"], command: SessionCommand): boolean {
  if (needsWorker.has(command)) return status === "unstarted" || status === "starting" || status === "stopped";
  // A document is read as it is added, once the worker answers. A mark needs only the page text the
  // Session holds: it is taken during an apply, whose output it leaves out of date, and once the
  // worker has stopped, so a mark being typed is kept.
  if (command === "addDocuments") return status === "stopped";
  return command === "add" && (status === "unstarted" || status === "starting");
}

/**
 * Why `command` is refused for want of the table of stand-ins: no stand-in is given, linked or
 * restored from a table that could not be read, which would give old stand-ins to new values.
 * Restore and linking need the table in both modes.
 */
function needsTable({ mode, standIns }: SessionView["parts"], command: SessionCommand): ErrorCode | undefined {
  const needs = command === "restore" || command === "standIns" || command === "versionMade" || (command === "apply" && mode === "pseudonymise");
  return needs && standIns.table === "unreadable" ? "stand-ins-unreadable" : undefined;
}

/**
 * Why `document` is not removed now: an operation runs, its prepared files are not read yet, or a
 * run of Auto or a findings review is on it (docs/designs/ocr-and-images.md, T40). A reading is not
 * an operation: a document being read is taken out of the queue.
 */
function removing({ operation, documents, detection, findings }: SessionView["parts"], document: DocumentId | undefined): ErrorCode | undefined {
  if (document === undefined) return undefined;
  const busy = operation.operation !== "idle" || !documents.has(document) || detection.get(document)?.run.state === "running" || findings.present.has(document);
  return busy ? "remove-while-busy" : undefined;
}

/**
 * Why approving `document` is refused for its proposals: it is still being checked for the
 * project's hidden values, or one waits for an answer (docs/designs/phased-workbench.md, section 2).
 */
function answering({ record, proposals }: SessionView["parts"], command: SessionCommand, document: DocumentId | undefined): ErrorCode | undefined {
  if (command !== "approve" || document === undefined) return undefined;
  const { project } = record.present;
  const found = everyDocument(project).find(({ id }) => id === document);
  const checked = found && proposalsIn(project, found, proposals);
  if (checked?.search === "searching") return "search-running";
  return checked !== undefined && holdsApproval(checked.values) ? "proposals-open" : undefined;
}

/** Why `command` on `document` is refused for the document itself: it is not in the project, or is still being read. */
function documentRefusal(parts: SessionView["parts"], command: SessionCommand, document: DocumentId | undefined): ErrorCode | undefined {
  if (document === undefined) return undefined;
  const found = everyDocument(parts.record.present.project).find(({ id }) => id === document);
  if (found === undefined) return "unknown-document";
  return found.ocr === "pending" && needsJoined.has(command) ? "still-reading" : undefined;
}

/**
 * Why `command` is refused now, or undefined when it may run. `document`: the document it acts on;
 * `stage`: the findings review a `findings` command acts on, or for `run` "patterns", a run of the
 * pattern stage alone.
 */
export function gate(view: SessionView, command: SessionCommand, document?: DocumentId, stage?: Stage): ErrorCode | undefined {
  const { worker, parts } = view;
  if (parts.operation.closing) return "session-closed";
  const missing = documentRefusal(parts, command, document);
  if (missing !== undefined) return missing;
  if (command === "remove") return removing(parts, document);
  if (parts.operation.operation === "updating" && waitsForUpdate.has(command)) return "busy-updating";
  return (
    preparing(parts, command, document) ??
    approving(parts, command) ??
    running(command, parts.operation.operation) ??
    approvedAlready(parts, command, document) ??
    detecting(parts, command, document, stage) ??
    answering(parts, command, document) ??
    versioning(parts, command, document) ??
    needsTable(parts, command) ??
    needsModel(view, command, stage) ??
    (waitsForWorker(worker, command) ? "worker-not-ready" : undefined) ??
    (command === "apply" && parts.viewer.handle === undefined ? "stale-handle" : undefined)
  );
}
