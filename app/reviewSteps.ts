import type { ReviewStep, UndoStep } from "../engine/api/state";
import { showFindingPlace } from "./pageGeometry";
import type { OpenReview } from "./useFindings";

/** The step of a findings review that `step` is, if it is one. */
export const reviewStepOf = (step: UndoStep | undefined): ReviewStep | undefined => (step?.kind === "review" ? step : undefined);

/**
 * What a step of a findings review did, as the Undo and Redo buttons and the announcement after
 * each say it (docs/designs/review-undo.md): "untick 7788 2211", "tick all".
 */
export function stepText(step: ReviewStep): string {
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

/** What a screen reader is told once a step of a findings review is undone, or redone. */
export const steppedText = (step: ReviewStep, direction: "undo" | "redo") => `${direction === "undo" ? "Undone" : "Redone"}: ${stepText(step)}`;

/**
 * Selects the row an undone or redone step changed at its first place, as a click on the page
 * does: its group opens, it comes into view and so does the place on the pages. Focus stays where
 * it was. A step of every row selects none. An undone merge selects its first part, and a redone
 * one the merged row, each of which may be a row only once the step has landed.
 */
export function showStepped(step: ReviewStep, direction: "undo" | "redo", review: OpenReview | undefined) {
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
