import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface ConfirmFindingsDialogProps {
  /** How many findings have a ticked place. */
  readonly ticked: number;
  readonly all: number;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** Asks before a findings review's ticked places are marked and its unticked ones left visible. */
export function ConfirmFindingsDialog({ ticked, all, onConfirm, onCancel }: ConfirmFindingsDialogProps) {
  const unticked = all - ticked;
  return (
    <AskDialog title={ticked === 0 ? "Accept with nothing ticked?" : `Accept ${plural(ticked, "finding")}?`} action="Accept" onAgree={onConfirm} onCancel={onCancel}>
      {unticked > 0 && <p>{`${plural(unticked, "unticked value")} ${unticked === 1 ? "stays" : "stay"} readable.`}</p>}
    </AskDialog>
  );
}
