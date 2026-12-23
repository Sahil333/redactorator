import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface CloseFindingsDialogProps {
  /** How many findings the findings review offers. */
  readonly findings: number;
  readonly onClose: () => void;
  readonly onCancel: () => void;
}

/** Asks before a findings review is closed without marking or rejecting anything. */
export function CloseFindingsDialog({ findings, onClose, onCancel }: CloseFindingsDialogProps) {
  return (
    <AskDialog title="Close without accepting?" action="Close" onAgree={onClose} onCancel={onCancel}>
      <p>
        {plural(findings, "finding")} {findings === 1 ? "stays" : "stay"} in the file. Your unticks and edits will not be kept. Marks you made by hand are kept.
      </p>
    </AskDialog>
  );
}
