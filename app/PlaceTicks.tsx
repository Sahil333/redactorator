// A row's ticks in the Marks panel (docs/designs/phased-workbench.md, section 3): its own box,
// which ticks or unticks every place of its value, a list of its places each with a box of its
// own, and its menu, which sets how far it reaches. A ticked place is hidden; an unticked one is
// left visible, and stays in the list.
import { useEffect, useRef } from "react";
import { firstPage, type Mark } from "../engine/model/marks";
import type { RowReach } from "../engine/model/places";
import { Menu, MenuItem } from "./Menu";

interface RowTickProps {
  /** What the row's controls name it by. */
  readonly where: string;
  readonly hidden: number;
  readonly count: number;
  readonly disabled: boolean;
  /** Ticks every place, or unticks every place. */
  readonly onTick: (hidden: boolean) => void;
}

/** The row's box: ticked while every place is hidden, mixed while some are. */
export function RowTick({ where, hidden, count, disabled, onTick }: RowTickProps) {
  const ref = useRef<HTMLInputElement>(null);
  const mixed = hidden > 0 && hidden < count;
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={`Hide ${where}`}
      checked={hidden === count}
      disabled={disabled}
      onChange={() => onTick(hidden < count)}
      className="size-4 shrink-0 accent-mark disabled:opacity-40"
    />
  );
}

/** "Hide all 4", while some places of the row are left visible and some are hidden: it ticks them all and reaches every place. */
export function HideAll({ where, count, disabled, onHideAll }: { readonly where: string; readonly count: number; readonly disabled: boolean; readonly onHideAll: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Hide all ${count} places of ${where}`}
      disabled={disabled}
      onClick={onHideAll}
      className="ml-auto min-h-6 shrink-0 rounded px-1 text-xs text-accent underline enabled:hover:text-ink disabled:opacity-40"
    >
      Hide all {count}
    </button>
  );
}

interface RowMenuProps {
  readonly name: string;
  readonly reach: RowReach;
  /** Whether every place is ticked. */
  readonly allHidden: boolean;
  readonly disabled: boolean;
  readonly onReach: (reach: RowReach) => void;
}

/** The row's ⋯ menu: "Only the ticked places", which keeps the ticks and stops the value spreading, and "Hide every place". */
export function RowMenu({ name, reach, allHidden, disabled, onReach }: RowMenuProps) {
  return (
    <Menu label={`More for ${name}`} disabled={disabled}>
      {reach === "every" && <MenuItem label="Only the ticked places" onSelect={() => onReach("here")} />}
      {(reach === "here" || !allHidden) && <MenuItem label="Hide every place" onSelect={() => onReach("every")} />}
    </Menu>
  );
}

interface PlaceListProps {
  readonly name: string;
  /** The row's places in page order. */
  readonly places: readonly Mark[];
  readonly visible: ReadonlySet<Mark["id"]>;
  readonly lost: ReadonlySet<Mark["id"]>;
  readonly disabled: boolean;
  readonly onToggle: (place: Mark) => void;
  /** Shows the place on its page and selects it. */
  readonly onShow: (place: Mark) => void;
}

/** Each place of the row with its own box, its page and whether it is hidden, left visible or lost. */
export function PlaceList({ name, places, visible, lost, disabled, onToggle, onShow }: PlaceListProps) {
  return (
    <ul aria-label={`Places of ${name}`} className="mt-1 flex flex-col gap-0.5 text-xs text-ink-muted">
      {places.map((place, at) => {
        const label = `Place ${at + 1}, page ${firstPage(place.target) + 1}`;
        const state = lost.has(place.id) ? "lost" : visible.has(place.id) ? "visible" : "hidden";
        return (
          <li key={place.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label={`Hide ${name}, ${label}`}
              checked={!visible.has(place.id)}
              disabled={disabled}
              onChange={() => onToggle(place)}
              className="size-3.5 shrink-0 accent-mark disabled:opacity-40"
            />
            <button type="button" onClick={() => onShow(place)} className="min-h-6 rounded text-left hover:text-ink hover:underline">
              {label}
            </button>
            <span className="ml-auto">{state}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The button that shows or folds the row's list of places. */
export function PlacesToggle({ name, open, onToggle }: { readonly name: string; readonly open: boolean; readonly onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`Places of ${name}`}
      title={open ? "Hide the places" : "Show the places"}
      onClick={onToggle}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-paper-sunk hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round] ${open ? "rotate-180" : ""}`}>
        <path d="m6 8 4 4 4-4" />
      </svg>
    </button>
  );
}
