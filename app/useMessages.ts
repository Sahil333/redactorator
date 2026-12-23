import type { EngineError } from "../engine/api/errors";
import type { DocumentHandle, SessionState } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { downloadProgress, errorText, stoppedText, unreadText } from "./errors";
import { plural } from "./marks";
import { newMarksText } from "./NewMarks";
import { occurrenceOf, useOccurrence, type Message } from "./Notifications";
import { droppedSentences } from "./RunNotices";
import type { Mode } from "../engine/model/document";
import { checkedText, makingText, type Checked, type SaveProblem } from "./useCleanedView";
import type { useEngineError } from "./useEngineError";
import type { Findings } from "./useFindings";
import { notSavedLine, type RestoredNotice } from "./useRestore";

/** What a restore's notification says: how many stand-ins it replaced, and that its result is not saved. */
function restoredText(count: number): string {
  if (count === 0) return `No stand-ins of this project were found. ${notSavedLine}`;
  return `Restored ${count === 1 ? "1 stand-in" : `${count} stand-ins`}. ${notSavedLine}`;
}

/** The last restore's count, and why the last save or copy of a restore result did nothing. */
function restoreMessages({ notice, problem }: Sources["restore"]): (Message | undefined)[] {
  return [
    notice && { id: occurrenceOf(notice), tone: notice.count === 0 ? "info" : "success", text: restoredText(notice.count), staysOnOpening: false },
    problem && { id: occurrenceOf(problem), ...problem, staysOnOpening: false },
  ];
}

/** What the workbench has to say, each from where it is kept. */
interface Sources {
  readonly findings: Findings;
  /** The warnings of the check on the open document's last file, oldest first (`useWarnings`). */
  readonly warnings: readonly Message[];
  /** The PDF worker's error, such as a refused cleaned file, or the engine stopping; dismissing it puts away the refusal's highlight too. */
  readonly error: { readonly error: EngineError; readonly onDismiss: () => void } | undefined;
  /** Whether the open document's cleaned file is being made and checked. */
  readonly making: boolean;
  /** The mode the file is made in, which the progress line names. */
  readonly mode: Mode;
  /** The open document's checked cleaned file, while it still matches the marks, the appearance and the mode, and what it was written from; none while the check found anything in it. */
  readonly checked: { readonly output: DocumentHandle; readonly from: Checked; readonly approved: boolean } | undefined;
  /** What the line about findings not accepted goes by (`useNotAccepted`). */
  readonly notAccepted: {
    /** The rows of the open document's findings review, ticked or not. */
    readonly count: number;
    /** The open document's cleaned file, while it still matches what it was made from. */
    readonly output: DocumentHandle | undefined;
    /** Whether its pages are in front. */
    readonly shown: boolean;
    /** Whether a Download runs. */
    readonly saving: boolean;
  };
  /** Why the document in front can't be shown: its original is missing. */
  readonly missing: string | undefined;
  /** Why the last download saved nothing. */
  readonly saveProblem: SaveProblem | undefined;
  readonly saveFailed: boolean;
  /** Why something outside the project failed, such as saving the settings. */
  readonly problem: string | undefined;
  /** Counts the refusals the problem explains, each of which shows it again. */
  readonly problemAgain: number;
  /** Why the last rename from the top bar, or the last removal of a document, was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** The open document's new marks, and the documents whose approval brought them. */
  readonly newMarks: { readonly document: DocumentId; readonly count: number; readonly from: readonly string[] } | undefined;
  /** The last restore's count, and why the last save or copy of a restore result did nothing. */
  readonly restore: { readonly notice: RestoredNotice | undefined; readonly problem: SaveProblem | undefined };
  /** A new object each time the model's download ends with the model stored. */
  readonly modelReady: object | undefined;
  /** Documents with pages not read, and the reading queue, with each document's file and the queue's "Try again". */
  readonly reading: {
    readonly unread: SessionState["unread"];
    readonly ocr: SessionState["ocr"];
    readonly files: ReadonlyMap<DocumentId, string>;
    readonly onRetry: () => void;
  };
}

/**
 * The reading's messages (docs/designs/ocr-and-images.md, section 16): each joined document's
 * pages not read, as it joined and again as each run of Auto on it ends, so Auto's result is never
 * shown bare for it; and why the queue stopped, with "Try again". `stops` counts the stops, so each
 * shows again.
 */
function readingMessages({ unread, ocr, files, onRetry }: Sources["reading"], stops: number): Message[] {
  const pagesNotRead = unread.map(
    (entry): Message => ({ id: occurrenceOf(entry), tone: entry.all ? "failure" : "info", text: unreadText(files.get(entry.document) ?? "", entry.pages, entry.all), staysOnOpening: true }),
  );
  if (ocr.stopped === undefined) return pagesNotRead;
  const at = ocr.interrupted && { file: files.get(ocr.interrupted.document) ?? "", page: ocr.interrupted.page };
  const stopped: Message = {
    id: `reading-stopped-${stops}`,
    tone: "failure",
    text: stoppedText(ocr.stopped, at),
    staysOnOpening: true,
    actions: [{ label: "Try again", disabled: false, onClick: onRetry }],
  };
  return [...pagesNotRead, stopped];
}

/**
 * The open document's last refusal of a run, confirm or close, or its lines about each stage's
 * last run that its findings panel does not hold. A run's progress is not here: the Auto button
 * and the findings panel's section headers show it (owner, 11 December 2026).
 */
