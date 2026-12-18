import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface ConfirmFindingsDialogProps {
  readonly ticked: number;
  readonly all: number;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** What stays in the file once the findings review is accepted: the unticked findings, or every one when none is ticked. */
function staysText(ticked: number, all: number): string | undefined {
  const again = (count: number) => `in the file. A later run in this document offers ${count === 1 ? "it" : "them"} again, unticked.`;
  if (ticked === 0) return all === 1 ? `The finding stays ${again(1)}` : `All ${all} findings stay ${again(all)}`;
  const unticked = all - ticked;
  return unticked === 0 ? undefined : `${plural(unticked, "unticked finding")} ${unticked === 1 ? "stays" : "stay"} ${again(unticked)}`;
}

/** Asks before a findings review's ticked findings are marked and its unticked ones rejected: offered again later, unticked. */
export function ConfirmFindingsDialog({ ticked, all, onConfirm, onCancel }: ConfirmFindingsDialogProps) {
  const stays = staysText(ticked, all);
  return (
    <AskDialog title={ticked === 0 ? "Accept with nothing ticked?" : `Accept ${plural(ticked, "finding")}?`} action="Accept" onAgree={onConfirm} onCancel={onCancel}>
      {stays !== undefined && <p>{stays}</p>}
    </AskDialog>
  );
}
