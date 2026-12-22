import { useRef, type KeyboardEvent } from "react";
import type { PanelTab, PanelTabs as Tabs } from "./usePanelTab";

/** On the line of a panel's heading, which is not drawn while the tabs name the panel: the line shows the heading's focus. */
export const headingFocus = "has-[h2:focus-visible]:outline-2 has-[h2:focus-visible]:-outline-offset-2 has-[h2:focus-visible]:outline-accent";

/** One of the two tabs: its panel's name, the id of that panel, and how many rows or marks it holds. */
interface TabItem {
  readonly tab: PanelTab;
  readonly name: string;
  readonly panel: string;
  readonly count: number;
}

/**
 * The row of tabs above the findings and the marks, "Findings 23" and "Marks 4"
 * (docs/designs/mark-during-review.md, section 5). Left and Right move between them, Home and End
 * to the ends, as in the row of open documents (DocumentTabs).
 */
export function PanelTabs({ tabs, items }: { readonly tabs: Tabs; readonly items: readonly TabItem[] }) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const at = Math.min(Math.max(to, 0), last);
    const target = items[at];
    if (target === undefined) return;
    tabs.show(target.tab);
    listRef.current?.querySelectorAll<HTMLElement>("[role=tab]")[at]?.focus();
  }

  return (
    <div ref={listRef} role="tablist" aria-label="Findings and marks" className="flex shrink-0 border-b border-rule bg-paper-sunk">
      {items.map(({ tab, name, panel, count }, index) => {
        const selected = tab === tabs.front;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panel}
            tabIndex={selected ? 0 : -1}
            onClick={() => tabs.show(tab)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`flex-1 border-r border-rule px-3 py-1.5 -outline-offset-2 last:border-r-0 ${selected ? "bg-paper-raised font-semibold text-ink shadow-[inset_0_2px_0_var(--color-accent)]" : "text-ink-muted hover:text-ink"}`}
          >
            {name} <span className="font-normal text-ink-muted tabular-nums">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
