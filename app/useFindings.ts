import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, RunNotice, SessionState } from "../engine/api/state";
import type { EngineError, ErrorCode } from "../engine/api/errors";
import { foundNothing, stages, type PartsRead, type Stage } from "../engine/model/detection";
import type { DroppedReason, Finding, FindingPlace } from "../engine/model/findings";
import type { AutoChoices, DocumentId, ProjectDocument } from "../engine/model/project";
import { numberedPlaces } from "./foundPlaces";
import { errorText, runAnnouncements, type Lock } from "./errors";
import { droppedText, readingText, reviewLine, runLine, type Line } from "./RunNotices";
import type { SelectedFinding, Selecting } from "./useSelected";

/**
 * The open document's findings review: the findings of every stage's open review, the pattern
 * stage's first (docs/designs/model-stage.md, appendix C), and what the list and the pages do with
 * them alone; what changes a whole row is `useReview.ts`'s. It is open until the next run or an
 * approval settles it.
 */
export interface OpenReview {
  readonly findings: readonly Finding[];
  /** The stage that found the finding `key`. */
  readonly stageOf: (key: string) => Stage | undefined;
  /** Ticks or unticks some of the finding's places, or its more places. */
  readonly setPlaces: (key: string, places: readonly FindingPlace[] | "more", ticked: boolean) => void;
  /** The finding whose edges the pages show handles for; undefined while none is selected. */
  readonly selected: Finding | undefined;
  /** Selects nothing: the finding's edge handles go. */
  readonly deselect: () => void;
  /** Which of the selected finding's places was gone to last, by its number (foundPlaces.ts). */
  readonly selectedPlace: number;
  /** Whether that place is the one gone to, not one that stands in for it since a mark or an edge took it off the finding. */
  readonly isAtPlace: boolean;
  /** Whether the selected finding's first handle is to take focus, until it has. */
  readonly takesFocus: boolean;
  /** The handle has taken focus. */
  readonly focused: () => void;
  /** Selects the finding and puts focus on its first handle, as its row's link does. */
  readonly select: (key: string) => void;
  /** Selects the finding at its place numbered `place` and leaves focus where it is: a click on the page, a step through its places, or its cross on the page taking focus. */
  readonly show: (key: string, place: number) => void;
}

/** Where a stage of Auto is on the open document, as its section of the list says it. */
export interface StageStatus {
  readonly stage: Stage;
  /** What it does in the run going, in the words of appendix C, C5: "reading page 12 of 30"; undefined once it has ended. */
  readonly going: string | undefined;
  /** The pages it did not reach, or, with no review, its line about its run. */
  readonly notice: Line | undefined;
}

/** The open document's notice that a stage's findings review was dropped, with Run and Dismiss. */
export interface DroppedNotice {
  readonly stage: Stage;
  readonly reason: DroppedReason | "unreadable";
  /** What it says. */
  readonly text: string;
  readonly canRun: boolean;
  readonly canDismiss: boolean;
  readonly onRun: () => void;
  readonly onDismiss: () => void;
}

/** A stage's line about its last run, shown in the message area, and the notice it says. */
export interface RunLine extends Line {
  readonly notice: RunNotice;
}

/** The run in progress in the project, on whichever document: the page its stage reads, 0 while the model starts. */
interface Running {
  readonly document: DocumentId;
  readonly page: number;
  readonly pages: number;
  /** Of a text: how much of its one page the model has read. */
  readonly parts?: PartsRead;
}

