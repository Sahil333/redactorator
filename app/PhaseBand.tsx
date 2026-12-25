import { useState, type ReactNode } from "react";
import type { DocumentDetection, DocumentProposals, SessionState } from "../engine/api/state";
import type { Tab } from "./useTabs";
import { itemKey } from "../engine/model/marks";
import { phaseOf, type ProjectDocument } from "../engine/model/project";
import { nextNumber } from "../engine/model/versions";
import { plural } from "./marks";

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

/** What the document's band knows of it beyond its record: its run of Auto, its proposals, and how many of its marks are lost. */
export interface BandFacts {
  readonly detection: DocumentDetection | undefined;
  readonly proposals: DocumentProposals | undefined;
  readonly lost: number;
}

const findingsOf = (detection: DocumentDetection | undefined) => Object.values(detection?.reviews ?? {}).reduce((sum, review) => sum + review.findings.length, 0);

/** The words beside In review: what holds the document there, or which version its draft is. */
function reviewDetail(document: ProjectDocument, { detection, proposals, lost }: BandFacts): string {
  const run = detection?.run;
  if (run?.state === "running") return `Auto: page ${run.page} of ${run.pages}`;
  const findings = findingsOf(detection);
  if (findings > 0) return `${plural(findings, "finding")} to accept or close`;
  if (proposals?.search === "searching") return "Checking";
  if (proposals?.search === "failed") return "Couldn't check";
  const asking = proposals?.values.filter(({ hideOnly }) => !hideOnly).length ?? 0;
  if (asking > 0) return `${asking} to answer`;
  if (lost > 0) return plural(lost, "lost place");
  if (document.draft?.from !== undefined) return `Draft of version ${nextNumber(document)}`;
  const values = new Set(document.marks.map(itemKey)).size;
  return values === 0 ? "Nothing listed" : plural(values, "value");
}

/**
 * The three steps of the document (docs/designs/phased-workbench.md, section 2, and the owner's
 * band of 25 December 2026): Auto, current until a run, a skip or a first mark; In review, with a
 * draft; Approved, with a version and no draft. A first run shows on Auto, with its page. A draft
 * no run has touched says "Marked by hand" on its Auto step.
 */
function stepsOf(document: ProjectDocument, facts: BandFacts): readonly [Step, Step, Step] {
  const phase = phaseOf(document);
  const firstRun = facts.detection?.run.state === "running" && neverApproved(document) && (document.draft?.runs.length ?? 0) === 0;
  const review: Step = firstRun || phase === "auto" ? { label: "In review", state: "later" } : phase === "review" ? { label: "In review", state: "current", detail: reviewDetail(document, facts) } : { label: "In review", state: "done" };
  return [autoStep(document, facts, firstRun), review, approvedStep(document, facts)];
}

/** Whether the document has no version and its draft is a first one. */
const neverApproved = (document: ProjectDocument) => document.versions.length === 0 && document.draft?.from === undefined;

/** Whether Auto has worked on the document: a run in its draft or an earlier version, or findings or notices from one. */
const autoRan = (document: ProjectDocument, { detection }: BandFacts) =>
  (document.draft?.runs.length ?? 0) > 0 || !neverApproved(document) || findingsOf(detection) > 0 || Object.keys(detection?.notices ?? {}).length > 0;

/** The Auto step: a first run with its page, not run yet, done, or skipped for marks made by hand. */
function autoStep(document: ProjectDocument, facts: BandFacts, firstRun: boolean): Step {
  const run = facts.detection?.run;
  if (firstRun && run?.state === "running") return { label: "Auto", state: "current", detail: `Page ${run.page} of ${run.pages}` };
  if (phaseOf(document) === "auto") return { label: "Auto", state: "current", detail: "Not run yet" };
  return autoRan(document, facts) ? { label: "Auto", state: "done" } : { label: "Marked by hand", state: "skipped" };
}

