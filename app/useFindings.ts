import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, RunNotice, SessionState, StageReview } from "../engine/api/state";
import type { EngineError, Result } from "../engine/api/errors";
import type { Profile, Stage } from "../engine/model/detection";
import type { DroppedReason, Finding } from "../engine/model/findings";
import type { MarkType } from "../engine/model/markTypes";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { errorText, type Lock } from "./errors";

/** The stage the findings panel shows. The model stage's panel comes with the model stage. */
const shownStage: Stage = "patterns";

/** The open document's findings review, and what the findings panel does with it. */
export interface OpenReview extends StageReview {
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

/** The open document's notice that its findings review was dropped, with Run and Dismiss. */
export interface DroppedNotice {
  readonly reason: DroppedReason;
  readonly canRun: boolean;
  readonly canDismiss: boolean;
  readonly onRun: () => void;
  readonly onDismiss: () => void;
}

/** Auto mode as the app shows it: the open document's run and findings review, and the project's run in progress. */
export interface Findings {
  /** The open document's; undefined while none is open. */
  readonly here: DocumentDetection | undefined;
  /** The run in progress in the project, on whichever document. */
  readonly running: { readonly document: DocumentId; readonly page: number; readonly pages: number } | undefined;
  /** The open document's findings review; undefined while none is open. */
  readonly review: OpenReview | undefined;
  /** The open document's notice about its last run; undefined while it has none. */
  readonly notice: RunNotice | undefined;
  /** What holds Auto mode's lock over the open document; undefined while nothing does. */
  readonly lock: Lock | undefined;
  /** The open document's notice of a dropped findings review; undefined while it has none. */
  readonly dropped: DroppedNotice | undefined;
  /** Why the open document's last Run, Confirm or Close was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** The first Run on a project with no profile: the patterns popover asks for one, then the run starts. */
  readonly asking: boolean;
  /** Runs Auto mode on the open document; `profile` replaces the project's for this run only. */
  readonly run: (profile?: Profile) => void;
  readonly onAsked: () => void;
  readonly stop: () => void;
}

function runningIn(detection: SessionState["detection"]): Findings["running"] {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, page: run.page, pages: run.pages };
  return undefined;
}

/** What holds the lock over the open document: its run, any of its findings reviews, a run on another of `documents`, or the model being looked for. */
function lockOf(here: DocumentDetection | undefined, running: Findings["running"], active: DocumentId | undefined, documents: readonly ProjectDocument[]): Lock | undefined {
  if (running !== undefined && running.document === active) return { kind: "running" };
  if (here !== undefined && Object.keys(here.reviews).length > 0) return { kind: "review" };
  if (running !== undefined) return { kind: "elsewhere", name: documents.find(({ id }) => id === running.document)?.file ?? "" };
  return here?.can.run === "model-checking" ? { kind: "checking" } : undefined;
}

/** Reads Auto mode's state for the open document `active` of `documents`, and wraps the Session's commands. */
export function useFindings(session: Session, detection: SessionState["detection"], active: DocumentId | undefined, documents: readonly ProjectDocument[]): Findings {
  const [refused, setRefused] = useState<{ readonly document: DocumentId; readonly text: string } | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [selection, setSelection] = useState<{ readonly document: DocumentId; readonly run: string; readonly key: string; readonly count: number } | undefined>(undefined);
  const running = runningIn(detection);

  const here = active === undefined ? undefined : detection.get(active);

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

  /** Runs `command` on the open document's review, after clearing the last refusal. */
  function ending(command: (document: DocumentId, stage: Stage) => Promise<Result<unknown>>) {
    if (active === undefined) return;
    setRefused(undefined);
    void command(active, shownStage).then((result) => {
      if (!result.ok) refusedOn(active, result.error);
    });
  }

  const open = here?.reviews[shownStage];
  // A selection belongs to its findings review.
  const selectedKey = selection?.document === active && selection?.run === open?.run ? selection?.key : undefined;
  const selected = selectedKey === undefined ? undefined : open?.findings.find(({ key }) => key === selectedKey);
  const review: OpenReview | undefined = open && {
    ...open,
    canConfirm: here.can.confirm[shownStage],
    canClose: here.can.close[shownStage],
    setTicked: (key, ticked) => {
      if (active !== undefined) session.findings.setTicked(active, shownStage, key, ticked);
    },
    setAllTicked: (ticked) => {
      if (active !== undefined) session.findings.setAllTicked(active, shownStage, ticked);
    },
    selected,
    selections: selection?.count ?? 0,
    select: (key) => {
      if (active !== undefined) setSelection((was) => ({ document: active, run: open.run, key, count: (was?.count ?? 0) + 1 }));
    },
    choose: (key, type) => {
      if (active !== undefined) session.findings.choose(active, shownStage, key, type);
    },
    setEdges: (key, place, start, end) => {
      if (active !== undefined) session.findings.setEdges(active, shownStage, key, place, start, end);
    },
    confirm: () => ending(session.findings.confirm),
    close: () => ending(session.findings.close),
  };

  const notice = here?.notices[shownStage];
  const dropped: DroppedNotice | undefined =
    notice?.kind === "dropped"
      ? {
          reason: notice.reason,
          canRun: here?.can.run === true,
          canDismiss: here?.can.dismiss[shownStage] === true,
          onRun: () => run(),
          onDismiss: () => {
            if (active !== undefined) session.findings.dismissNotice(active, shownStage);
          },
        }
      : undefined;

  return {
    here,
    running,
    review,
    notice,
    lock: lockOf(here, running, active, documents),
    dropped,
    refusal: refused?.document === active ? refused : undefined,
    asking,
    run,
    onAsked: () => setAsking(false),
    stop: () => {
      if (running !== undefined) session.detection.stop(running.document);
    },
  };
}
