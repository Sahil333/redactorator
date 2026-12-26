import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { DocumentDetection, RunNotice, SessionState } from "../engine/api/state";
import type { EngineError } from "../engine/api/errors";
import { foundNothing, stages, type Profile, type Stage } from "../engine/model/detection";
import type { DroppedReason, Finding, FindingPlace } from "../engine/model/findings";
import { mergeEnds, type Unmergeable } from "../engine/model/merges";
import type { MarkType } from "../engine/model/markTypes";
import type { DocumentId, ProjectDocument } from "../engine/model/project";
import { numberedPlaces } from "./foundPlaces";
import { errorText, everythingMarked, runAnnouncements, type Lock } from "./errors";
import { plural } from "./marks";
import { reviewLine, runLine, type Line } from "./RunNotices";
import type { SelectedFinding, Selecting } from "./useSelected";

/**
 * The open document's findings review as the findings panel shows it: the rows of every stage's
 * open review, the pattern stage's first (docs/designs/model-stage.md, appendix C), and what the
 * pages do with the rows. It is open until the next run or an approval settles it.
 */
export interface OpenReview {
  /** Every row of the panel, in the order of its sections. */
  readonly findings: readonly Finding[];
  readonly setTicked: (key: string, ticked: boolean) => void;
  /** Ticks or unticks some of the finding's places, or its more places. */
  readonly setPlaces: (key: string, places: readonly FindingPlace[] | "more", ticked: boolean) => void;
  /** Ticks every row of the panel, or unticks them all. */
  readonly setAllTicked: (ticked: boolean) => void;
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
  /** Types the finding's marks as `type`. */
  readonly choose: (key: string, type: MarkType) => void;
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

/** A stage's section of the findings panel: its header line, its rows, and its notice. */
export interface PanelSection {
  readonly stage: Stage;
  /** Where its stage is, in the words of appendix C, C5: "Patterns · 9", "Model · reading page 12 of 30". */
  readonly header: string;
  readonly findings: readonly Finding[];
  /** The pages its stage did not reach, or, with no review, its line about its run. */
  readonly notice: Line | undefined;
}

/**
 * The open document's findings panel: a section per stage, with headers when the model stage is
 * among them; for a run of the pattern stage alone one section and no header, as in phase 4.
 * `count` is said beside the heading: "5 so far" while the run is going, "23 findings" after;
 * `empty` once the run has ended and the review has no row, only a notice: that marks cover all it found.
 */
export interface ReviewPanel {
  readonly sections: readonly PanelSection[];
  readonly headed: boolean;
  readonly count: string;
  readonly empty: string | undefined;
  readonly review: OpenReview;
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
  /** The open document's findings panel; undefined while it shows none. */
  readonly panel: ReviewPanel | undefined;
  /** The panel's review; undefined while it shows none. */
  readonly review: OpenReview | undefined;
  /** What holds Auto mode's lock over the open document; undefined while nothing does. */
  readonly lock: Lock | undefined;
  /** The open document's notices of dropped findings reviews. */
  readonly dropped: readonly DroppedNotice[];
  /** The open document's lines about each stage's last run that the message area shows. */
  readonly lines: readonly RunLine[];
  /** The open document's last run ended with every value it found already in Marks, and no panel to say so; a new object for each. */
  readonly nothingNew: object | undefined;
  /** What a screen reader was last told of the project's run: that it started, or that it ended. */
  readonly announcement: string;
  /** Why the open document's last Run or merge was refused; a new object for each refusal. */
  readonly refusal: { readonly text: string } | undefined;
  /** The first Run on a project with no profile: the patterns popover asks for one, then the run starts. */
  readonly asking: boolean;
  /** Runs Auto mode on the open document; `profile` replaces the project's for this run only. */
  readonly run: (profile?: Profile) => void;
  readonly onAsked: () => void;
  readonly stop: () => void;
}

function runningIn(detection: SessionState["detection"]): Running | undefined {
  for (const [document, { run }] of detection) if (run.state === "running") return { document, page: run.page, pages: run.pages };
  return undefined;
}

/** What holds the lock over the open document: its run, a run on another of `documents`, or the model being looked for. */
function lockOf(here: DocumentDetection | undefined, running: Running | undefined, active: DocumentId | undefined, documents: readonly ProjectDocument[]): Lock | undefined {
  if (running !== undefined && running.document === active) return { kind: "running" };
  if (running !== undefined) return { kind: "elsewhere", name: documents.find(({ id }) => id === running.document)?.file ?? "" };
  return here?.can.run === "model-checking" ? { kind: "checking" } : undefined;
}

const hasReview = (here: DocumentDetection): boolean => Object.keys(here.reviews).length > 0;

/**
 * Whether a document shows its findings panel: while a run that has a model stage goes on it, and
 * else while its reviews have a row or a section has a notice (docs/designs/phased-workbench.md, slice 5).
 */
function showsPanel(here: DocumentDetection): boolean {
  if (here.run.state === "running") return hasReview(here) || here.run.stages.includes("model");
  return hasReview(here) && (rowsOf(here).length > 0 || sectionStages(here).some((stage) => sectionOf(stage, here).notice !== undefined));
}

/**
 * The lines about each stage's last run that a document shows in the message area: none while a
 * review is open or its findings panel shows, whose sections hold them. When neither stage found
 * anything, one line says so: the pattern stage's. This decides both what the message area shows and
 * whether the end of a run is said there, so a screen reader is not told it twice.
 */
function messageLines(here: DocumentDetection | undefined): RunLine[] {
  if (here === undefined || hasReview(here) || showsPanel(here)) return [];
  const both = foundNothing(here.notices.patterns) && foundNothing(here.notices.model);
  return stages.flatMap((stage) => {
    const notice = here.notices[stage];
    const line = runLine(stage, here.reviews[stage], notice);
    return line === undefined || notice === undefined || (both && stage === "model") ? [] : [{ ...line, notice }];
  });
}

/**
 * The stages the panel has a section for: while a run goes, the run's; after it, those with a
 * review or a notice the section says, which a dropped review's notice is not: it has a message
 * of its own.
 */
function sectionStages(here: DocumentDetection): Stage[] {
  const ran = here.run.state === "running" ? here.run.stages : [];
  return stages.filter((stage) => ran.includes(stage) || here.reviews[stage] !== undefined || (here.notices[stage] !== undefined && here.notices[stage].kind !== "dropped"));
}

const stageNames: Readonly<Record<Stage, string>> = { patterns: "Patterns", model: "Model" };

/** Where `stage` is on a document with `here`, as its section's header says it (appendix C, C5). */
function headerOf(stage: Stage, here: DocumentDetection): string {
  const { run } = here;
  const where = (text: string) => `${stageNames[stage]} · ${text}`;
  if (run.state === "running" && run.stage === stage) {
    if (stage === "patterns") return where(`searching page ${run.page} of ${run.pages}`);
    return where(run.page === 0 ? "starting" : `reading page ${run.page} of ${run.pages}`);
  }
  if (run.state === "running" && stages.indexOf(stage) > stages.indexOf(run.stage)) return where("waiting");
  const review = here.reviews[stage];
  return where(review === undefined ? "nothing found" : String(review.findings.length));
}

/** A section's notice: the line of a stage with no review, but for one that read every page and found nothing, which its header says. */
function sectionNotice(stage: Stage, notice: RunNotice | undefined): Line | undefined {
  if (notice === undefined || foundNothing(notice)) return undefined;
  return runLine(stage, undefined, notice);
}

/**
 * A section's rows: the model stage's in the order of the document, so the rows of a page read
 * come after those of the pages before it and none moves (appendix C, C2); the pattern stage's in
 * the order its review gives them.
 */
function rowsIn(stage: Stage, here: DocumentDetection): readonly Finding[] {
  const findings = here.reviews[stage]?.findings ?? [];
  if (stage === "patterns") return findings;
  return findings.toSorted(byFirstPlace);
}

/** Rows by the first place Auto found in the document, or by their first other place. */
function byFirstPlace(one: Finding, other: Finding): number {
  const [a, b] = [one, other].map(({ places, more }) => places[0] ?? more[0]);
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);
  return a.page - b.page || a.start - b.start || a.end - b.end;
}

