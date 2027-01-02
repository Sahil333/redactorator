import { useState } from "react";
import type { EngineError } from "../engine/api/errors";
import type { DocumentHandle, EditStep, SessionState, WaitingFile } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { downloadProgress, errorText, needPasswordText, nothingNewText, notRunText, stoppedText, unreadText } from "./errors";
import { occurrenceOf, useOccurrence, type Message } from "./Notifications";
import { plural } from "./marks";
import type { StandIn } from "../engine/model/standIns";
import type { LeftApart } from "./useMerging";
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

/** "3 new marks. Check each one, then approve this document.": marks an earlier build's approval of another document brought, still flagged new. */
const newMarksText = (count: number) => `${count === 1 ? "1 new mark" : `${count} new marks`}. Check each one, then approve this document.`;

/** The last step on the open document, when it removed a value, and what takes it back, or takes that one place instead. */
export interface RemovalNotice {
  readonly step: Extract<EditStep, { readonly change: "removed" }>;
  readonly canUndo: boolean;
  readonly onUndo: () => void;
  readonly onOnlyHere: () => void;
}

const REMOVAL_SHOWS_FOR = 9000;
/** A removal older than this is not said again once Undo makes it the last step. */
const REMOVAL_IS_NEWS_FOR = 60_000;
const MOST_NAMED = 40;

const removedAt = new WeakMap<object, number>();

/** Whether the removal `step` was made a short while ago, counted from when it was first the last step. */
function isNews(step: object): boolean {
  const now = performance.now();
  const first = removedAt.get(step) ?? now;
  removedAt.set(step, first);
  return now - first < REMOVAL_IS_NEWS_FOR;
}

/** "Removed “Grace”, 4 places", with Undo, and Only here where its cross was pressed at one of several places. Undo takes back this removal, since it is the last step: the message goes with the next one. */
function removalMessage({ step, canUndo, onUndo, onOnlyHere }: RemovalNotice): Message | undefined {
  if (!isNews(step)) return undefined;
  const { text, places, isAlone } = step;
  const name = text === undefined ? "a box" : `“${text.length > MOST_NAMED ? `${text.slice(0, MOST_NAMED)}…` : text}”`;
  return {
    id: occurrenceOf(step),
    tone: "info",
    text: `Removed ${name}${places > 1 || isAlone === true ? `, ${plural(places, "place")}` : ""}`,
    staysOnOpening: false,
    showsFor: REMOVAL_SHOWS_FOR,
    actions: [...(step.at === undefined ? [] : [{ label: "Only here", disabled: !canUndo, onClick: onOnlyHere }]), { label: "Undo", disabled: !canUndo, onClick: onUndo }],
  };
}

/** Files that went out with a stand-in a merge did not take, each approved still, and what starts a new version of one. */
interface KeptNotice {
  readonly of: LeftApart;
  readonly files: readonly { readonly document: DocumentId; readonly file: string; readonly standIn: StandIn }[];
  readonly onNewVersion: (document: DocumentId) => void;
}

/** "Bank statement.pdf still says COMPANY_2.", with New version (docs/designs/merge-across-files.md, section 2). */
const keptMessages = (kept: KeptNotice | undefined): readonly Message[] =>
  kept === undefined
    ? []
    : kept.files.map(({ document, file, standIn }) => ({
        id: `${occurrenceOf(kept.of)}-${document}-${standIn}`,
        tone: "info",
        text: `${file} still says ${standIn}.`,
        staysOnOpening: false,
        actions: [{ label: "New version", disabled: false, onClick: () => kept.onNewVersion(document) }],
      }));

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
  readonly checked: { readonly output: DocumentHandle; readonly from: Checked } | undefined;
  /** Why the document in front can't be shown: its original is missing. */
  readonly missing: string | undefined;
  /** Why the last download saved nothing. */
  readonly saveProblem: SaveProblem | undefined;
  /** Why the last copy of an approved text was not made; until one is, the clipboard may hold the original text. */
  readonly copyProblem: SaveProblem | undefined;
  readonly saveFailed: boolean;
  /** Why something outside the project failed, such as saving the settings. */
  readonly problem: string | undefined;
  /** Counts the refusals the problem explains, each of which shows it again. */
  readonly problemAgain: number;
  /** Why the last rename from the top bar, or the last removal of a document, was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** The open document's marks still flagged new, which an earlier build's approval of another document brought. */
  readonly newMarks: { readonly document: DocumentId; readonly count: number } | undefined;
  readonly removal: RemovalNotice | undefined;
  readonly kept: KeptNotice | undefined;
  /** After an approval, that it landed; a new object for each approval. */
  readonly approved: { readonly text: string } | undefined;
  /** The last restore's count, and why the last save or copy of a restore result did nothing. */
  readonly restore: { readonly notice: RestoredNotice | undefined; readonly problem: SaveProblem | undefined };
  /** A new object each time the model's download ends with the model stored. */
  readonly modelReady: object | undefined;
  /** The project's files that are not documents. */
  readonly waiting: SessionState["waiting"];
  /** The documents whose turn in the Auto queue came and whose run could not start. */
  readonly notRun: SessionState["notRun"];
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
 * shown bare for it; and why the queue stopped, with "Try again", at each stop.
 */