/** Auto mode as the app shows it: the open document's run and findings reviews, and the project's run in progress. */
export interface Findings {
  /** The open document's; undefined while none is open. */
  readonly here: DocumentDetection | undefined;
  readonly running: Running | undefined;
  /** The stages that ran on the open document, or run on it now. */
  readonly stages: readonly StageStatus[];
  /** The open document's findings review; undefined while none is open. */
  readonly review: OpenReview | undefined;
  /** What stands between the open document and a run of Auto; undefined while nothing does. */
  readonly lock: Lock | undefined;
  /** The open document's notices of dropped findings reviews. */
  readonly dropped: readonly DroppedNotice[];
  /** The open document's lines about each stage's last run that the message area shows. */
  readonly lines: readonly RunLine[];
  /** The open document's last run ended with nothing new to list; a new object for each. */
  readonly nothingNew: object | undefined;
  /** What a screen reader was last told of the project's runs. */
  readonly announcement: string;
  /** Why the open document's last Run, or merge, was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** Runs Auto mode on the open document, or queues it while another run goes; `once` replaces what it looks for in this run only. Gives why it was refused, when it was. */
  readonly run: (once?: AutoChoices) => Promise<ErrorCode | undefined>;
  /** Ends the open document's run, or takes it out of the queue. */
  readonly stop: () => void;
  /** Tells the user why a command on the open document was refused. */
  readonly refuse: (text: string) => void;
}

function runningIn(detection: SessionState["detection"]): Running | undefined {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, page: run.page, pages: run.pages, ...(run.parts && { parts: run.parts }) };
  return undefined;
}

/** What stands between the open document and a run: its own, going or waiting, a run on another document, or the model being looked for. */
function lockOf(here: DocumentDetection | undefined, running: Running | undefined, active: DocumentId | undefined, fileOf: (id: DocumentId) => string): Lock | undefined {
  if (running !== undefined && running.document === active) return { kind: "running" };
  if (here?.waiting !== undefined) return { kind: "waiting" };
  if (running !== undefined) return { kind: "elsewhere", name: fileOf(running.document) };
  return here?.can.run === "model-checking" ? { kind: "checking" } : undefined;
}

const hasReview = (here: DocumentDetection): boolean => Object.keys(here.reviews).length > 0;

/**
 * Whether the list's sections say how the stages went on a document: while a run that has a model
 * stage goes on it, and else while a findings review is open. If not, the message area does.
 */
const sectionsSay = (here: DocumentDetection): boolean => hasReview(here) || (here.run.state === "running" && here.run.stages.includes("model"));

/**
 * The lines about each stage's last run that a document shows in the message area: none while
 * the list's sections hold them. When neither stage found anything, one line says so: the pattern
 * stage's. This decides both what the message area shows and whether the end of a run is said
 * there, so a screen reader is not told it twice.
 */
function messageLines(here: DocumentDetection | undefined, isText: boolean): RunLine[] {
  if (here === undefined || sectionsSay(here)) return [];
  const both = foundNothing(here.notices.patterns) && foundNothing(here.notices.model);
  return stages.flatMap((stage) => {
    const notice = here.notices[stage];
    const line = runLine(stage, here.reviews[stage], notice, isText);
    return line === undefined || notice === undefined || (both && stage === "model") ? [] : [{ ...line, notice }];
  });
}

/**
 * The stages that ran on a document: while a run goes, the run's; after it, those with a review or
 * a notice, which a dropped review's notice is not: it has a message of its own.
 */
function stagesRun(here: DocumentDetection): Stage[] {
  const ran = here.run.state === "running" ? here.run.stages : [];
  return stages.filter((stage) => ran.includes(stage) || here.reviews[stage] !== undefined || (here.notices[stage] !== undefined && here.notices[stage].kind !== "dropped"));
}

/** What `stage` does in the run going on a document, a text when `isText`. */
function goingText(stage: Stage, { run }: DocumentDetection, isText: boolean): string | undefined {
  if (run.state !== "running") return undefined;
  if (run.stage === stage) {
    if (stage === "patterns") return isText ? "searching the text" : `searching page ${run.page} of ${run.pages}`;
    if (run.page === 0) return "starting";
    return isText ? readingText(run.parts) : `reading page ${run.page} of ${run.pages}`;
  }
  return stages.indexOf(stage) > stages.indexOf(run.stage) ? "waiting" : undefined;
}