/** The Approved step: current with a version and no draft, saying how many values wait to be checked, or the version. */
function approvedStep(document: ProjectDocument, { proposals }: BandFacts): Step {
  const last = document.versions.at(-1);
  if (phaseOf(document) !== "approved" || last === undefined) return { label: "Approved", state: "later" };
  const asking = proposals?.values.length ?? 0;
  return { label: "Approved", state: "current", detail: asking > 0 ? `${asking} to check` : `Version ${last.number}` };
}

/** The line into a step: thick, and in the done colour once the step is reached, so the colour moves along as the steps do. */
function StepLine({ reached }: { readonly reached: boolean }) {
  return <span aria-hidden="true" data-reached={reached || undefined} className={`h-[3px] w-10 shrink-0 rounded-full transition-colors duration-300 motion-reduce:transition-none ${reached ? "bg-pass" : "bg-rule"}`} />;
}

/** Two arrows chasing each other round, as values swap for their stand-ins (owner, 25 December 2026). */
const swapIcon = "M4.5 8.5a5.5 5.5 0 0 1 9.6-3.2 M14.5 2.8v2.9h-2.9 M15.5 11.5a5.5 5.5 0 0 1-9.6 3.2 M5.5 17.2v-2.9h2.9";
/** A reply arrow, for a restored reply. */
const replyIcon = "M8 5 3.5 9.5 8 14 M3.5 9.5H12a4.5 4.5 0 0 1 4.5 4.5v1";

/**
 * The band's line while a tab that is not a document's is in front (owner, 25 December 2026): the
 * tab's own name and what it holds, at the band's height, so nothing below moves.
 */
export function TabLine({ tab, standIns }: { readonly tab: Exclude<Tab, { readonly kind: "document" }>; readonly standIns: SessionState["standIns"] }) {
  const [icon, name, detail] =
    tab.kind === "stand-ins"
      ? [swapIcon, "Stand-ins", standIns === "unreadable" ? "Can't be read" : plural(standIns.length, "value")]
      : [replyIcon, "Restore", tab.name];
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

/** A step's mark: a tick when done, and on Approved when current; a dash when skipped; else its number. */
function StepMark({ step, number }: { readonly step: Step; readonly number: number }) {
  const ticked = step.state === "done" || (step.state === "current" && number === 3);
  const tone =
    step.state === "current"
      ? number === 3
        ? "border-pass bg-pass text-paper"
        : "border-ink bg-ink text-paper"
      : step.state === "done"
        ? "border-pass text-pass"
        : step.state === "skipped"
          ? "border-dashed border-ink-muted text-ink-muted"
          : "border-field text-ink-muted";
  return (
    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border text-[11px] leading-none ${tone}`}>
      {ticked ? (
        <svg viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[2.2] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={tick} />
        </svg>
      ) : step.state === "skipped" ? (
        "–"
      ) : (
        number
      )}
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
 * The band under the top bar: the open document's name, its three steps in one line, and at its
 * end the phase's main button with what goes beside it (`children`). The steps are not buttons;
 * each change of the current step is announced.
 */
export function PhaseBand({ document, facts, children }: { readonly document: ProjectDocument; readonly facts: BandFacts; readonly children: ReactNode }) {
  const steps = stepsOf(document, facts);
  const current = steps.find(({ state }) => state === "current");
  const said = usePhaseSaid(document.file, current);
  return (
    <div role="region" aria-label="Phase" data-tour="phase" className="flex h-12 items-center gap-4 border-b border-rule bg-paper-raised px-4">
      <span title={document.file} className="w-48 min-w-0 shrink truncate font-semibold">
        {document.file}
      </span>
      <ol aria-label={`Phase of ${document.file}`} className="flex min-w-0 flex-1 items-center justify-center gap-2.5 text-sm">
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
      <div className="flex shrink-0 items-center gap-2">{children}</div>
      <p aria-live="polite" data-phase-said="" className="sr-only">
        {said}
      </p>
    </div>
  );
}
