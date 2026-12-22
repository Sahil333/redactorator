import { useState } from "react";
import type { DocumentId } from "../engine/model/project";

export type PanelTab = "findings" | "marks";

export interface PanelTabs {
  /** The tab in front. */
  readonly front: PanelTab;
  readonly show: (tab: PanelTab) => void;
}

/**
 * Which tab of the side panel is in front on `document`, the one that shows its findings panel now;
 * undefined while none does. Findings is, each time that panel appears and each time the user comes
 * back to the document (docs/designs/mark-during-review.md, section 5).
 */
export function usePanelTab(document: DocumentId | undefined): PanelTabs {
  const [chosen, setChosen] = useState<{ readonly document: DocumentId | undefined; readonly tab: PanelTab }>({ document, tab: "findings" });
  if (chosen.document !== document) setChosen({ document, tab: "findings" });
  return { front: chosen.tab, show: (tab) => setChosen({ document, tab }) };
}
