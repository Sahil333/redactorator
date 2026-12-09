import type { RunNotice, StageReview } from "../engine/api/state";
import { errorText } from "./errors";

/** How a run ended, and the pages it did not search. */
type RunEnd = Pick<StageReview, "ended" | "notSearched">;

/**
 * "Stopped. Pages 12 to 100 were not searched." or, for a run a failure ended, "The run ended
 * early because of an error. Pages 12 to 100 were not searched."; nothing when every page was searched.
 */
function notSearchedLine({ ended, notSearched }: RunEnd): string | undefined {
  const [first] = notSearched;
  const last = notSearched.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const how = ended === "failed" ? "The run ended early because of an error." : "Stopped.";
  return `${how} Pages ${first + 1} to ${last + 1} were not searched.`;
}

/** The open document's line about its last run, from its notice, while no findings review shows its own: what it says, and whether it reports success. */
export function runLine(review: StageReview | undefined, notice: RunNotice | undefined): { readonly text: string; readonly tone: "success" | "info" | "failure" } | undefined {
  if (review !== undefined) return undefined;
  switch (notice?.kind) {
    case "nothing-found": {
      const notSearched = notSearchedLine(notice);
      if (notSearched === undefined) return { text: "Auto mode found nothing new in this document.", tone: "success" };
      return { text: notSearched, tone: notice.ended === "failed" ? "failure" : "info" };
    }
    case "run-failed": {
      const text = errorText({ code: notice.code });
      return text === undefined ? undefined : { text, tone: "failure" };
    }
    default:
      return undefined;
  }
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

/** The findings panel's warning about the pages a run that ended early did not reach: yellow when it was stopped, red when an error ended it. */
export function NotSearched({ run }: { readonly run: RunEnd }) {
  const line = notSearchedLine(run);
  if (line === undefined) return null;
  const tone = run.ended === "failed" ? "border-mark/40 bg-fail-wash text-mark" : "border-warn/40 bg-warn-wash text-warn";
  return (
    <p className={`mx-4 mb-2 flex gap-2 rounded-md border px-3 py-2 ${tone}`}>
      <WarningIcon />
      {line}
    </p>
  );
}
