import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, RunNotice, SessionState } from "../engine/api/state";
import type { EngineError, ErrorCode } from "../engine/api/errors";
import { foundNothing, stages, type Stage } from "../engine/model/detection";
import type { DroppedReason, Finding, FindingPlace } from "../engine/model/findings";
import { mergeEnds, type Unmergeable } from "../engine/model/merges";
import type { AutoChoices, DocumentId, ProjectDocument } from "../engine/model/project";
import { numberedPlaces } from "./foundPlaces";
import { errorText, runAnnouncements, type Lock } from "./errors";
import { reviewLine, runLine, type Line } from "./RunNotices";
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
  /** Moves the edges of the finding's `place`th place to [start, end) of its page; `nudged`, one edge a letter from the keyboard. */
  readonly setEdges: (key: string, place: number, start: number, end: number, nudged: boolean) => void;
  /** The findings picked to merge, each at its place, in the order picked (docs/designs/merge-findings.md). */
  readonly picks: readonly Pick[];
  /** Adds the finding to the pick at its `place`th place, by default the place gone to last or its first; or takes it out. */
  readonly pick: (key: string, place?: number) => void;
  readonly clearPicks: () => void;
  /** Why Merge can't merge the pick, as its description and hover text; undefined when it can. */
  readonly mergeRefusal: string | undefined;
  /** Merges the picked findings into one, selects it and puts focus on its first handle. */
  readonly merge: () => void;
  /** What a screen reader was last told of the pick or the merge. */
  readonly pickSaid: string;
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
  /** Why the open document's last Run or merge was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** Runs Auto mode on the open document, or queues it while another run goes; `once` replaces what it looks for in this run only. Gives why it was refused, when it was. */
  readonly run: (once?: AutoChoices) => Promise<ErrorCode | undefined>;
  /** Ends the open document's run, or takes it out of the queue. */
  readonly stop: () => void;
}

