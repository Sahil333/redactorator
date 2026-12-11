import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, RunNotice, SessionState, StageReview } from "../engine/api/state";
import type { EngineError, Result } from "../engine/api/errors";
import { stages, type Profile, type Stage } from "../engine/model/detection";
import type { DroppedReason, Finding } from "../engine/model/findings";
import type { MarkType } from "../engine/model/markTypes";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { errorText, runAnnouncements, type Lock } from "./errors";
import { runLine } from "./RunNotices";
import { dotOf, stageNames, type Dot, type Ended } from "./StageDots";

/** A stage's open findings review on the open document, and what the findings panel does with it. */
export interface OpenReview extends StageReview {
  readonly stage: Stage;
  readonly canConfirm: boolean;
  readonly canClose: boolean;
  readonly setTicked: (key: string, ticked: boolean) => void;
  /** Ticks every finding, or unticks them all. */
  readonly setAllTicked: (ticked: boolean) => void;
  /** The finding whose edges the pages show handles for; undefined while none is selected. */
  readonly selected: Finding | undefined;
  /** Counts the selections, so each one puts focus on the selected finding's first handle. */
  readonly selections: number;
  readonly select: (key: string) => void;
  /** Types the finding's marks as `type`. */
  readonly choose: (key: string, type: MarkType) => void;
  /** Moves the edges of the finding's `place`th place to [start, end) of its page. */
  readonly setEdges: (key: string, place: number, start: number, end: number) => void;
  /** Marks the ticked values and rejects the others; the panel has asked first. */
  readonly confirm: () => void;
  /** Ends the findings review, keeping nothing; the panel has asked first. */
  readonly close: () => void;
}

/**
 * The findings panel of the open document: the stage in front, and its review when it has one
 * open; and the dot of each stage it shows, none for a run of the pattern stage alone.
 */
export interface StagePanel {
  readonly dots: readonly Dot[];
  readonly front: Dot;
  readonly review: OpenReview | undefined;
  readonly onFront: (stage: Stage) => void;
}

/** The open document's notice that a stage's findings review was dropped, with Run and Dismiss. */
export interface DroppedNotice {
  readonly stage: Stage;
  readonly reason: DroppedReason;
  readonly canRun: boolean;
  readonly canDismiss: boolean;
  readonly onRun: () => void;
  readonly onDismiss: () => void;
}

/** The run in progress in the project, on whichever document: the stage running and its page, 0 while the model starts. */
interface Running {
  readonly document: DocumentId;
  readonly stage: Stage;
  readonly page: number;
  readonly pages: number;
}

/** Auto mode as the app shows it: the open document's run and findings reviews, and the project's run in progress. */
export interface Findings {
  /** The open document's; undefined while none is open. */
  readonly here: DocumentDetection | undefined;
  readonly running: Running | undefined;
  /** The open document's findings panel; undefined while it shows none. */
  readonly panel: StagePanel | undefined;
  /** The review in front in the panel; undefined while it has none. */
  readonly review: OpenReview | undefined;
  /** What holds Auto mode's lock over the open document; undefined while nothing does. */
  readonly lock: Lock | undefined;
  /** The open document's notices of dropped findings reviews. */
  readonly dropped: readonly DroppedNotice[];
  /** What a screen reader was last told of the project's run: that it started, that a stage's findings are ready, or that it ended. */
  readonly announcement: string;
  /** Why the open document's last Run, Confirm or Close was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** The first Run on a project with no profile: the patterns popover asks for one, then the run starts. */
  readonly asking: boolean;
  /** Runs Auto mode on the open document; `profile` replaces the project's for this run only. */
  readonly run: (profile?: Profile) => void;
  readonly onAsked: () => void;
  readonly stop: () => void;
}

function runningIn(detection: SessionState["detection"]): Running | undefined {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, stage: run.stage, page: run.page, pages: run.pages };
  return undefined;
}

/** What holds the lock over the open document: its run, any of its findings reviews, a run on another of `documents`, or the model being looked for. */
function lockOf(here: DocumentDetection | undefined, running: Running | undefined, active: DocumentId | undefined, documents: readonly ProjectDocument[]): Lock | undefined {
  if (running !== undefined && running.document === active) return { kind: "running" };
  if (here !== undefined && Object.keys(here.reviews).length > 0) return { kind: "review" };
  if (running !== undefined) return { kind: "elsewhere", name: documents.find(({ id }) => id === running.document)?.file ?? "" };
  return here?.can.run === "model-checking" ? { kind: "checking" } : undefined;
}

