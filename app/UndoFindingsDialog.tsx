import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface UndoFindingsDialogProps {
  /** How many values the run's Accept marked, and in how many marks. */
  readonly values: number;
  readonly marks: number;
  readonly onUndo: () => void;
  readonly onCancel: () => void;
}

/**
 * Asks before one undo removes every mark and visible place a run's Accept made, with its counts
 * (owner, 11 December 2026); for an Accept that made only visible places, without them.
 */
export function UndoFindingsDialog({ values, marks, onUndo, onCancel }: UndoFindingsDialogProps) {
  if (marks === 0) {
    return (
      <AskDialog title="Undo Accept?" action="Undo" onAgree={onUndo} onCancel={onCancel}>
        <p>The findings do not come back.</p>
      </AskDialog>
    );
  }
  return (
    <AskDialog title="Undo Auto's marks?" action="Remove marks" onAgree={onUndo} onCancel={onCancel}>
      <p>{`${plural(marks, "mark")} for ${plural(values, "value")}. The findings do not come back.`}</p>
    </AskDialog>
  );
}
