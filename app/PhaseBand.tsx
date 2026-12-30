import { useState, type ReactNode } from "react";
import type { DocumentDetection, DocumentProposals, SessionState, ToApprove } from "../engine/api/state";
import { restoreIcon } from "./RestoreTab";
import type { Tab } from "./useTabs";
import { shownPhaseOf, type ProjectDocument } from "../engine/model/project";
import { nextNumber } from "../engine/model/versions";
import { queuePlace } from "./errors";
import { plural } from "./marks";
import { readingText } from "./RunNotices";

/** How a step stands: done, the current one, not reached yet, or skipped. */
type StepState = "done" | "current" | "later" | "skipped";

interface Step {
  readonly label: string;
  readonly state: StepState;
  /** A few words on the current step only. */
  readonly detail?: string;
}

/** What a screen reader hears after a step's name: its state is never told by colour alone. */
const stateWords: Record<StepState, string> = { done: "done", current: "current step", later: "not yet", skipped: "skipped" };

/** What the document's band knows of it beyond its record: its run of Auto, its proposals, and what approving it would come to. */
export interface BandFacts {
  readonly detection: DocumentDetection | undefined;
  readonly proposals: DocumentProposals | undefined;
  readonly toApprove: ToApprove;
}

const findingsOf = (detection: DocumentDetection | undefined) => Object.values(detection?.reviews ?? {}).reduce((sum, review) => sum + review.findings.length, 0);

/** The words beside In review: what holds the document there, which version its draft is, or how many values it would hide, in marks and ticked findings together. */
function reviewDetail(document: ProjectDocument, { detection, proposals, toApprove: { values, lost } }: BandFacts): string {
  const run = detection?.run;
  if (run?.state === "running") return `Auto: ${document.format === "text" ? readingText(run.parts) : `page ${run.page} of ${run.pages}`}`;
  if (detection?.waiting !== undefined) return `Waiting for Auto, ${queuePlace(detection.waiting)}`;
  if (proposals?.search === "searching") return "Checking";
  if (proposals?.search === "failed") return "Couldn't check";
  const asking = proposals?.values.filter(({ hideOnly }) => !hideOnly).length ?? 0;
  if (asking > 0) return `${asking} to answer`;
  if (lost > 0) return plural(lost, "lost place");
  if (document.draft?.from !== undefined) return `Draft of version ${nextNumber(document)}`;
  const isListed = values > 0 || document.visible.length > 0 || findingsOf(detection) > 0;
  return isListed ? plural(values, "value") : "Nothing listed";
}

/**
 * The three steps of the document (docs/designs/phased-workbench.md, section 2, and the owner's
 * band of 25 December 2026): Auto, current until a run, a skip or a first mark; In review, with a
 * draft; Approved, with a version and no draft. A first run shows on Auto, with its page. A draft
 * no run has touched says "Marked by hand" on its Auto step, or "Auto skipped" while nothing is.
 */
function stepsOf(document: ProjectDocument, facts: BandFacts): readonly [Step, Step, Step] {
  const phase = shownPhaseOf(document);
  const firstRun = isFirstRun(document, facts.detection);
  const review: Step = firstRun || phase === "auto" ? { label: "In review", state: "later" } : phase === "review" ? { label: "In review", state: "current", detail: reviewDetail(document, facts) } : { label: "In review", state: "done" };
  return [autoStep(document, facts, firstRun), review, approvedStep(document, facts)];
}

/** Whether Auto runs on the document for the first time: the band shows it at Auto. The draft records each stage as it ends, so in a first run those before the one going. */
const isFirstRun = (document: ProjectDocument, detection: DocumentDetection | undefined) =>
  detection?.run.state === "running" && neverApproved(document) && (document.draft?.runs.length ?? 0) === detection.run.stages.indexOf(detection.run.stage);

/** Whether the document is at Auto, a first run included: its list asks nothing yet, as what Auto finds answers many of the gate's questions. */
export const isAtAuto = (document: ProjectDocument, detection: DocumentDetection | undefined) => shownPhaseOf(document) === "auto" || isFirstRun(document, detection);

/** Whether the document has no version and its draft is a first one. */
const neverApproved = (document: ProjectDocument) => document.versions.length === 0 && document.draft?.from === undefined;

/** Whether Auto has run on the document, as far as its record and its findings show: a version keeps no word of its runs, only the places they found. */
export const autoRan = ({ draft, marks, visible }: ProjectDocument, detection: DocumentDetection | undefined): boolean =>
  (draft?.runs.length ?? 0) > 0 ||
  [...marks, ...visible].some(({ source }) => source === "pattern" || source === "model") ||
  Object.keys({ ...detection?.reviews, ...detection?.notices }).length > 0;

/** Whether a place of the document was marked by hand. */
const hasHandMark = ({ marks, visible }: ProjectDocument) => [...marks, ...visible].some(({ source }) => source !== "project");

/** The Auto step: a first run with its page, not run yet, done, as every step before a version is, or skipped, by Skip or for marks made by hand. */
function autoStep(document: ProjectDocument, facts: BandFacts, firstRun: boolean): Step {
  const run = facts.detection?.run;
  if (firstRun && run?.state === "running") return { label: "Auto", state: "current", detail: document.format === "text" ? readingText(run.parts).replace("reading", "Reading") : `Page ${run.page} of ${run.pages}` };
  const waiting = facts.detection?.waiting;
  if (shownPhaseOf(document) === "auto") return { label: "Auto", state: "current", detail: waiting === undefined ? "Not run yet" : `Waiting, ${queuePlace(waiting)}` };
  return !neverApproved(document) || autoRan(document, facts.detection) ? { label: "Auto", state: "done" } : { label: hasHandMark(document) ? "Marked by hand" : "Auto skipped", state: "skipped" };
}