/** A section's notice: the line of a stage with no review, but for one that read every page and found nothing, which its header says. */
function sectionNotice(stage: Stage, notice: RunNotice | undefined, isText: boolean): Line | undefined {
  if (notice === undefined || foundNothing(notice)) return undefined;
  return runLine(stage, undefined, notice, isText);
}

/** A stage's notice in the list, while its sections say them. */
function noticeOf(stage: Stage, here: DocumentDetection, isText: boolean): Line | undefined {
  if (!sectionsSay(here)) return undefined;
  const review = here.reviews[stage];
  return review === undefined ? sectionNotice(stage, here.notices[stage], isText) : reviewLine(stage, review, isText);
}

const findingsIn = (here: DocumentDetection): readonly Finding[] => stages.flatMap((stage) => here.reviews[stage]?.findings ?? []);

/** Whether a run that ended found nothing new to list. */
const foundNothingNew = (ended: DocumentDetection | undefined): boolean => ended !== undefined && hasReview(ended) && findingsIn(ended).length === 0;

/** What the screen reader is told as the run on `document` ends: how many values it found, and the list's lines about its stages, such as the pages not searched, which are not read out there; or nothing when the message area says how it ended. */
function finishedText(detection: SessionState["detection"], document: DocumentId, active: DocumentId | undefined, isText: boolean): string {
  const ended = detection.get(document);
  const count = ended === undefined ? 0 : findingsIn(ended).length;
  if (count > 0) return runAnnouncements.finished(count);
  const lines = ended === undefined ? [] : stagesRun(ended).flatMap((stage) => noticeOf(stage, ended, isText)?.text ?? []);
  if (lines.length > 0) return [runAnnouncements.finished(0), ...lines].join(" ");
  // An end with nothing to say clears the region, so it no longer says the run is going.
  return document === active && (messageLines(ended, isText).length > 0 || foundNothingNew(ended)) ? "" : runAnnouncements.finished(0);
}

/** What the announcements say of the project's documents: each one's file, and whether it is a text. */
interface About {
  readonly fileOf: (id: DocumentId) => string;
  readonly isText: (id: DocumentId | undefined) => boolean;
}

/** Where the project's runs are, as the announcements follow them: the document one goes on, the first in the queue, and whether the open document waits. */
interface RunsAt {
  readonly running: DocumentId | undefined;
  readonly next: DocumentId | undefined;
  readonly active: DocumentId | undefined;
  readonly isWaiting: boolean;
}

/** What a screen reader was last told of the runs, and the document named in it as the queue's next. */
interface Told {
  readonly said: string;
  readonly next: DocumentId | undefined;
  readonly nothingNew: { readonly document: DocumentId } | undefined;
}

const firstTold: Told = { said: "", next: undefined, nothingNew: undefined };

/** What is told as the run on `ended` ends: how it went, and which waiting document is next. */
function toldEnd(ended: DocumentId, now: RunsAt, detection: SessionState["detection"], { fileOf, isText }: About): Told {
  const going = now.running ?? now.next;
  const parts = [finishedText(detection, ended, now.active, isText(ended)), going === undefined ? "" : runAnnouncements.next(fileOf(going))];
  return {
    said: parts.filter((part) => part !== "").join(" "),
    next: now.running === undefined ? now.next : undefined,
    nothingNew: foundNothingNew(detection.get(ended)) ? { document: ended } : undefined,
  };
}

/** What is told once the runs went from `was` to `now`; `told` itself when nothing new is. */
function toldNext(told: Told, was: RunsAt, now: RunsAt, detection: SessionState["detection"], about: About): Told {
  const { fileOf } = about;
  if (was.running === now.running) {
    const joined = now.isWaiting && !was.isWaiting && was.active === now.active;
    return joined && now.active !== undefined ? { ...told, said: runAnnouncements.waiting(fileOf(now.active)) } : told;
  }
  if (was.running !== undefined) return toldEnd(was.running, now, detection, about);
  // The queue's next was named as the last run ended: saying it again as it starts would cut that short.
  if (now.running === undefined || now.running === told.next) return { ...told, next: undefined };
  return { said: runAnnouncements.started(now.running === now.active ? undefined : fileOf(now.running)), next: undefined, nothingNew: undefined };
}

