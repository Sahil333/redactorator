import type { RunNotice, StageReview } from "../engine/api/state";
import type { PartsRead, RunRecord, Stage } from "../engine/model/detection";
import type { ErrorCode } from "../engine/api/errors";
import type { DroppedReason } from "../engine/model/findings";
import { errorText, withoutTheModel } from "./errors";

/** How a stage ended, the pages it did not search, and how much of a text the model read. */
interface RunEnd extends Pick<StageReview, "notSearched" | "parts"> {
  readonly ended: RunRecord["ended"];
}

/** A line about a stage's run: what it says, and whether it reports success. */
export type Line = { readonly text: string; readonly tone: "success" | "info" | "failure" };

/** Why a review was dropped (docs/designs/model-stage.md, P4). */
const droppedSentences: Readonly<Record<Exclude<DroppedReason, "interrupted"> | "unreadable", string>> = {
  "reader-changed":
    "The findings of this document were dropped, because an update changed how the app reads documents. Your unticks and edits were not kept. Run Auto mode to find them again.",
  "text-changed": "The findings of this document were dropped, because its text changed. Run Auto mode to find them again.",
  unreadable: "The findings of this document were dropped, because they can't be read. Run Auto mode to find them again.",
};

/** Why a review was dropped, or that the model stage was cut off before it read a page, or any of a text when `isText`. */
export function droppedText(reason: DroppedReason | "unreadable", isText: boolean): string {
  if (reason !== "interrupted") return droppedSentences[reason];
  return `The model stopped before it read ${isText ? "any of the text" : "a page"}. If this happens each time, this computer may not have enough free memory for it. ${withoutTheModel}`;
}

/** The model stage's sentence for a stage that read no page because of `code`. */
function modelFailedText(code: ErrorCode): string {
  if (code === "model-missing" || code === "model-damaged") return "The stored model was incomplete or damaged, so the model did not run. If pieces have to be downloaded again, Run Auto shows it.";
  return `The model could not be used on this computer. ${withoutTheModel}`;
}

/** What a stage is doing in a text it reads: "reading part 12 of 59", or "reading the text" while it is read whole. */
export const readingText = (parts: PartsRead | undefined): string => (parts === undefined ? "reading the text" : `reading part ${parts.read + 1} of ${parts.of}`);

/** The same as `notSearchedLine` for a text, which has no pages to name: "The model read 12 of 59 parts of the text." */
function textNotReadLine(stage: Stage, ended: RunEnd["ended"], parts: PartsRead | undefined): string {
  if (stage === "patterns") return ended === "failed" ? "The run ended early because of an error. The text was not searched." : "Stopped. The text was not searched.";
  if (parts === undefined || parts.read === 0) return "The model did not read the text.";
  return ended === "failed" ? `The model stopped at part ${parts.read + 1} of ${parts.of} and did not read the rest.` : `The model read ${parts.read} of ${parts.of} parts of the text.`;
}

/**
 * The pattern stage's "Stopped. Pages 12 to 100 were not searched." or, for a run a failure
 * ended, "The run ended early because of an error. Pages 12 to 100 were not searched."; the model
 * stage's "The model did not read pages 12 to 30." or "The model stopped at page 12 and did not
 * read pages 12 to 30."; nothing when every page was read.
 */
function notSearchedLine(stage: Stage, { ended, notSearched, parts }: RunEnd, isText: boolean): string | undefined {
  const [first] = notSearched;
  const last = notSearched.at(-1);
  if (first === undefined || last === undefined) return undefined;
  if (isText) return textNotReadLine(stage, ended, parts);
  if (stage === "model") {
    const pages = first === last ? `page ${last + 1}` : `pages ${first + 1} to ${last + 1}`;
    return ended === "failed" ? `The model stopped at page ${first + 1} and did not read ${pages}.` : `The model did not read ${pages}.`;
  }
  const how = ended === "failed" ? "The run ended early because of an error." : "Stopped.";
  return `${how} Pages ${first + 1} to ${last + 1} were not searched.`;
}

/** A stage's line about its last run, from its notice: what it says, and whether it reports success. */
function noticeLine(stage: Stage, notice: RunNotice, isText: boolean): Line | undefined {
  switch (notice.kind) {
    case "nothing-found": {
      const notSearched = notSearchedLine(stage, notice, isText);
      const nothing = stage === "model" ? "The model found nothing more." : "Auto mode found nothing new in this document.";
      if (notSearched === undefined) return { text: nothing, tone: "success" };
      return { text: notSearched, tone: notice.ended === "failed" ? "failure" : "info" };
    }
    case "run-failed": {
      const text = stage === "model" ? modelFailedText(notice.code) : errorText({ code: notice.code });
      return text === undefined ? undefined : { text, tone: "failure" };
    }
    case "dropped":
      return { text: droppedText(notice.reason, isText), tone: "info" };
  }
}

/** The open document's line about a stage's last run, from its notice, while that stage shows no findings review; a dropped review's notice has a message of its own. */
export function runLine(stage: Stage, review: StageReview | undefined, notice: RunNotice | undefined, isText: boolean): Line | undefined {
  if (review !== undefined || notice === undefined || notice.kind === "dropped") return undefined;
  return noticeLine(stage, notice, isText);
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

/** The line about the pages a stage that ended early did not reach, while its review is open: nothing while the stage still reads. */
export function reviewLine(stage: Stage, { ended, ...reach }: Pick<StageReview, "ended" | "notSearched" | "parts">, isText: boolean): Line | undefined {
  const text = ended === undefined ? undefined : notSearchedLine(stage, { ended, ...reach }, isText);
  return text === undefined ? undefined : { text, tone: ended === "failed" ? "failure" : "info" };
}

/**
 * A stage's warning in its section of the list: the pages it did not reach, or that it could not be
 * used. Yellow, or red when an error ended the stage.
 */
export function PanelNotice({ line }: { readonly line: Line }) {
  const tone = line.tone === "failure" ? "border-mark/40 bg-fail-wash text-mark" : "border-warn/40 bg-warn-wash text-warn";
  return (
    <p className={`mx-4 mb-2 flex gap-2 rounded-md border px-3 py-2 ${tone}`}>
      <WarningIcon />
      {line.text}
    </p>
  );
}
