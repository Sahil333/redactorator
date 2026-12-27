import { useState } from "react";
import type { Edge, FindingPlace } from "../engine/model/findings";
import type { Mark } from "../engine/model/marks";
import type { DocumentId } from "../engine/model/project";

/** A finding of a document's findings review, selected at one of its places. */
export interface SelectedFinding {
  readonly kind: "finding";
  readonly document: DocumentId;
  readonly run: string;
  readonly key: string;
  readonly place: number;
  /** That place as found, as a mark can take other places out of the finding or bring them back; undefined until the finding is drawn selected. */
  readonly found: FindingPlace | undefined;
  /** Whether its first edge handle is still to take focus. */
  readonly focus: boolean;
}

/** A mark clicked on its page or stepped to from its row, or one a row was just shaped at. */
interface SelectedMark {
  readonly kind: "mark";
  readonly mark: Mark["id"];
  /** Which of its edge handles is still to take focus, if one is. */
  readonly focus?: Edge;
  /** The value to select in its place once the mark is gone, as an undo gives a place back to what Auto found. */
  readonly orFound?: string;
}

export type Selecting = ReturnType<typeof useSelected>;

/** The mark or the finding selected. One state for both, so that selecting either lets go of the other (docs/designs/mark-during-review.md, section 4). */
export function useSelected() {
  const [selected, setSelected] = useState<SelectedMark | SelectedFinding | undefined>(undefined);
  return { selected, setSelected };
}