/**
 * What a screen reader is told of the project's runs, by a visually hidden live region, each once:
 * that the open document waits for one, that one started, and that it ended, as `finishedText` words
 * it, unless the end left a line in the message area, which is read out (appendix C, C5), and which
 * waiting document is next. The message area shows none of them. The region stays put as documents are
 * opened, so nothing is said again. `nothingNew`: the document whose run last ended with nothing new
 * to show (`foundNothingNew`), a new object for each; the queue's next run leaves it.
 */
function useAnnouncement(detection: SessionState["detection"], active: DocumentId | undefined, about: About): Told {
  const next = [...detection].find(([, { waiting }]) => waiting === 1)?.[0];
  const now: RunsAt = { running: runningIn(detection)?.document, next, active, isWaiting: active !== undefined && detection.get(active)?.waiting !== undefined };
  const [was, setWas] = useState(now);
  const [told, setTold] = useState(firstTold);
  if (was.running === now.running && was.next === now.next && was.active === now.active && was.isWaiting === now.isWaiting) return told;
  setWas(now);
  const latest = toldNext(told, was, now, detection, about);
  setTold(latest);
  return latest;
}

/** The number `found` has now among `finding`'s places; -1 when it is not known or is gone. */
const numberOf = (found: FindingPlace | undefined, finding: Finding): number =>
  numberedPlaces(finding).findIndex(({ place: { page, start, end } }) => page === found?.page && start === found.start && end === found.end);

/** Which of `finding`'s places `selection` names now; where its place is not known or is gone, the number it had, or the last there is. */
function selectedNow({ place, found }: SelectedFinding, finding: Finding): number {
  const at = numberOf(found, finding);
  return at === -1 ? Math.min(place, finding.places.length + finding.more.length - 1) : at;
}

/** The value to select in place of the mark selected, which an undo gave back to what Auto found; undefined while the mark stands. */
function givenBack(chosen: Selecting["selected"], review: OpenReview | undefined, places: ProjectDocument | undefined): string | undefined {
  if (chosen?.kind !== "mark" || places === undefined || review?.findings.some(({ key }) => key === chosen.orFound) !== true) return undefined;
  return [...places.marks, ...places.visible].some(({ id }) => id === chosen.mark) ? undefined : chosen.orFound;
}

