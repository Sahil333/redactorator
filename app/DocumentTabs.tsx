import { useEffect, useRef, type KeyboardEvent } from "react";
import { restoreIcon } from "./RestoreTab";
import { tabKey, type Tab } from "./useTabs";

export const tabId = (tab: Tab) => `tab-${tabKey(tab)}`;
export const DOCUMENT_PANEL_ID = "document-panel";

interface DocumentTabsProps {
  readonly tabs: readonly Tab[];
  readonly front: Tab | undefined;
  readonly canSwitch: boolean;
  readonly onSelect: (tab: Tab) => void;
  readonly onClose: (tab: Tab) => void;
}

const nameOf = (tab: Tab) => (tab.kind === "document" ? tab.document.file : tab.kind === "restore" ? tab.name : "Stand-ins");

/**
 * The open tabs: the pinned Stand-ins tab first, which has no close button, then documents and
 * restore results, in italics with Restore's icon. Left and Right move between tabs, Home and End
 * to the ends. Tabs that don't fit scroll sideways with no scrollbar, and the tab in front scrolls
 * into view.
 */
export function DocumentTabs({ tabs, front, canSwitch, onSelect, onClose }: DocumentTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const frontId = front && tabId(front);

  useEffect(() => {
    if (frontId === undefined) return;
    listRef.current?.querySelector(`#${CSS.escape(frontId)}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [frontId]);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
    if (to === undefined || !canSwitch) return;
    event.preventDefault();
    const target = tabs[Math.min(Math.max(to, 0), last)];
    if (target === undefined) return;
    onSelect(target);
    listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(target))}`)?.focus();
  }

  return (
    <div ref={listRef} role="tablist" aria-label="Open tabs" className="flex shrink-0 overflow-x-auto [scrollbar-width:none] border-b border-rule bg-paper-sunk">
      {tabs.map((tab, index) => {
        const id = tabId(tab);
        const selected = id === frontId;
        const name = nameOf(tab);
        return (
          <div
            key={id}
            role="presentation"
            className={`flex max-w-56 shrink-0 items-center border-r border-rule ${selected ? "bg-paper shadow-[inset_0_2px_0_var(--color-accent)]" : "bg-paper-sunk"}`}
          >
            <button
              id={id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={DOCUMENT_PANEL_ID}
              tabIndex={selected ? 0 : -1}
              disabled={!canSwitch && !selected}
              onClick={() => onSelect(tab)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`flex min-w-0 items-center gap-1.5 py-1.5 pl-3 ${tab.kind === "stand-ins" ? "pr-3" : ""} ${tab.kind === "restore" ? "italic" : ""} ${selected ? "text-ink" : "text-ink-muted hover:text-ink"}`}
            >
              {tab.kind === "restore" && (
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 shrink-0 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
                  <path d={restoreIcon} />
                </svg>
              )}
              <span className="truncate">{name}</span>
            </button>
            {tab.kind !== "stand-ins" && (
              <button
                type="button"
                aria-label={`Close ${name}`}
                disabled={!canSwitch}
                onClick={() => onClose(tab)}
                className="mx-1 grid size-6 shrink-0 place-items-center rounded text-ink-muted hover:bg-paper-raised hover:text-ink"
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
