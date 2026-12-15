import { AskDialog } from "./AskDialog";

interface RemoveDocumentDialogProps {
  /** The document's file name. */
  readonly file: string;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}

/** Asks before a document is removed from the project, which cannot be undone (docs/designs/ocr-and-images.md, section 16). */
export function RemoveDocumentDialog({ file, onRemove, onCancel }: RemoveDocumentDialogProps) {
  return (
    <AskDialog title={`Remove ${file} from this project?`} action="Remove" onAgree={onRemove} onCancel={onCancel}>
      <p>Its marks go with it. This cannot be undone.</p>
    </AskDialog>
  );
}