/** Reads Auto mode's state for the open document `active` of `documents`, and wraps the Session's commands; `selected` holds the finding selected. */
export function useFindings(session: Session, detection: SessionState["detection"], active: DocumentId | undefined, documents: readonly ProjectDocument[], { selected: chosen, setSelected }: Selecting): Findings {
  const [refused, setRefused] = useState<{ readonly document: DocumentId; readonly text: string } | undefined>(undefined);
  const selection = chosen?.kind === "finding" ? chosen : undefined;
  const running = runningIn(detection);
  const here = active === undefined ? undefined : detection.get(active);
  const about: About = {
    fileOf: (id) => documents.find((document) => document.id === id)?.file ?? "",
    isText: (id) => documents.find((document) => document.id === id)?.format === "text",
  };
  const isText = about.isText(active);
  const { said: announcement, nothingNew } = useAnnouncement(detection, active, about);

  /** Tells the user why a command on `document` was refused, when the app has a sentence for it. */
  function refusedOn(document: DocumentId, error: EngineError) {
    // A save that failed has a message of its own, which stays until one lands.
    const text = error.code === "save-failed" ? undefined : errorText(error);
    if (text !== undefined) setRefused({ document, text });
  }

  async function run(once?: AutoChoices) {
    if (active === undefined) return undefined;
    setRefused(undefined);
    const ran = await session.detection.run(active, once);
    if (ran.ok) return undefined;
    refusedOn(active, ran.error);
    return ran.error.code;
  }

  function reviewOf(document: DocumentId, shown: DocumentDetection): OpenReview {
    const findings = findingsIn(shown);
    /** The stage whose review holds the finding `key`, and that review's run. */
    const holding = (key: string) => {
      const stage = stages.find((each) => shown.reviews[each]?.findings.some((finding) => finding.key === key));
      const review = stage && shown.reviews[stage];
      return stage === undefined || review === undefined ? undefined : { stage, run: review.run };
    };
    const onRow = (key: string, act: (stage: Stage) => void) => {
      const held = holding(key);
      if (held !== undefined) act(held.stage);
    };
    // A selection belongs to its findings review. It may name a row that comes only with the next state, such as the row a merge makes.
    const selectedKey = selection?.document === document && holding(selection.key)?.run === selection.run ? selection.key : undefined;
    const run = stages.map((stage) => shown.reviews[stage]?.run).find((each) => each !== undefined);
    const selected = selectedKey === undefined ? undefined : findings.find(({ key }) => key === selectedKey);
    const selectedPlace = selection === undefined || selected === undefined ? 0 : selectedNow(selection, selected);
    const selectAt = (key: string, place: number, focus: boolean) => {
      if (run !== undefined) setSelected({ kind: "finding", document, run, key, place, found: undefined, focus });
    };
    const stageOf = new Map(stages.flatMap((stage) => (shown.reviews[stage]?.findings ?? []).map(({ key }): [string, Stage] => [key, stage])));
    return {
      findings,
      stageOf: (key) => stageOf.get(key),
      setPlaces: (key, places, ticked) => onRow(key, (stage) => session.findings.setPlaces(document, stage, key, places, ticked)),
      selected,
      selectedPlace,
      isAtPlace: selected !== undefined && (selection?.found === undefined || numberOf(selection.found, selected) !== -1),
      takesFocus: selection?.focus === true,
      focused: () => setSelected((was) => (was?.kind === "finding" ? { ...was, focus: false } : was)),
      select: (key) => selectAt(key, 0, true),
      show: (key, place) => selectAt(key, place, false),
      deselect: () => setSelected(undefined),
    };
  }

  const review = active !== undefined && here !== undefined && hasReview(here) ? reviewOf(active, here) : undefined;

  const back = givenBack(chosen, review, documents.find(({ id }) => id === active));
  if (back !== undefined) review?.show(back, 0);

  // Known from the rows as next drawn, since an undo or a merge selects before its step has changed them.
  const selectedAt = review?.selected && numberedPlaces(review.selected)[review.selectedPlace]?.place;
  if (selection !== undefined && selection.found === undefined && selectedAt !== undefined) setSelected({ ...selection, found: selectedAt });

  const dropped = stages.flatMap((stage): DroppedNotice[] => {
    const notice: RunNotice | undefined = here?.notices[stage];
    if (notice?.kind !== "dropped") return [];
    return [
      {
        stage,
        reason: notice.reason,
        text: droppedText(notice.reason, isText),
        canRun: here?.can.run === true,
        canDismiss: here?.can.dismiss[stage] === true,
        onRun: () => void run(),
        onDismiss: () => {
          if (active !== undefined) session.findings.dismissNotice(active, stage);
        },
      },
    ];
  });

  return {
    here,
    running,
    stages: here === undefined ? [] : stagesRun(here).map((stage) => ({ stage, going: goingText(stage, here, isText), notice: noticeOf(stage, here, isText) })),
    review,
    lock: lockOf(here, running, active, about.fileOf),
    dropped,
    lines: messageLines(here, isText),
    nothingNew: nothingNew?.document === active ? nothingNew : undefined,
    announcement,
    refusal: refused?.document === active ? refused : undefined,
    run,
    refuse: (text) => {
      if (active !== undefined) setRefused({ document: active, text });
    },
    stop: () => {
      if (active !== undefined) session.detection.stop(active);
    },
  };
}