function runningIn(detection: SessionState["detection"]): Running | undefined {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, page: run.page, pages: run.pages };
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
function messageLines(here: DocumentDetection | undefined): RunLine[] {
  if (here === undefined || sectionsSay(here)) return [];
  const both = foundNothing(here.notices.patterns) && foundNothing(here.notices.model);
  return stages.flatMap((stage) => {
    const notice = here.notices[stage];
    const line = runLine(stage, here.reviews[stage], notice);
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

/** What `stage` does in the run going on a document. */
function goingText(stage: Stage, { run }: DocumentDetection): string | undefined {
  if (run.state !== "running") return undefined;
  if (run.stage === stage) {
    if (stage === "patterns") return `searching page ${run.page} of ${run.pages}`;
    return run.page === 0 ? "starting" : `reading page ${run.page} of ${run.pages}`;
  }
  return stages.indexOf(stage) > stages.indexOf(run.stage) ? "waiting" : undefined;
}

/** A section's notice: the line of a stage with no review, but for one that read every page and found nothing, which its header says. */
function sectionNotice(stage: Stage, notice: RunNotice | undefined): Line | undefined {
  if (notice === undefined || foundNothing(notice)) return undefined;
  return runLine(stage, undefined, notice);
}

/** A stage's notice in the list, while its sections say them. */
function noticeOf(stage: Stage, here: DocumentDetection): Line | undefined {
  if (!sectionsSay(here)) return undefined;
  const review = here.reviews[stage];
  return review === undefined ? sectionNotice(stage, here.notices[stage]) : reviewLine(stage, review);
}

const findingsIn = (here: DocumentDetection): readonly Finding[] => stages.flatMap((stage) => here.reviews[stage]?.findings ?? []);

/** Whether a run that ended found nothing new to list. */
const foundNothingNew = (ended: DocumentDetection | undefined): boolean => ended !== undefined && hasReview(ended) && findingsIn(ended).length === 0;

/** What the screen reader is told as the run on `document` ends: how many values it found, and the list's lines about its stages, such as the pages not searched, which are not read out there; or nothing when the message area says how it ended. */
function finishedText(detection: SessionState["detection"], document: DocumentId, active: DocumentId | undefined): string {
  const ended = detection.get(document);
  const count = ended === undefined ? 0 : findingsIn(ended).length;
  if (count > 0) return runAnnouncements.finished(count);
  const lines = ended === undefined ? [] : stagesRun(ended).flatMap((stage) => noticeOf(stage, ended)?.text ?? []);
  if (lines.length > 0) return [runAnnouncements.finished(0), ...lines].join(" ");
  // An end with nothing to say clears the region, so it no longer says the run is going.
  return document === active && (messageLines(ended).length > 0 || foundNothingNew(ended)) ? "" : runAnnouncements.finished(0);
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
function toldEnd(ended: DocumentId, now: RunsAt, detection: SessionState["detection"], fileOf: (id: DocumentId) => string): Told {
  const going = now.running ?? now.next;
  const parts = [finishedText(detection, ended, now.active), going === undefined ? "" : runAnnouncements.next(fileOf(going))];
  return {
    said: parts.filter((part) => part !== "").join(" "),
    next: now.running === undefined ? now.next : undefined,
    nothingNew: foundNothingNew(detection.get(ended)) ? { document: ended } : undefined,
  };
}

/** What is told once the runs went from `was` to `now`; `told` itself when nothing new is. */
function toldNext(told: Told, was: RunsAt, now: RunsAt, detection: SessionState["detection"], fileOf: (id: DocumentId) => string): Told {
  if (was.running === now.running) {
    const joined = now.isWaiting && !was.isWaiting && was.active === now.active;
    return joined && now.active !== undefined ? { ...told, said: runAnnouncements.waiting(fileOf(now.active)) } : told;
  }
  if (was.running !== undefined) return toldEnd(was.running, now, detection, fileOf);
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
function useAnnouncement(detection: SessionState["detection"], active: DocumentId | undefined, fileOf: (id: DocumentId) => string): Told {
  const next = [...detection].find(([, { waiting }]) => waiting === 1)?.[0];
  const now: RunsAt = { running: runningIn(detection)?.document, next, active, isWaiting: active !== undefined && detection.get(active)?.waiting !== undefined };
  const [was, setWas] = useState(now);
  const [told, setTold] = useState(firstTold);
  if (was.running === now.running && was.next === now.next && was.active === now.active && was.isWaiting === now.isWaiting) return told;
  setWas(now);
  const latest = toldNext(told, was, now, detection, fileOf);
  setTold(latest);
  return latest;
}

/** A finding picked to merge, at one of its places. */
interface Pick {
  readonly key: string;
  readonly place: number;
  /** That place as found, which it is known by once other places leave the finding or come back. */
  readonly found: FindingPlace;
}

/** The findings picked in a document's findings review, and what a screen reader was last told of them. */
interface Picking {
  readonly document: DocumentId;
  readonly run: string;
  readonly picks: readonly Pick[];
  readonly said: string;
}

/** What the message area says when the engine refuses a merge the panel offered, such as one whose picked place has since moved. */
const mergeFailed = "These findings could not be merged. Pick them again.";

const mergeReasons: Readonly<Record<Unmergeable | "sections", string>> = {
  few: "Pick at least two findings to merge.",
  sections: "Pick findings of one section.",
  pages: "Pick findings on one page.",
  inside: "These findings lie inside one another.",
};

/**
 * Why `picks`, as `placeOf` finds them, can't be merged; undefined when they can
 * (docs/designs/merge-findings.md, section 2). Rows of two sections never merge: the merge
 * command acts on one stage's review.
 */
function mergeRefusalOf(picks: readonly Pick[], placeOf: (pick: Pick) => { readonly stage: Stage; readonly place: FindingPlace } | undefined): string | undefined {
  const found = picks.flatMap((pick) => placeOf(pick) ?? []);
  const [one] = found;
  if (one !== undefined && found.some(({ stage }) => stage !== one.stage)) return mergeReasons.sections;
  const ends = mergeEnds(found);
  return typeof ends === "string" ? mergeReasons[ends] : undefined;
}

/** The number `found` has now among `finding`'s places; -1 when it is not known or is gone. */
const numberOf = (found: FindingPlace | undefined, finding: Finding): number =>
  numberedPlaces(finding).findIndex(({ place: { page, start, end } }) => page === found?.page && start === found.start && end === found.end);

/** Which of `finding`'s places `selection` names now; where its place is not known or is gone, the number it had, or the last there is. */
function selectedNow({ place, found }: SelectedFinding, finding: Finding): number {
  const at = numberOf(found, finding);
  return at === -1 ? Math.min(place, finding.places.length + finding.more.length - 1) : at;
}

/** Reads Auto mode's state for the open document `active` of `documents`, and wraps the Session's commands; `selected` holds the finding selected. */
export function useFindings(session: Session, detection: SessionState["detection"], active: DocumentId | undefined, documents: readonly ProjectDocument[], { selected: chosen, setSelected }: Selecting): Findings {
  const [refused, setRefused] = useState<{ readonly document: DocumentId; readonly text: string } | undefined>(undefined);
  const [picking, setPicking] = useState<Picking | undefined>(undefined);
  const selection = chosen?.kind === "finding" ? chosen : undefined;
  const running = runningIn(detection);
  const here = active === undefined ? undefined : detection.get(active);
  const fileOf = (id: DocumentId) => documents.find((document) => document.id === id)?.file ?? "";
  const { said: announcement, nothingNew } = useAnnouncement(detection, active, fileOf);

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
    const byKey = new Map(findings.map((finding) => [finding.key, finding]));
    const selected = selectedKey === undefined ? undefined : findings.find(({ key }) => key === selectedKey);
    const selectedPlace = selection === undefined || selected === undefined ? 0 : selectedNow(selection, selected);
    const selectAt = (key: string, place: number, focus: boolean) => {
      if (run !== undefined) setSelected({ kind: "finding", document, run, key, place, found: undefined, focus });
    };
    // A pick belongs to its findings review, and to the rows and places it still has.
    const picksOf = (held: Picking | undefined): Pick[] => {
      if (held?.document !== document || held.run !== run) return [];
      return held.picks.flatMap((each) => {
        const finding = byKey.get(each.key);
        const place = finding === undefined ? -1 : numberOf(each.found, finding);
        return place === -1 ? [] : [{ ...each, place }];
      });
    };
    const picks = picksOf(picking);
    const stageOf = new Map(stages.flatMap((stage) => (shown.reviews[stage]?.findings ?? []).map(({ key }): [string, Stage] => [key, stage])));
    const placeOf = ({ key, place }: Pick) => {
      const stage = stageOf.get(key);
      const at = byKey.get(key)?.places[place];
      return stage === undefined || at === undefined ? undefined : { stage, place: at };
    };
    const mergeRefusal = mergeRefusalOf(picks, placeOf);
    const clearPicks = () => setPicking(undefined);
    return {
      findings,
      stageOf: (key) => stageOf.get(key),
      setPlaces: (key, places, ticked) => onRow(key, (stage) => session.findings.setPlaces(document, stage, key, places, ticked)),
      selected,
      selectedPlace,
      isAtPlace: selected !== undefined && (selection?.found === undefined || numberOf(selection.found, selected) !== -1),
      takesFocus: selection?.focus === true,
      focused: () => setSelected((was) => (was?.kind === "finding" ? { ...was, focus: false } : was)),
      select: (key) => {
        clearPicks();
        selectAt(key, 0, true);
      },
      show: (key, place) => selectAt(key, place, false),
      deselect: () => setSelected(undefined),
      setEdges: (key, place, start, end, nudged) => onRow(key, (stage) => session.findings.setEdges(document, stage, key, place, start, end, nudged)),
      picks,
      pick: (key, at) => {
        const finding = byKey.get(key);
        // Only a place Auto found can be merged: one of the more places picks the finding at its first.
        const asked = at ?? (selectedKey === key ? selectedPlace : 0);
        const place = asked < (finding?.places.length ?? 0) ? asked : 0;
        const found = finding?.places[place];
        if (run === undefined || finding === undefined || found === undefined) return;
        const { text } = finding;
        setPicking((was) => {
          const before = picksOf(was);
          const taken = before.some((each) => each.key === key);
          const now = taken ? before.filter((each) => each.key !== key) : [...before, { key, place, found }];
          return { document, run, picks: now, said: `${text} ${taken ? "taken out" : "picked"}, ${now.length} picked` };
        });
      },
      clearPicks,
      mergeRefusal,
      merge: () => {
        const stage = picks[0] && stageOf.get(picks[0].key);
        if (mergeRefusal !== undefined || stage === undefined) return;
        const merged = session.findings.merge(document, stage, picks);
        if (!merged.ok) {
          clearPicks();
          setRefused({ document, text: mergeFailed });
          return;
        }
        selectAt(merged.value.key, 0, true);
        setPicking((was) => was && { ...was, picks: [], said: `Merged into ${merged.value.text}` });
      },
      pickSaid: picking?.document === document ? picking.said : "",
    };
  }

  const review = active !== undefined && here !== undefined && hasReview(here) ? reviewOf(active, here) : undefined;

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
    stages: here === undefined ? [] : stagesRun(here).map((stage) => ({ stage, going: goingText(stage, here), notice: noticeOf(stage, here) })),
    review,
    lock: lockOf(here, running, active, fileOf),
    dropped,
    lines: messageLines(here),
    nothingNew: nothingNew?.document === active ? nothingNew : undefined,
    announcement,
    refusal: refused?.document === active ? refused : undefined,
    run,
    stop: () => {
      if (active !== undefined) session.detection.stop(active);
    },
  };
}