function sectionOf(stage: Stage, here: DocumentDetection): PanelSection {
  const review = here.reviews[stage];
  return {
    stage,
    header: headerOf(stage, here),
    findings: rowsIn(stage, here),
    notice: review === undefined ? sectionNotice(stage, here.notices[stage]) : reviewLine(stage, review),
  };
}

/** The rows of the panel, every section's in order. */
const rowsOf = (here: DocumentDetection): Finding[] => stages.flatMap((stage) => rowsIn(stage, here));

/** Whether a run that ended found only values already in Marks, and so shows no panel. */
const foundNothingNew = (ended: DocumentDetection | undefined): boolean => ended !== undefined && hasReview(ended) && !showsPanel(ended);

/** What the screen reader is told as the run on `document` ends: how many findings wait; for a panel with a notice and no row, its lines about its stages and that all it found is marked; or that it finished, or nothing when the message area says how it ended. */
function finishedText(detection: SessionState["detection"], document: DocumentId, active: DocumentId | undefined): string {
  const ended = detection.get(document);
  const count = ended === undefined ? 0 : rowsOf(ended).length;
  if (count > 0) return runAnnouncements.finished(count);
  if (ended !== undefined && showsPanel(ended)) {
    // The panel's lines, such as the pages not searched, are not read out there.
    const lines = sectionStages(ended).flatMap((stage) => sectionOf(stage, ended).notice?.text ?? []);
    return [runAnnouncements.finished(0), ...lines, everythingMarked].join(" ");
  }
  // An end with nothing to say clears the region, so it no longer says the run is going.
  return document === active && (messageLines(ended).length > 0 || foundNothingNew(ended)) ? "" : runAnnouncements.finished(0);
}

