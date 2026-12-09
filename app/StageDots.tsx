import type { DocumentDetection } from "../engine/api/state";
import { stages, type Stage } from "../engine/model/detection";
import { noticeLine } from "./RunNotices";

/** How the user ended a stage's review in the panel. */
export type Ended = "accepted" | "closed";

/**
 * A stage's dot in the findings panel (docs/designs/model-stage.md, Technical Plan, section 13):
 * hollow while the stage waits or runs, filled while its review is open, a tick once the review
 * was accepted or closed, a dash when it ended with nothing to review. `name` is what is read
 * out; `beside` the page or the count shown next to it.
 */
export interface Dot {
  readonly stage: Stage;
  readonly look: "hollow" | "filled" | "tick" | "dash";
  readonly name: string;
  readonly beside?: string;
}

export const stageNames: Readonly<Record<Stage, string>> = { patterns: "Pattern findings", model: "Model findings" };

/** What the stage running is doing, as its dot says it. */
function runningText(stage: Stage, page: number, pages: number): string {
  if (stage === "patterns") return `searching page ${page} of ${pages}`;
  return page === 0 ? "starting" : `reading page ${page} of ${pages}`;
}

/** `stage`'s dot on a document with `here`, whose review the user ended in this panel as `ended`. */
export function dotOf(stage: Stage, here: DocumentDetection, ended: Ended | undefined): Dot {
  const name = (text: string) => `${stageNames[stage]}: ${text}`;
  const review = here.reviews[stage];
  if (review !== undefined) return { stage, look: "filled", name: name(`${review.findings.length} to review`), beside: String(review.findings.length) };
  const { run } = here;
  if (run.state === "running" && run.stage === stage) {
    return { stage, look: "hollow", name: name(runningText(stage, run.page, run.pages)), ...(run.page > 0 && { beside: `page ${run.page} of ${run.pages}` }) };
  }
  if (run.state === "running" && stages.indexOf(stage) > stages.indexOf(run.stage)) return { stage, look: "hollow", name: name("waiting") };
  if (ended !== undefined) return { stage, look: "tick", name: name(ended) };
  // A stage that read every page and found nothing is "nothing found"; any other notice is named by what it says.
  const notice = here.notices[stage];
  const said = notice === undefined || (notice.kind === "nothing-found" && notice.notSearched.length === 0) ? undefined : noticeLine(stage, notice)?.text;
  return { stage, look: "dash", name: name(said ?? "nothing found") };
}

/** The dot's shape: what it says without colour. */
function DotShape({ look, current }: { readonly look: Dot["look"]; readonly current: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {current && <circle cx="10" cy="10" r="9" strokeWidth="1.25" />}
      <circle cx="10" cy="10" r="5.5" {...(look === "filled" && { fill: "currentColor" })} />
      {look === "tick" && <path d="m7.5 10 1.75 1.75 3.25-3.5" />}
      {look === "dash" && <path d="M7.5 10h5" />}
    </svg>
  );
}

/** The findings panel's dots, one per stage it shows, each a button that brings its stage to the front. */
export function StageDots({ dots, front, onFront }: { readonly dots: readonly Dot[]; readonly front: Stage; readonly onFront: (stage: Stage) => void }) {
  return (
    <div role="group" aria-label="Stages" className="flex shrink-0 items-center justify-center gap-3 border-t border-rule px-4 py-2">
      {dots.map((dot) => {
        const current = dot.stage === front;
        return (
          <button
            key={dot.stage}
            type="button"
            aria-label={dot.name}
            aria-current={current ? "true" : undefined}
            title={dot.name}
            onClick={() => onFront(dot.stage)}
            className={`flex min-h-6 min-w-6 items-center justify-center gap-1 rounded-full px-1 text-xs hover:bg-paper-sunk ${current ? "text-ink" : "text-ink-muted"}`}
          >
            <DotShape look={dot.look} current={current} />
            {dot.beside !== undefined && <span>{dot.beside}</span>}
          </button>
        );
      })}
    </div>
  );
}
