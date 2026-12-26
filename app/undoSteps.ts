import { flushSync } from "react-dom";
import type { EditStep, ProposalStep, ReviewStep, UndoStep } from "../engine/api/state";
import { plural } from "./marks";
import { numberedPlaces } from "./foundPlaces";
import { showFindingPlace, showMark } from "./pageGeometry";
import type { OpenReview } from "./useFindings";
import type { MarkFocus } from "./useMarks";
import type { PanelTabs } from "./usePanelTab";

/** A step with words: every one but a run's Accept, whose undo asks first. */
export type NamedStep = EditStep | ProposalStep | ReviewStep;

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
    case "ticked":
      return `tick ${what}`;
    case "unticked":
      return `untick ${what}`;
    case "reach":
      return step.reach === "every" ? `spread ${what}` : `stop spreading ${what}`;
  }
}

/** "hide Dana Whitlock", "keep Dana Whitlock visible", "hide 3 values". */
function proposalText({ answer, values, text }: ProposalStep): string {
  const what = values > 1 ? plural(values, "value") : (text ?? "a part of an image");
  return answer === "hide" ? `hide ${what}` : `keep ${what} visible`;
}

function reviewText(step: ReviewStep): string {
  switch (step.change) {
    case "ticked":
      return `tick ${step.text}`;
    case "unticked":
      return `untick ${step.text}`;
    case "placesTicked":
      return step.places > 1 ? `tick ${plural(step.places, "place")} of ${step.text}` : `tick a place of ${step.text}`;
    case "placesUnticked":
      return step.places > 1 ? `untick ${plural(step.places, "place")} of ${step.text}` : `untick a place of ${step.text}`;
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
export function stepText(step: NamedStep): string {
  if (step.kind === "edit") return editText(step);
  return step.kind === "proposal" ? proposalText(step) : reviewText(step);
}

/** What a screen reader is told once a step is undone, or redone. */
export const steppedText = (step: NamedStep, direction: "undo" | "redo") => `${direction === "undo" ? "Undone" : "Redone"}: ${stepText(step)}`;

/** What shows a step: the review and its rows, what selects a mark, and what then brings the selected one's tab forward. */
interface Shows {
  readonly review: OpenReview | undefined;
  readonly select: MarkFocus["select"];
  readonly showSelected: PanelTabs["showSelected"];
}

/**
 * Selects the row an undone or redone step changed at its first place, as a click on the page
 * does: its tab comes forward, its group opens, it comes into view and so does the place on the
 * pages. A step of every row selects none. An undone merge selects its first part, and a redone
 * one the merged row, each of which may be a row only once the step has landed.
 */
function showReviewStep(step: ReviewStep, direction: "undo" | "redo", { review, showSelected }: Shows) {
  if (!("key" in step) || review === undefined) return;
  review.clearPicks();
  showSelected();
  // A merge changes its rows' places, which the review before the step does not know: the place selected brings itself into view.
  if (step.change === "merged") {
    review.show(direction === "undo" ? step.first : step.key, 0);
    return;
  }
  review.show(step.key, 0);
  const finding = review.findings.find(({ key }) => key === step.key);
  const [first] = finding === undefined ? [] : numberedPlaces(finding);
  if (first !== undefined) showFindingPlace(step.key, first.number, first.span.page);
}

/**
 * Brings the place of an undone or redone step on marks into view, and selects the mark there, whose
 * tab comes forward, or none if the step took it away. Call it before the pages are drawn again: a mark taken away is
 * still on its page until then, and one brought back is only after.
 */
function showEditStep({ change, mark }: EditStep, direction: "undo" | "redo", { select, showSelected }: Shows) {
  // A place ticked or unticked, or a row's reach, leaves the row listed.
  const gone = (change === "marked" && direction === "undo") || (change === "removed" && direction === "redo");
  if (gone) select(undefined);
  else {
    flushSync(() => {
      select(mark);
      showSelected();
    });
  }
  showMark(mark);
}

/** Shows what an undone or redone step changed, on the pages and in the panel; focus stays where it was, unless its panel is now behind. */
export function showStepped(step: NamedStep, direction: "undo" | "redo", shows: Shows) {
  if (step.kind === "edit") showEditStep(step, direction, shows);
  else if (step.kind === "review") showReviewStep(step, direction, shows);
  // An answer of Hide, redone, selects the first mark it made; undone, or Keep visible, selects none.
  else if (step.mark !== undefined && direction === "redo") showEditStep({ kind: "edit", change: "marked", marks: 1, mark: step.mark }, direction, shows);
  else shows.select(undefined);
}
