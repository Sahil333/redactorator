import type { DocumentDetection } from "../engine/api/state";
import { stages } from "../engine/model/detection";
import { AskDialog } from "./AskDialog";
import { plural } from "./marks";
import { stageNames } from "./StageDots";

interface UndoFindingsDialogProps {
  /** Each stage the undo step holds: how many values its Accept marked, and in how many marks. */
  readonly stages: Extract<DocumentDetection["nextUndo"], { kind: "findings" }>["stages"];
  readonly onUndo: () => void;
  readonly onCancel: () => void;
}

/** Asks before one undo removes every mark a run's Accepts made, with the counts of each stage the step holds. */
export function UndoFindingsDialog({ stages: held, onUndo, onCancel }: UndoFindingsDialogProps) {
  return (
    <AskDialog title="Undo Auto's marks?" action="Remove marks" onAgree={onUndo} onCancel={onCancel}>
      {stages.map((stage) => {
        const counts = held[stage];
        return counts && <p key={stage}>{`${stageNames[stage]}: ${plural(counts.marks, "mark")} for ${plural(counts.values, "value")}.`}</p>;
      })}
    </AskDialog>
  );
}
