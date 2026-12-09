import type { EngineError } from "../engine/api/errors";
import type { DocumentHandle } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { errorText, lockLine } from "./errors";
import { newMarksText } from "./NewMarks";
import { occurrenceOf, useOccurrence, type Message } from "./Notifications";
import { runLine } from "./RunNotices";
import type { Mode } from "../engine/model/document";
import { checkedText, makingText, type Checked, type SaveProblem } from "./useCleanedView";
import type { DroppedNotice, Findings } from "./useFindings";
import { notSavedLine, type RestoredNotice } from "./useRestore";

const droppedSentences: Readonly<Record<DroppedNotice["reason"], string>> = {
  "reader-changed":
    "The findings of this document were dropped, because an update changed how the app reads PDFs. Your unticks and edits were not kept. Run Auto mode to find them again.",
  "text-changed": "The findings of this document were dropped, because its text changed. Run Auto mode to find them again.",
};

/** What a restore's notification says: how many stand-ins it replaced, and that its result is not saved. */
function restoredText(count: number): string {
  if (count === 0) return `No stand-ins of this project were found. ${notSavedLine}`;
  return `Restored ${count === 1 ? "1 stand-in" : `${count} stand-ins`}. ${notSavedLine}`;
}

/** The last restore's count, and why the last save of a restore result saved nothing. */
function restoreMessages({ notice, saveProblem }: Sources["restore"]): (Message | undefined)[] {
  return [
    notice && { id: occurrenceOf(notice), tone: notice.count === 0 ? "info" : "success", text: restoredText(notice.count), ofDocument: false },
    saveProblem && { id: occurrenceOf(saveProblem), ...saveProblem, ofDocument: false },
  ];
}

/** What the workbench has to say, each from where it is kept. */
interface Sources {
  readonly document: DocumentId | undefined;
  readonly findings: Findings;
  /** The PDF worker's error while a document's pages show, such as a refused cleaned file; dismissing it puts away the refusal's highlight too. */
  readonly error: { readonly error: EngineError; readonly onDismiss: () => void } | undefined;
  /** Whether the open document's cleaned file is being made and checked. */
  readonly making: boolean;
  /** The mode the file is made in, which the progress line names. */
  readonly mode: Mode;
  /** The open document's checked cleaned file, while it still matches the marks, the appearance and the mode, and what it was written from. */
  readonly checked: { readonly output: DocumentHandle; readonly from: Checked; readonly approved: boolean } | undefined;
  /** Why the last download saved nothing. */
  readonly saveProblem: SaveProblem | undefined;
  readonly saveFailed: boolean;
  /** Why something outside the project failed, such as saving the settings. */
  readonly problem: string | undefined;
  /** Counts the refusals the problem explains, each of which shows it again. */
  readonly problemAgain: number;
  /** Why the last rename from the top bar was refused; a new object for each refusal. */
  readonly renameRefusal: { readonly text: string } | undefined;
  /** The open document's new marks, and the documents whose approval brought them. */
  readonly newMarks: { readonly document: DocumentId; readonly count: number; readonly from: readonly string[] } | undefined;
  /** The last restore's count, and why the last save of a restore result saved nothing. */
  readonly restore: { readonly notice: RestoredNotice | undefined; readonly saveProblem: SaveProblem | undefined };
}

/**
 * The run in progress, or the open document's last refusal of a run, confirm or close, or its line
 * about the last run. `run` counts the runs, so a dismissed progress line shows again with the next.
 */
function runMessage({ running, refusal, review, notice }: Findings, run: number): Message | undefined {
  if (running !== undefined) return { id: `running-${run}`, tone: "progress", text: `Searching page ${running.page} of ${running.pages}`, ofDocument: false };
  if (refusal !== undefined) return { id: occurrenceOf(refusal), tone: "failure", text: refusal.text, ofDocument: true };
  const line = runLine(review, notice);
  return line && notice && { id: occurrenceOf(notice), ...line, ofDocument: true };
}

/** The notice that the open document's findings were dropped, with Run, whose Dismiss removes the stored notice. */
function droppedMessage({ dropped, notice }: Findings): Message | undefined {
  if (dropped === undefined || notice === undefined) return undefined;
  return {
    id: occurrenceOf(notice),
    tone: "info",
    text: droppedSentences[dropped.reason],
    ofDocument: true,
    actions: [{ label: "Run", disabled: !dropped.canRun, onClick: dropped.onRun }],
    onDismiss: dropped.onDismiss,
  };
}

function errorMessage(error: Sources["error"]): Message | undefined {
  const text = errorText(error?.error);
  return error && text !== undefined ? { id: occurrenceOf(error.error), tone: "failure", text, ofDocument: false, onDismiss: error.onDismiss } : undefined;
}

/** Why something outside the project failed; `again`, a new occurrence each time a refusal it explains shows it again, put away or not. */
function problemMessage(problem: string | undefined, occurrence: number, again: number): Message | undefined {
  if (problem === undefined || problem === "") return undefined;
  return { id: `problem-${occurrence}-${again}`, tone: "failure", text: problem, ofDocument: false };
}

/**
 * Why Auto mode's lock disables the open document's controls, as one line. A line put away shows
 * again with the next lock, and on another document.
 */
function useLockMessage(document: DocumentId | undefined, lock: Findings["lock"]): Message | undefined {
  const text = lockLine(lock);
  const occurrence = useOccurrence(`${document ?? ""} ${text ?? ""}`);
  return text === undefined ? undefined : { id: `lock-${occurrence}`, tone: "info", text, ofDocument: true };
}

/** The messages for the notification area, oldest source first. A new occurrence of one comes with a new id. */
export function useMessages({ document, findings, error, making, mode, checked, saveProblem, saveFailed, problem, problemAgain, renameRefusal, newMarks, restore }: Sources): Message[] {
  const runs = useOccurrence(findings.running === undefined);
  const lock = useLockMessage(document, findings.lock);
  const makings = useOccurrence(making);
  const saveFailures = useOccurrence(saveFailed);
  // The new marks' sentence shows each time their document is opened.
  const openings = useOccurrence(newMarks?.document);
  const problems = useOccurrence(problem);
  const saveText = errorText({ code: "save-failed" });
  const messages: (Message | undefined)[] = [
    runMessage(findings, runs),
    lock,
    droppedMessage(findings),
    errorMessage(error),
    making ? { id: `making-${makings}`, tone: "progress", text: makingText(mode), ofDocument: false } : undefined,
    // One notice for each file made: a kept file shown again is the same file, so it brings none.
    checked && { id: occurrenceOf(checked.output), tone: "success", text: checkedText(checked.from, checked.approved), ofDocument: false },
    saveProblem && { id: occurrenceOf(saveProblem), ...saveProblem, ofDocument: false },
    saveFailed && saveText !== undefined ? { id: `save-failed-${saveFailures}`, tone: "failure", text: saveText, ofDocument: false } : undefined,
    problemMessage(problem, problems, problemAgain),
    renameRefusal && { id: occurrenceOf(renameRefusal), tone: "failure", text: renameRefusal.text, ofDocument: false },
    newMarks && { id: `new-marks-${openings}`, tone: "info", text: newMarksText(newMarks.count, newMarks.from), ofDocument: true },
    ...restoreMessages(restore),
  ];
  return messages.filter((message) => message !== undefined);
}