/**
 * What the panel of one document keeps while it shows: the stage in front, which changes only
 * when the user picks another, and how each stage's review the user ended in it ended.
 */
interface PanelMemory {
  readonly document: DocumentId;
  readonly front: Stage;
  readonly ended: Readonly<Partial<Record<Stage, Ended>>>;
}

/**
 * The stages the panel shows a dot for: while a run goes, the run's; after it, those that have a
 * review, a notice, or a review ended in the panel. None while the pattern stage is all there is.
 */
function shownStages(here: DocumentDetection, ended: PanelMemory["ended"]): readonly Stage[] {
  if (here.run.state === "running") return here.run.stages.includes("model") ? here.run.stages : [];
  const shown = stages.filter((stage) => here.reviews[stage] !== undefined || here.notices[stage] !== undefined || ended[stage] !== undefined);
  return shown.includes("model") ? shown : [];
}

/** Whether the open document shows its findings panel: while any stage's review is open, or while a run that has a model stage goes on it. */
const showsPanel = (here: DocumentDetection | undefined): here is DocumentDetection =>
  here !== undefined && (Object.keys(here.reviews).length > 0 || (here.run.state === "running" && here.run.stages.includes("model")));

/**
 * The panel's memory for `active`: made when its panel shows, with the first stage that has a
 * review in front, and let go when it no longer shows; kept while another document is open.
 */
function usePanelMemory(active: DocumentId | undefined, here: DocumentDetection | undefined) {
  const [memories, setMemories] = useState<ReadonlyMap<DocumentId, PanelMemory>>(() => new Map());
  const shown = showsPanel(here);
  const memory = active === undefined ? undefined : memories.get(active);
  if (active !== undefined && shown && memory === undefined) {
    const front = stages.find((stage) => here.reviews[stage] !== undefined) ?? "patterns";
    const made: PanelMemory = { document: active, front, ended: {} };
    setMemories(new Map(memories).set(active, made));
    return { memory: made, setMemories };
  }
  if (active !== undefined && !shown && memory !== undefined) {
    const next = new Map(memories);
    next.delete(active);
    setMemories(next);
    return { memory: undefined, setMemories };
  }
  return { memory, setMemories };
}

/** The run going in the project, as the screen reader's announcements follow it: its document, its stage, and whether it has a model stage. */
interface Followed {
  readonly document: DocumentId;
  readonly stage: Stage;
  readonly withModel: boolean;
}

function followedIn(detection: SessionState["detection"]): Followed | undefined {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, stage: run.stage, withModel: run.stages.includes("model") };
  return undefined;
}

/** That the stage of `ran` opened its findings review as it ended, or nothing when it has none. */
function readyText(detection: SessionState["detection"], ran: Followed): string | undefined {
  const review = detection.get(ran.document)?.reviews[ran.stage];
  return review && runAnnouncements.ready(ran.withModel ? stageNames[ran.stage] : "Findings", review.findings.length);
}

/** Whether the run that ended on `document` left a line in the message area, which is read out: only while that document is open. */
function endsWithLine(detection: SessionState["detection"], document: DocumentId, active: DocumentId | undefined): boolean {
  const ended = detection.get(document);
  return document === active && ended !== undefined && stages.some((stage) => runLine(stage, ended.reviews[stage], ended.notices[stage]) !== undefined);
}

/** What to say as the run `was` gives way to `now`: its start, a stage's findings, or its end; undefined to say nothing new. */
function announcementOf(detection: SessionState["detection"], was: Followed | undefined, now: Followed | undefined, active: DocumentId | undefined): string | undefined {
  if (was === undefined) return runAnnouncements.started;
  if (now?.document === was.document) return readyText(detection, was);
  const finished = endsWithLine(detection, was.document, active) ? undefined : runAnnouncements.finished;
  // An end with nothing to say clears the region, so it no longer says the run is going.
  return [readyText(detection, was), finished].filter((line) => line !== undefined).join(" ");
}

/**
 * What a screen reader is told of the project's run, by a visually hidden live region, each once:
 * that it started, that a stage's findings review opened as the stage ended, and that it ended,
 * unless the end left a line in the message area (owner, 11 December 2026). The message area shows
 * none of these. The region stays put as documents are opened, so nothing is said again.
 */
function useAnnouncement(detection: SessionState["detection"], active: DocumentId | undefined): string {
  const now = followedIn(detection);
  const [was, setWas] = useState(now);
  const [said, setSaid] = useState("");
  if (was?.document === now?.document && was?.stage === now?.stage) return said;
  setWas(now);
  const text = announcementOf(detection, was, now, active);
  if (text !== undefined) setSaid(text);
  return text ?? said;
}