function runMessages({ refusal, lines }: Findings): Message[] {
  if (refusal !== undefined) return [{ id: occurrenceOf(refusal), tone: "failure", text: refusal.text, staysOnOpening: true }];
  return lines.map(({ notice, text, tone }) => ({ id: occurrenceOf(notice), text, tone, staysOnOpening: true }));
}

/**
 * The notices that the open document's findings were dropped, one for each sentence, with Run
 * but for a model stage cut off before any page; Dismiss removes the stored notice of every stage
 * it says.
 */
function droppedMessages({ dropped, here }: Findings): Message[] {
  return [...Map.groupBy(dropped, ({ reason }) => droppedSentences[reason])].flatMap(([text, notices]) => {
    const [first] = notices;
    const notice = first && here?.notices[first.stage];
    if (first === undefined || notice === undefined) return [];
    return [
      {
        id: occurrenceOf(notice),
        tone: "info",
        text,
        staysOnOpening: true,
        // A model stage cut off before any page may mean too little memory: no Run beside it invites the same crash (owner, 10 Dec).
        ...(first.reason !== "interrupted" && { actions: [{ label: "Run", disabled: !first.canRun, onClick: first.onRun }] }),
        onDismiss: () => {
          for (const each of notices) each.onDismiss();
        },
      },
    ];
  });
}

function errorMessage(error: Sources["error"]): Message | undefined {
  const text = errorText(error?.error);
  return error && text !== undefined ? { id: occurrenceOf(error.error), tone: "failure", text, staysOnOpening: false, onDismiss: error.onDismiss } : undefined;
}

/**
 * The projects page's failures: the PDF worker's error, and the problem outside a project, named
 * by `occurrence` so each time it is raised shows again.
 */
export function pageFailures(failure: Pick<ReturnType<typeof useEngineError>, "error" | "clear">, problem: string | undefined, occurrence: string): Message[] {
  const failures: (Message | undefined)[] = [
    errorMessage(failure.error && { error: failure.error, onDismiss: failure.clear }),
    problemMessage(problem, occurrence),
  ];
  return failures.filter((message) => message !== undefined);
}

/** Why something outside the project failed, named by `occurrence`: a new one each time it is to show again, put away or not. */
function problemMessage(problem: string | undefined, occurrence: string): Message | undefined {
  if (problem === undefined || problem === "") return undefined;
  return { id: `problem-${occurrence}`, tone: "failure", text: problem, staysOnOpening: false };
}

/** Counts the times `value`, false at first, has turned true. */
const useTurnedOn = (value: boolean): number => Math.ceil(useOccurrence(value) / 2);

/**
 * How many findings are not accepted yet: a new message for each cleaned file made, each time its
 * pages come to the front and each Download, also of a file already made
 * (docs/designs/mark-during-review.md, section 5).
 */
function useNotAccepted({ count, output, shown, saving }: Sources["notAccepted"]): Message | undefined {
  const showings = useTurnedOn(shown);
  const downloads = useTurnedOn(saving);
  if (output === undefined || count === 0) return undefined;
  const text = `${plural(count, "finding")} ${count === 1 ? "is" : "are"} not accepted yet.`;
  return { id: `not-accepted-${occurrenceOf(output)}-${showings}-${downloads}`, tone: "info", text, staysOnOpening: false };
}

/** The messages for the notification area, oldest source first. A new occurrence of one comes with a new id. */
export function useMessages({ findings, warnings, error, making, mode, checked, notAccepted, missing, saveProblem, saveFailed, problem, problemAgain, refusal, newMarks, restore, modelReady, reading }: Sources): Message[] {
  const notAcceptedLine = useNotAccepted(notAccepted);
  const stops = useOccurrence(reading.ocr.stopped);
  const makings = useOccurrence(making);
  const missings = useOccurrence(missing);
  const saveFailures = useOccurrence(saveFailed);
  // The new marks' sentence shows each time their document is opened.
  const openings = useOccurrence(newMarks?.document);
  const problems = useOccurrence(problem);
  const saveText = errorText({ code: "save-failed" });
  const messages: (Message | undefined)[] = [
    ...runMessages(findings),
    ...droppedMessages(findings),
    ...warnings,
    errorMessage(error),
    missing === undefined ? undefined : { id: `missing-${missings}`, tone: "failure", text: missing, staysOnOpening: true },
    making ? { id: `making-${makings}`, tone: "progress", text: makingText(mode), staysOnOpening: false } : undefined,
    // One notice for each file made: a kept file shown again is the same file, so it brings none.
    checked && { id: occurrenceOf(checked.output), tone: "success", text: checkedText(checked.from, checked.approved), staysOnOpening: false },
    notAcceptedLine,
    saveProblem && { id: occurrenceOf(saveProblem), ...saveProblem, staysOnOpening: false },
    saveFailed && saveText !== undefined ? { id: `save-failed-${saveFailures}`, tone: "failure", text: saveText, staysOnOpening: false } : undefined,
    // Each refusal the problem explains shows it again.
    problemMessage(problem, `${problems}-${problemAgain}`),
    refusal && { id: occurrenceOf(refusal), tone: "failure", text: refusal.text, staysOnOpening: false },
    newMarks && { id: `new-marks-${openings}`, tone: "info", text: newMarksText(newMarks.count, newMarks.from), staysOnOpening: true },
    ...restoreMessages(restore),
    modelReady && { id: occurrenceOf(modelReady), tone: "success", text: downloadProgress.ready, staysOnOpening: false },
    ...readingMessages(reading, stops),
  ];
  return messages.filter((message) => message !== undefined);
}