function useReadingMessages({ unread, ocr, files, onRetry }: Sources["reading"]): readonly Message[] {
  const stops = useOccurrence(ocr.stopped);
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
 * The open document's last refusal of a run or a merge, or its lines about each stage's last run
 * that the list's sections do not say, or that it found nothing new. A run's progress is not here: Stop
 * and the sections' headings show it (owner, 11 December 2026).
 */
function runMessages({ refusal, lines, nothingNew }: Findings): Message[] {
  if (refusal !== undefined) return [{ id: occurrenceOf(refusal), tone: "failure", text: refusal.text, staysOnOpening: true }];
  if (nothingNew !== undefined) return [{ id: occurrenceOf(nothingNew), tone: "success", text: nothingNewText, staysOnOpening: false }];
  return lines.map(({ notice, text, tone }) => ({ id: occurrenceOf(notice), text, tone, staysOnOpening: true }));
}

/**
 * The notices that the open document's findings were dropped, one for each sentence, with Run
 * but for a model stage cut off before any page; Dismiss removes the stored notice of every stage
 * it says.
 */
function droppedMessages({ dropped, here }: Findings): Message[] {
  return [...Map.groupBy(dropped, ({ text }) => text)].flatMap(([text, notices]) => {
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

/** The waiting runs that could not start, one message for each reason; a new one as another document joins it (docs/designs/auto-queue.md). */
function notRunMessages(notRun: Sources["notRun"], files: Sources["reading"]["files"]): Message[] {
  return [...Map.groupBy(notRun, ({ code }) => code)].flatMap(([code, group]) => {
    const last = group.at(-1);
    return last === undefined ? [] : [{ id: occurrenceOf(last), tone: "failure", text: notRunText(group.map(({ document }) => files.get(document) ?? ""), code), staysOnOpening: true }];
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

/** The open document's marks still flagged new, its sentence shown again on each `openings`; and that an approval landed. */
function reviewMessages(newMarks: Sources["newMarks"], openings: number, approved: Sources["approved"]): (Message | undefined)[] {
  return [
    newMarks && { id: `new-marks-${openings}`, tone: "info", text: newMarksText(newMarks.count), staysOnOpening: true },
    approved && { id: occurrenceOf(approved), tone: "success", text: approved.text, staysOnOpening: false },
  ];
}

/** Why the last download saved nothing, and why the last copy of a text was not made, which stays whatever document is opened. */
function problemMessages(saveProblem: Sources["saveProblem"], copyProblem: Sources["copyProblem"]): (Message | undefined)[] {
  return [saveProblem && { id: occurrenceOf(saveProblem), ...saveProblem, staysOnOpening: false }, copyProblem && { id: occurrenceOf(copyProblem), ...copyProblem, staysOnOpening: true }];
}

/** That the last save failed, a new message for each `occurrence`. */
function saveFailedMessage(occurrence: number): Message | undefined {
  const text = errorText({ code: "save-failed" });
  return text === undefined ? undefined : { id: `save-failed-${occurrence}`, tone: "failure", text, staysOnOpening: false };
}

/** Counts the times files joined `waiting`: a file that leaves it is no news, so a notice put away stays away. */
function useJoined(waiting: readonly WaitingFile[]): number {
  const [seen, setSeen] = useState({ waiting, count: 0 });
  if (seen.waiting === waiting) return seen.count;
  const known = new Set(seen.waiting.map(({ id }) => id));
  const next = { waiting, count: seen.count + (waiting.some(({ id }) => !known.has(id)) ? 1 : 0) };
  setSeen(next);
  return next.count;
}

/** "12 files need a password.": as the project opens and again each time more are added, until dismissed. */
function useNeedPassword(waiting: readonly WaitingFile[]): readonly Message[] {
  const joined = useJoined(waiting);
  const count = waiting.filter(({ state }) => state === "needs-password").length;
  return count === 0 ? [] : [{ id: `need-password-${joined}`, tone: "info", text: `${needPasswordText(count)}.`, staysOnOpening: true }];
}

/** The messages for the notification area, oldest source first. A new occurrence of one comes with a new id. */
export function useMessages({ findings, warnings, error, making, mode, checked, missing, saveProblem, copyProblem, saveFailed, problem, problemAgain, refusal, newMarks, removal, kept, approved, restore, modelReady, waiting, notRun, reading }: Sources): Message[] {
  const makings = useOccurrence(making);
  const missings = useOccurrence(missing);
  const saveFailures = useOccurrence(saveFailed);
  // The new marks' sentence shows each time their document is opened.
  const openings = useOccurrence(newMarks?.document);
  const problems = useOccurrence(problem);
  const needPassword = useNeedPassword(waiting);
  const readingMessages = useReadingMessages(reading);
  const messages: (Message | undefined)[] = [
    ...runMessages(findings),
    ...droppedMessages(findings),
    ...warnings,
    errorMessage(error),
    missing === undefined ? undefined : { id: `missing-${missings}`, tone: "failure", text: missing, staysOnOpening: true },
    making ? { id: `making-${makings}`, tone: "progress", text: makingText(mode), staysOnOpening: false } : undefined,
    // One notice for each file made: a kept file shown again is the same file, so it brings none.
    checked && { id: occurrenceOf(checked.output), tone: "success", text: checkedText(checked.from), staysOnOpening: false },
    ...problemMessages(saveProblem, copyProblem),
    saveFailed ? saveFailedMessage(saveFailures) : undefined,
    // Each refusal the problem explains shows it again.
    problemMessage(problem, `${problems}-${problemAgain}`),
    refusal && { id: occurrenceOf(refusal), tone: "failure", text: refusal.text, staysOnOpening: false },
    ...reviewMessages(newMarks, openings, approved),
    removal && removalMessage(removal),
    ...keptMessages(kept),
    ...restoreMessages(restore),
    modelReady && { id: occurrenceOf(modelReady), tone: "success", text: downloadProgress.ready, staysOnOpening: false },
    ...needPassword,
    ...notRunMessages(notRun, reading.files),
    ...readingMessages,
  ];
  return messages.filter((message) => message !== undefined);
}
