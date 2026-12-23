import { useState } from "react";
import type { DocumentId } from "../engine/model/project";

export type PanelTab = "findings" | "marks";

export interface PanelTabs {
  readonly front: PanelTab;
  readonly show: (tab: PanelTab) => void;
  /** Shows the tab of the mark or finding selected once this is drawn; the tab stays if none is. */
  readonly showSelected: () => void;
}

/**
 * Which tab of the side panel is in front on `document`, the one that shows its findings panel now;
 * undefined while none does. Findings is, each time that panel appears and each time the user comes
 * back to the document (docs/designs/mark-during-review.md, section 5). `selected`: the tab whose
 * list holds the mark or finding selected, if one is.
 */
export function usePanelTab(document: DocumentId | undefined, selected: PanelTab | undefined): PanelTabs {
  // `asked`: showSelected was called, and which tab that is shows only now, with the state it was called on.
  const [chosen, setChosen] = useState<{ readonly document: DocumentId | undefined; readonly tab: PanelTab; readonly asked: boolean }>({ document, tab: "findings", asked: false });
  if (chosen.document !== document) setChosen({ document, tab: "findings", asked: false });
  else if (chosen.asked) setChosen({ document, tab: selected ?? chosen.tab, asked: false });
  return {
    front: chosen.tab,
    show: (tab) => setChosen({ document, tab, asked: false }),
    showSelected: () => setChosen((was) => ({ ...was, asked: true })),
  };
}