/**
 * What a screen reader is told of the project's run, by a visually hidden live region, each once:
 * that it started, and that it ended, as `finishedText` words it, unless the end left a line in
 * the message area, which is read out (appendix C, C5). The message area shows neither. The region
 * stays put as documents are opened, so nothing is said again. `nothingNew`: the document whose run
 * last ended with nothing new to show (`foundNothingNew`), a new object for each.
 */
function useAnnouncement(detection: SessionState["detection"], active: DocumentId | undefined): { readonly said: string; readonly nothingNew: { readonly document: DocumentId } | undefined } {
  const now = runningIn(detection)?.document;
  const [was, setWas] = useState(now);
  const [told, setTold] = useState<ReturnType<typeof useAnnouncement>>({ said: "", nothingNew: undefined });
  if (was === now) return told;
  setWas(now);
  const next =
    was === undefined
      ? { said: runAnnouncements.started, nothingNew: undefined }
      : { said: finishedText(detection, was, active), nothingNew: foundNothingNew(detection.get(was)) ? { document: was } : undefined };
  setTold(next);
  return next;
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
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState<Picking | undefined>(undefined);
  const selection = chosen?.kind === "finding" ? chosen : undefined;
  const running = runningIn(detection);
  const here = active === undefined ? undefined : detection.get(active);
  const { said: announcement, nothingNew } = useAnnouncement(detection, active);

  /** Tells the user why a command on `document` was refused, when the app has a sentence for it. */
  function refusedOn(document: DocumentId, error: EngineError) {
    // A save that failed has a message of its own, which stays until one lands.
    const text = error.code === "save-failed" ? undefined : errorText(error);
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

  function reviewOf(document: DocumentId, shown: DocumentDetection): OpenReview {
    const findings = rowsOf(shown);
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
      setTicked: (key, ticked) => onRow(key, (stage) => session.findings.setTicked(document, stage, key, ticked)),
      setPlaces: (key, places, ticked) => onRow(key, (stage) => session.findings.setPlaces(document, stage, key, places, ticked)),
      setAllTicked: (ticked) => session.findings.setAllTicked(document, ticked),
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
      choose: (key, type) => onRow(key, (stage) => session.findings.choose(document, stage, key, type)),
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

  function panelOf(document: DocumentId, shown: DocumentDetection): ReviewPanel {
    const sections = sectionStages(shown).map((stage) => sectionOf(stage, shown));
    const rows = rowsOf(shown).length;
    const running = shown.run.state === "running";
    return {
      sections,
      headed: sections.some(({ stage }) => stage === "model"),
      count: running ? `${rows} so far` : plural(rows, "finding"),
      empty: running || rows > 0 ? undefined : everythingMarked,
      review: reviewOf(document, shown),
    };
  }

  const panel = active !== undefined && here !== undefined && showsPanel(here) ? panelOf(active, here) : undefined;

  // Known from the rows as next drawn, since an undo or a merge selects before its step has changed them.
  const selectedAt = panel?.review.selected && numberedPlaces(panel.review.selected)[panel.review.selectedPlace]?.place;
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
    lines: messageLines(here),
    nothingNew: nothingNew?.document === active ? nothingNew : undefined,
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
