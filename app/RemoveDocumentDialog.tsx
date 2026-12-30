import type { WaitingFile } from "../engine/api/state";
import type { ProjectDocument } from "../engine/model/project";
import { AskDialog } from "./AskDialog";
import { plural } from "./marks";

/** What Remove in the documents list was pressed on: a document, or a file that is not one yet. */
export type Removing = { readonly document: ProjectDocument } | { readonly waiting: WaitingFile };

interface RemoveDocumentDialogProps {
  readonly removing: Removing;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}

/** What goes for good: a document's marks, with its versions (docs/designs/phased-workbench.md, section 8), or a waiting file's copy. */
function consequence(removing: Removing): string {
  if ("waiting" in removing) return "The project's copy is deleted. Your own file stays where it is.";
  const versions = removing.document.versions.length;
  return versions === 0 ? "Its marks go with it. This cannot be undone." : `Its marks and its ${plural(versions, "version")} are deleted for good.`;
}

/** Asks before a file is removed from the project, which cannot be undone (docs/designs/ocr-and-images.md, section 16). */
export function RemoveDocumentDialog({ removing, onRemove, onCancel }: RemoveDocumentDialogProps) {
  const { file } = "waiting" in removing ? removing.waiting : removing.document;
  return (
    <AskDialog title={`Remove ${file} from this project?`} action="Remove" tone="delete" onAgree={onRemove} onCancel={onCancel}>
      <p>{consequence(removing)}</p>
    </AskDialog>
  );
}
