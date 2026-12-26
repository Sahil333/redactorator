import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

interface RemoveDocumentDialogProps {
  /** The document's file name. */
  readonly file: string;
  /** How many versions it has, which go with it (docs/designs/phased-workbench.md, section 8). */
  readonly versions: number;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}

/** Asks before a document is removed from the project, which cannot be undone (docs/designs/ocr-and-images.md, section 16). */
export function RemoveDocumentDialog({ file, versions, onRemove, onCancel }: RemoveDocumentDialogProps) {
  return (
    <AskDialog title={`Remove ${file} from this project?`} action="Remove" tone="delete" onAgree={onRemove} onCancel={onCancel}>
      <p>{versions === 0 ? "Its marks go with it. This cannot be undone." : `Its marks and its ${plural(versions, "version")} are deleted for good.`}</p>
    </AskDialog>
  );
}
