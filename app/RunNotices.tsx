import type { RunNotice, StageReview } from "../engine/api/state";
import type { Stage } from "../engine/model/detection";
import type { ErrorCode } from "../engine/api/errors";
import type { DroppedReason } from "../engine/model/findings";
import { errorText, withoutTheModel } from "./errors";

/** How a stage ended, and the pages it did not search. */
type RunEnd = Pick<StageReview, "ended" | "notSearched">;

type Line = { readonly text: string; readonly tone: "success" | "info" | "failure" };

/** Why a review was dropped, and the model stage's notice that it was cut off before it read a page (docs/designs/model-stage.md, P4). */
export const droppedSentences: Readonly<Record<DroppedReason, string>> = {
  "reader-changed":
    "The findings of this document were dropped, because an update changed how the app reads PDFs. Your unticks and edits were not kept. Run Auto mode to find them again.",
  "text-changed": "The findings of this document were dropped, because its text changed. Run Auto mode to find them again.",
  interrupted: `The model stopped before it read a page. If this happens each time, this computer may not have enough free memory for it. ${withoutTheModel}`,
};

/** The model stage's sentence for a stage that read no page because of `code`. */
function modelFailedText(code: ErrorCode): string {
  if (code === "model-missing" || code === "model-damaged") return "The stored model was incomplete or damaged, so the model did not run. If pieces have to be downloaded again, the Auto button shows it.";
  return `The model could not be used on this computer. ${withoutTheModel}`;
}

/**
 * The pattern stage's "Stopped. Pages 12 to 100 were not searched." or, for a run a failure
 * ended, "The run ended early because of an error. Pages 12 to 100 were not searched."; the model
 * stage's "The model did not read pages 12 to 30." or "The model stopped at page 12 and did not
 * read pages 12 to 30."; nothing when every page was read.
 */
function notSearchedLine(stage: Stage, { ended, notSearched }: RunEnd): string | undefined {
  const [first] = notSearched;
  const last = notSearched.at(-1);
  if (first === undefined || last === undefined) return undefined;
  if (stage === "model") {
    const pages = first === last ? `page ${last + 1}` : `pages ${first + 1} to ${last + 1}`;
    return ended === "failed" ? `The model stopped at page ${first + 1} and did not read ${pages}.` : `The model did not read ${pages}.`;
  }
  const how = ended === "failed" ? "The run ended early because of an error." : "Stopped.";
  return `${how} Pages ${first + 1} to ${last + 1} were not searched.`;
}

/** A stage's line about its last run, from its notice: what it says, and whether it reports success. */
export function noticeLine(stage: Stage, notice: RunNotice): Line | undefined {
  switch (notice.kind) {
    case "nothing-found": {
      const notSearched = notSearchedLine(stage, notice);
      const nothing = stage === "model" ? "The model found nothing more." : "Auto mode found nothing new in this document.";
      if (notSearched === undefined) return { text: nothing, tone: "success" };
      return { text: notSearched, tone: notice.ended === "failed" ? "failure" : "info" };
    }
    case "run-failed": {
      const text = stage === "model" ? modelFailedText(notice.code) : errorText({ code: notice.code });
      return text === undefined ? undefined : { text, tone: "failure" };
    }
    case "dropped":
      return { text: droppedSentences[notice.reason], tone: "info" };
  }
}

/** The open document's line about a stage's last run, from its notice, while that stage shows no findings review; a dropped review's notice has a message of its own. */
export function runLine(stage: Stage, review: StageReview | undefined, notice: RunNotice | undefined): Line | undefined {
  if (review !== undefined || notice === undefined || notice.kind === "dropped") return undefined;
  return noticeLine(stage, notice);
}

function WarningIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M8 2 15 14H1Z" />
      <path d="M8 6.5v3.5" />
      <path d="M8 12h.01" />
    </svg>
  );
}

/** The findings panel's warning about the pages a stage that ended early did not reach: yellow when it was stopped, red when an error ended it. */
export function NotSearched({ stage, run }: { readonly stage: Stage; readonly run: RunEnd }) {
  const line = notSearchedLine(stage, run);
  if (line === undefined) return null;
  const tone = run.ended === "failed" ? "border-mark/40 bg-fail-wash text-mark" : "border-warn/40 bg-warn-wash text-warn";
  return (
    <p className={`mx-4 mb-2 flex gap-2 rounded-md border px-3 py-2 ${tone}`}>
      <WarningIcon />
      {line}
    </p>
  );
}
