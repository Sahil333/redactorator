import type { DocumentDetection } from "../engine/api/state";
import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface UndoFindingsDialogProps {
  /** Each stage the undo step holds: how many values its Accept marked, and in how many marks. */
  readonly stages: Extract<DocumentDetection["nextUndo"], { kind: "findings" }>["stages"];
  readonly onUndo: () => void;
  readonly onCancel: () => void;
}

/** Asks before one undo removes every mark a run's Accepts made, with the counts summed over the stages the step holds (owner, 11 December 2026). */
export function UndoFindingsDialog({ stages: held, onUndo, onCancel }: UndoFindingsDialogProps) {
  const counts = Object.values(held);
  const marks = counts.reduce((sum, each) => sum + each.marks, 0);
  const values = counts.reduce((sum, each) => sum + each.values, 0);
  return (
    <AskDialog title="Undo Auto's marks?" action="Remove marks" onAgree={onUndo} onCancel={onCancel}>
      <p>{`${plural(marks, "mark")} for ${plural(values, "value")}.`}</p>
    </AskDialog>
  );
}
