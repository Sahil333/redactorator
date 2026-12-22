import { flushSync } from "react-dom";
import type { EditStep, ReviewStep, UndoStep } from "../engine/api/state";
import { plural } from "./marks";
import { showFindingPlace, showMark } from "./pageGeometry";
import type { OpenReview } from "./useFindings";
import type { MarkFocus } from "./useMarks";

/** A step with words: every one but a run's Accept, whose undo asks first. */
export type NamedStep = EditStep | ReviewStep;

export const namedStepOf = (step: UndoStep | undefined): NamedStep | undefined => (step?.kind === "findings" ? undefined : step);

function editText(step: EditStep): string {
  const what = step.text ?? "a box";
  switch (step.change) {
    case "marked":
      return step.marks > 1 ? `mark ${plural(step.marks, "place")}` : `mark ${what}`;
    case "removed":
      return `remove ${what}`;
    case "type":
      return `type of ${what}`;
    case "keptHere":
      return `Don't hide ${what} here`;
  }
}

function reviewText(step: ReviewStep): string {
  switch (step.change) {
    case "ticked":
      return `tick ${step.text}`;
    case "unticked":
      return `untick ${step.text}`;
    case "type":
      return `type of ${step.text}`;
    case "edges":
      return `edges of ${step.text}`;
    case "merged":
      return `merge of ${step.text}`;
    case "allTicked":
      return "tick all";
    case "allUnticked":
      return "untick all";
  }
}

/**
 * What a step did, as the Undo and Redo buttons and the announcement after each say it
 * (docs/designs/mark-during-review.md, section 3; docs/designs/review-undo.md): "mark Jane Roe",
 * "untick 7788 2211", "tick all".
 */
export const stepText = (step: NamedStep): string => (step.kind === "edit" ? editText(step) : reviewText(step));

/** What a screen reader is told once a step is undone, or redone. */
export const steppedText = (step: NamedStep, direction: "undo" | "redo") => `${direction === "undo" ? "Undone" : "Redone"}: ${stepText(step)}`;

/**
 * Selects the row an undone or redone step changed at its first place, as a click on the page
 * does: its group opens, it comes into view and so does the place on the pages. Focus stays where
 * it was. A step of every row selects none. An undone merge selects its first part, and a redone
 * one the merged row, each of which may be a row only once the step has landed.
 */
function showReviewStep(step: ReviewStep, direction: "undo" | "redo", review: OpenReview | undefined) {
  if (!("key" in step) || review === undefined) return;
  review.clearPicks();
  // A merge changes its rows' places, which the review before the step does not know: the place selected brings itself into view.
  if (step.change === "merged") {
    review.show(direction === "undo" ? step.first : step.key, 0);
    return;
  }
  review.show(step.key, 0);
  const place = review.findings.find((finding) => finding.key === step.key)?.places[0];
  if (place !== undefined) showFindingPlace(step.key, 0, place.page);
}

/**
 * Brings the place of an undone or redone step on marks into view, and selects the mark there, or
 * none if the step took it away. Call it before the pages are drawn again: a mark taken away is
 * still on its page until then, and one brought back is only after.
 */
function showEditStep({ change, mark }: EditStep, direction: "undo" | "redo", select: MarkFocus["select"]) {
  const gone = change !== "type" && (change === "marked") === (direction === "undo");
  if (gone) select(undefined);
  else flushSync(() => select(mark));
  showMark(mark);
}

/** Shows what an undone or redone step changed, on the pages and in the panel; focus stays where it was. */
export function showStepped(step: NamedStep, direction: "undo" | "redo", { review, select }: { readonly review: OpenReview | undefined; readonly select: MarkFocus["select"] }) {
  if (step.kind === "edit") showEditStep(step, direction, select);
  else showReviewStep(step, direction, review);
}
