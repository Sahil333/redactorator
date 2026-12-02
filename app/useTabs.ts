import { useEffect, useState } from "react";
import type { Mode } from "../engine/model/document";
import { isRecord } from "../engine/model/guards";
import type { DocumentId, ProjectDocument } from "../engine/model/project";

/**
 * A tab of the row: a document; the Stand-ins tab, pinned first while the mode is Pseudonymise; or
 * a restore result, held in memory only (docs/designs/pseudonyms-and-restore.md, section 8).
 */
export type Tab =
  | { readonly kind: "document"; readonly document: ProjectDocument }
  | { readonly kind: "stand-ins" }
  | { readonly kind: "restore"; readonly id: string; readonly name: string };

const standInsTab: Tab = { kind: "stand-ins" };

/** A tab's key in the row, unique among its tabs. */
export const tabKey = (tab: Tab): string => (tab.kind === "document" ? tab.document.id : tab.kind === "restore" ? `restore-${tab.id}` : tab.kind);

interface OpenTabs {
  readonly tabs: readonly DocumentId[];
  /** The document tab last in front, which stays open in the engine while another kind of tab is in front. */
  readonly active: DocumentId | undefined;
  /** Whether the Stand-ins tab is in front of `active`. */
  readonly standIns: boolean;
}

// Which document tabs are open is kept for this browser tab only, so a reload brings them back. It
// holds document ids, never anything from a document. No other kind of tab is kept.
const storageKey = (projectId: string) => `redactorator:tabs:${projectId}`;

/** The tabs this browser tab last had open in the project, keeping only documents it still has. */
function remembered(projectId: string, documents: readonly ProjectDocument[]): OpenTabs | undefined {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey(projectId)) ?? "null");
    if (!isRecord(stored) || !Array.isArray(stored.tabs)) return undefined;
    const known = new Map<unknown, DocumentId>(documents.map((document) => [document.id, document.id]));
    const tabs = stored.tabs.flatMap((id) => known.get(id) ?? []);
    const active = known.get(stored.active);
    // No tabs open is a choice the user made, kept like any other.
    return { tabs, active: active ?? tabs[0], standIns: false };
  } catch {
    return undefined;
  }
}

/**
 * The row of tabs and the one in front. Document tabs outlast a reload of the page; the Stand-ins
 * tab is there while `mode` is Pseudonymise, and once it goes, the document tab behind it shows.
 */
export function useTabs(projectId: string, documents: readonly ProjectDocument[], mode: Mode) {
  const [open, setOpen] = useState<OpenTabs>(() => {
    const first = documents[0]?.id;
    return remembered(projectId, documents) ?? { tabs: first === undefined ? [] : [first], active: first, standIns: false };
  });
  if (open.standIns && mode === "redact") setOpen({ ...open, standIns: false });

  const { tabs, active } = open;
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey(projectId), JSON.stringify({ tabs, active }));
    } catch {
      // Without session storage the tabs simply start afresh after a reload.
    }
  }, [projectId, tabs, active]);

  function show(id: DocumentId) {
    setOpen((current) => ({ tabs: current.tabs.includes(id) ? current.tabs : [...current.tabs, id], active: id, standIns: false }));
  }

  function close(id: DocumentId) {
    setOpen(({ tabs, active, standIns }) => {
      const index = tabs.indexOf(id);
      const rest = tabs.filter((each) => each !== id);
      return { tabs: rest, active: id === active ? rest[Math.min(index, rest.length - 1)] : active, standIns };
    });
  }

  const byId = new Map(documents.map((document) => [document.id, document]));
  const documentTabs = tabs.flatMap((id): Tab[] => {
    const document = byId.get(id);
    return document === undefined ? [] : [{ kind: "document", document }];
  });
  const row = mode === "pseudonymise" ? [standInsTab, ...documentTabs] : documentTabs;
  const away = open.standIns;
  const front = away ? standInsTab : documentTabs.find((tab) => tab.kind === "document" && tab.document.id === active);

  return {
    row,
    front,
    /** Another kind of tab is in front of the document tabs. */
    away,
    /** The document whose tab is in front, if a document tab is. */
    inFront: away ? undefined : active,
    /** The document of the document tab last in front: the one open in the engine. */
    active,
    open: show,
    select(tab: Tab) {
      if (tab.kind === "document") show(tab.document.id);
      else if (tab.kind === "stand-ins") setOpen((current) => ({ ...current, standIns: true }));
    },
    close(tab: Tab) {
      if (tab.kind === "document") close(tab.document.id);
    },
  };
}