/** The Approved step: current with a version and no draft, saying how many values wait to be checked, or the version. */
function approvedStep(document: ProjectDocument, { proposals }: BandFacts): Step {
  const last = document.versions.at(-1);
  if (shownPhaseOf(document) !== "approved" || last === undefined) return { label: "Approved", state: "later" };
  const asking = proposals?.values.length ?? 0;
  return { label: "Approved", state: "current", detail: asking > 0 ? `${asking} to check` : `Version ${last.number}` };
}

/** The line into a step: thick, and in the done colour once the step is reached, so the colour moves along as the steps do. */
function StepLine({ reached }: { readonly reached: boolean }) {
  return <span aria-hidden="true" data-reached={reached || undefined} className={`h-[3px] w-10 shrink-0 rounded-full transition-colors duration-300 motion-reduce:transition-none ${reached ? "bg-done" : "bg-rule"}`} />;
}

/** Two arrows chasing each other round, as values swap for their stand-ins (owner, 25 December 2026). */
const swapIcon = "M4.5 8.5a5.5 5.5 0 0 1 9.6-3.2 M14.5 2.8v2.9h-2.9 M15.5 11.5a5.5 5.5 0 0 1-9.6 3.2 M5.5 17.2v-2.9h2.9";

/**
 * The band's line while a tab that is not a document's is in front (owner, 25 December 2026): the
 * tab's own name and what it holds, at the band's height, so nothing below moves.
 */
export function TabLine({ tab, standIns }: { readonly tab: Exclude<Tab, { readonly kind: "document" }>; readonly standIns: SessionState["standIns"] }) {
  const [icon, name, detail] =
    tab.kind === "stand-ins"
      ? [swapIcon, "Stand-ins", standIns === "unreadable" ? "Can't be read" : plural(standIns.length, "value")]
      : [restoreIcon, "Restore", tab.name];
  return (
    <div role="region" aria-label={name} className="flex h-12 items-center gap-2.5 border-b border-rule bg-paper-raised px-4 text-sm">
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0 fill-none stroke-ink-muted stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={icon} />
      </svg>
      <span className="font-semibold text-ink">{name}</span>
      <span className="min-w-0 truncate text-ink-muted">
        <span aria-hidden="true">· </span>
        {detail}
      </span>
    </div>
  );
}

const tick = "M6 10.5l2.6 2.6L14 7.5";

const markTones: Record<StepState, string> = {
  done: "border-done bg-done text-white",
  current: "border-now bg-now-wash text-now",
  later: "border-field text-ink-muted",
  skipped: "border-dashed border-ink-muted text-ink-muted",
};

/** A step's mark: a white tick on green when done, and on Approved when current; a dot on yellow while it is the current one; a dash when skipped; else its number. */
function StepMark({ step, number }: { readonly step: Step; readonly number: number }) {
  const state = step.state === "current" && number === 3 ? "done" : step.state;
  return (
    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border text-[11px] leading-none ${markTones[state]}`}>
      {state === "current" && <span className="size-2 rounded-full bg-current" />}
      {state === "done" && (
        <svg viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[2.2] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={tick} />
        </svg>
      )}
      {state === "skipped" && "–"}
      {state === "later" && number}
    </span>
  );
}

/**
 * What the band says aloud: the document and its current step with that step's words, said as
 * the current step changes, not as its words change, so a run's pages are not read out one by one.
 */
function usePhaseSaid(file: string, current: Step | undefined): string {
  const step = current?.label;
  const [said, setSaid] = useState({ file, step, text: "" });
  if (said.file !== file) setSaid({ file, step, text: "" });
  else if (said.step !== step) setSaid({ file, step, text: current === undefined ? "" : `${file}: ${current.label}${current.detail === undefined ? "" : `, ${current.detail}`}.` });
  return said.text;
}

/**
 * The band under the top bar: the open document's name, its three steps in one line, and right
 * after them the phase's main button with what goes beside it (`children`). The steps are not buttons;
 * each change of the current step is announced.
 */
export function PhaseBand({ document, facts, children }: { readonly document: ProjectDocument; readonly facts: BandFacts; readonly children: ReactNode }) {
  const steps = stepsOf(document, facts);
  const current = steps.find(({ state }) => state === "current");
  const said = usePhaseSaid(document.file, current);
  return (
    <div role="region" aria-label="Phase" data-tour="phase" className="flex h-12 items-center gap-6 border-b border-rule bg-paper-raised px-4">
      <span title={document.file} className="min-w-0 flex-1 truncate font-semibold">
        {document.file}
      </span>
      <ol aria-label={`Phase of ${document.file}`} className="flex min-w-130 flex-none items-center justify-end gap-2.5 text-sm whitespace-nowrap">
        {steps.map((step, index) => (
          <li key={step.label} aria-current={step.state === "current" ? "step" : undefined} className="flex min-w-0 items-center gap-2.5">
            {index > 0 && <StepLine reached={step.state === "done" || step.state === "current"} />}
            <StepMark step={step} number={index + 1} />
            <span className={step.state === "current" ? "font-semibold text-ink" : "text-ink-muted"}>{step.label}</span>
            <span className="sr-only">, {stateWords[step.state]}</span>
            {step.state === "current" && step.detail !== undefined && (
              <span className="truncate text-ink-muted">
                <span aria-hidden="true">· </span>
                {step.detail}
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="flex min-w-max flex-1 items-center gap-2">{children}</div>
      <p aria-live="polite" data-phase-said="" className="sr-only">
        {said}
      </p>
    </div>
  );
}