/** Reads Auto mode's state for the open document `active` of `documents`, and wraps the Session's commands. */
export function useFindings(session: Session, detection: SessionState["detection"], active: DocumentId | undefined, documents: readonly ProjectDocument[]): Findings {
  const [refused, setRefused] = useState<{ readonly document: DocumentId; readonly text: string } | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [selection, setSelection] = useState<{ readonly document: DocumentId; readonly run: string; readonly key: string; readonly count: number } | undefined>(undefined);
  const running = runningIn(detection);
  const here = active === undefined ? undefined : detection.get(active);
  const { memory, setMemories } = usePanelMemory(active, here);
  const announcement = useAnnouncement(detection, active);

  /** Tells the user why a command on `document` was refused, when the app has a sentence for it. */
  function refusedOn(document: DocumentId, error: EngineError) {
    const text = errorText(error);
    if (text !== undefined) setRefused({ document, text });
  }

  function run(profile?: Profile) {
    if (active === undefined) return;
    setRefused(undefined);
    void session.detection.run(active, profile).then((ran) => {
      if (ran.ok) return;
      if (ran.error.code === "no-profile") setAsking(true);
      refusedOn(active, ran.error);
    });
  }

  /** Changes the panel's memory of `document`, while its panel shows. */
  function remember(document: DocumentId, change: (memory: PanelMemory) => PanelMemory) {
    setMemories((memories) => {
      const known = memories.get(document);
      return known === undefined ? memories : new Map(memories).set(document, change(known));
    });
  }

  /** Runs `command` on the open document's review of `stage`, after clearing the last refusal; the panel remembers how it ended. */
  function ending(stage: Stage, how: Ended, command: (document: DocumentId, stage: Stage) => Promise<Result<unknown>>) {
    if (active === undefined) return;
    const document = active;
    setRefused(undefined);
    void command(document, stage).then((result) => {
      if (!result.ok) refusedOn(document, result.error);
      else remember(document, (known) => ({ ...known, ended: { ...known.ended, [stage]: how } }));
    });
  }

  function reviewOf(stage: Stage): OpenReview | undefined {
    const open = here?.reviews[stage];
    if (open === undefined || active === undefined) return undefined;
    const document = active;
    // A selection belongs to its findings review.
    const selectedKey = selection?.document === document && selection.run === open.run ? selection.key : undefined;
    return {
      ...open,
      stage,
      canConfirm: here?.can.confirm[stage] === true,
      canClose: here?.can.close[stage] === true,
      setTicked: (key, ticked) => session.findings.setTicked(document, stage, key, ticked),
      setAllTicked: (ticked) => session.findings.setAllTicked(document, stage, ticked),
      selected: selectedKey === undefined ? undefined : open.findings.find(({ key }) => key === selectedKey),
      selections: selection?.count ?? 0,
      select: (key) => setSelection((was) => ({ document, run: open.run, key, count: (was?.count ?? 0) + 1 })),
      choose: (key, type) => session.findings.choose(document, stage, key, type),
      setEdges: (key, place, start, end) => session.findings.setEdges(document, stage, key, place, start, end),
      confirm: () => ending(stage, "accepted", session.findings.confirm),
      close: () => ending(stage, "closed", session.findings.close),
    };
  }

  const panel: StagePanel | undefined =
    showsPanel(here) && memory !== undefined
      ? {
          dots: shownStages(here, memory.ended).map((stage) => dotOf(stage, here, memory.ended[stage])),
          front: dotOf(memory.front, here, memory.ended[memory.front]),
          review: reviewOf(memory.front),
          onFront: (stage) => remember(memory.document, (known) => ({ ...known, front: stage })),
        }
      : undefined;

  const dropped = stages.flatMap((stage): DroppedNotice[] => {
    const notice: RunNotice | undefined = here?.notices[stage];
    if (notice?.kind !== "dropped") return [];
    return [
      {
        stage,
        reason: notice.reason,
        canRun: here?.can.run === true,
        canDismiss: here?.can.dismiss[stage] === true,
        onRun: () => run(),
        onDismiss: () => {
          if (active !== undefined) session.findings.dismissNotice(active, stage);
        },
      },
    ];
  });

  return {
    here,
    running,
    panel,
    review: panel?.review,
    lock: lockOf(here, running, active, documents),
    dropped,
    announcement,
    refusal: refused?.document === active ? refused : undefined,
    asking,
    run,
    onAsked: () => setAsking(false),
    stop: () => {
      if (running !== undefined) session.detection.stop(running.document);
    },
  };
}
