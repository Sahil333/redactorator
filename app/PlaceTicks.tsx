// A row of the Marks panel, its parts (docs/designs/phased-workbench.md, section 3): its own box,
// which ticks or unticks every place of its value; its places, which open as a list, each with a
// box of its own; the arrows that go through them; and its ⋯ menu, with Spread. A ticked place is
// hidden; an unticked one is left visible, and stays in the list.
import { useEffect, useId, useRef } from "react";
import type { PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { firstPage, markName, type Mark } from "../engine/model/marks";
import type { RowReach } from "../engine/model/places";
import { plural } from "./marks";
import { Menu, MenuItem, MenuSwitch } from "./Menu";
import { stepFrom } from "./PlaceSteps";
import { surroundings } from "./surroundings";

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
      className="mt-1 size-4 shrink-0 accent-mark disabled:opacity-40"
    />
  );
}

/** "3 places", "1 of 3 places" while some are left visible, or "3 places, left visible" while none is hidden. */
function hiddenText(count: number, hidden: number): string {
  if (hidden === count) return plural(count, "place");
  return hidden === 0 ? `${plural(count, "place")}, left visible` : `${hidden} of ${plural(count, "place")}`;
}

/** The arcs of a signal going out: Spread; crossed out, on a row whose value isn't spread. */
function SpreadIcon({ off = false }: { readonly off?: boolean }) {
  const maskId = useId();
  const arcs = (
    <>
      <circle cx="8" cy="8" r="1.5" className="fill-current stroke-none" />
      <path d="M10.7 5.3a3.8 3.8 0 0 1 0 5.4M5.3 5.3a3.8 3.8 0 0 0 0 5.4M12.8 3.2a6.8 6.8 0 0 1 0 9.6M3.2 3.2a6.8 6.8 0 0 0 0 9.6" />
    </>
  );
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
      {off ? (
        <>
          <mask id={maskId}>
            <rect width="16" height="16" fill="white" stroke="none" />
            <path d="M2 1 15 14" stroke="black" strokeWidth="4" />
          </mask>
          <g mask={`url(#${maskId})`}>{arcs}</g>
          <path d="m1.6 2.2 12.2 12.2" />
        </>
      ) : (
        arcs
      )}
    </svg>
  );
}

interface PlacesLineProps {
  readonly name: string;
  readonly type: string;
  /** The row's places in page order. */
  readonly places: readonly Mark[];
  readonly hidden: number;
  /** Whether the value reaches only its ticked places: "Not spread". */
  readonly here: boolean;
  /** The place selected, while one is. */
  readonly selected: Mark | undefined;
  /** Whether the list of places is shown, and the press that opens and closes it; undefined where the row has no list. */
  readonly list: { readonly open: boolean; readonly onToggle: () => void } | undefined;
  readonly onStep: (place: Mark) => void;
}

/**
 * How many places the row has and hides, which opens their list; that its value isn't spread; and
 * at the line's end, the arrows that go through its places. The words give way when room is short, so the arrows never move.
 */
export function PlacesLine({ name, type, places, hidden, here, selected, list, onStep }: PlacesLineProps) {
  const words = hiddenText(places.length, hidden);
  return (
    <div className="flex min-h-6 items-center gap-x-1 text-xs text-ink-muted">
      <span className="sr-only">{type} · </span>
      {list === undefined ? (
        <span className="min-w-0 truncate">{words}</span>
      ) : (
        <button
          type="button"
          aria-expanded={list.open}
          aria-label={`${words}, places of ${name}`}
          title={words}
          onClick={list.onToggle}
          className="-ml-1 inline-flex min-h-6 min-w-0 items-center gap-0.5 rounded px-1 hover:bg-paper-sunk hover:text-ink"
        >
          <span className="truncate">{words}</span>
          <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 shrink-0 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round] ${list.open ? "rotate-180" : ""}`}>
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
      )}
      {here && (
        <span role="img" aria-label="Not spread" title="Not spread: only the ticked places" className="shrink-0 text-accent">
          <SpreadIcon off />
        </span>
      )}
      {places.length > 1 && <PlaceArrows name={name} places={places} selected={selected} onStep={onStep} />}
    </div>
  );
}

const arrows = [
  { label: "Previous", path: "m10 4-4 4 4 4", by: -1 },
  { label: "Next", path: "m6 4 4 4-4 4", by: 1 },
] as const;

/** "‹ 2 / 4 ›": goes through a row's places, round from either end. Shown while the row is pointed at, selected or holds focus, and always in the tab order. */
function PlaceArrows({ name, places, selected, onStep }: Pick<PlacesLineProps, "name" | "places" | "selected" | "onStep">) {
  const at = selected && places.indexOf(selected);
  const [previous, next] = arrows.map((arrow) => (
    <button
      key={arrow.label}
      type="button"
      aria-label={`${arrow.label} place of ${name}`}
      title={`${arrow.label} place`}
      onClick={() => {
        const to = places[stepFrom(at, arrow.by, places.length)];
        if (to !== undefined) onStep(to);
      }}
      className="inline-flex size-6 items-center justify-center rounded hover:bg-paper-sunk hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={arrow.path} />
      </svg>
    </button>
  ));
  const digits = String(places.length).length;
  return (
    <span className={`ml-auto inline-flex shrink-0 items-center ${selected === undefined ? "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" : ""}`}>
      {previous}
      <span aria-hidden="true" className="text-center whitespace-nowrap tabular-nums" style={{ minWidth: `${2 * digits + 3}ch` }}>
        {at === undefined ? "–" : at + 1} / {places.length}
      </span>
      {next}
      <span aria-live="polite" className="sr-only">
        {at === undefined || selected === undefined ? "" : `Place ${at + 1} of ${places.length}, page ${firstPage(selected.target) + 1}`}
      </span>
    </span>
  );
}

const spreadWords = {
  on: "Hides everywhere in this document, and spreads to other documents.",
  off: "Hides only the ticked places in this document, doesn't spread to other documents.",
} as const;

interface RowMenuProps {
  readonly name: string;
  /** The value and its places, as the row's controls name them. */
  readonly where: string;
  readonly reach: RowReach;
  /** Whether it is a box that never spreads, which has no Spread to switch. */
  readonly stays: boolean;
  readonly disabled: boolean;
  /** Spread on ticks every place, and off changes no tick. */
  readonly onReach: (reach: RowReach) => void;
  readonly onRetype: () => void;
  /** Takes the row away, with all its places. */
  readonly onRemove: () => void;
}

/** The row's ⋯ menu: Spread, a switch; Change type; and Remove. */
export function RowMenu({ name, where, reach, stays, disabled, onReach, onRetype, onRemove }: RowMenuProps) {
  return (
    <Menu label={`More for ${name}`} disabled={disabled} boxed>
      {!stays && (
        <MenuSwitch label="Spread" icon={<SpreadIcon />} on={reach === "every"} onSwitch={(on) => onReach(on ? "every" : "here")} hint={`On: ${spreadWords.on} Off: ${spreadWords.off}`}>
          <b>On:</b> {spreadWords.on}
          <br />
          <b>Off:</b> {spreadWords.off}
        </MenuSwitch>
      )}
      <MenuItem label="Change type" name={`Change type of ${where}`} icon="M4 16v-3.5l9-9 3.5 3.5-9 9Z" onSelect={onRetype} />
      <MenuItem label="Remove" name={`Remove mark ${where}`} icon="m5 5 10 10M15 5 5 15" onSelect={onRemove} />
    </Menu>
  );
}

interface PlaceListProps {
  readonly name: string;
  /** The row's places in page order. */
  readonly places: readonly Mark[];
  readonly visible: ReadonlySet<Mark["id"]>;
  readonly lost: ReadonlySet<Mark["id"]>;
  /** The place selected, while one is: its line is tinted. */
  readonly selected: Mark | undefined;
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  /** Asks for a page's text, once. */
  readonly onNeedText: (page: PageIndex) => void;
  readonly disabled: boolean;
  readonly onToggle: (place: Mark) => void;
  /** Shows the place on its page and selects it. */
  readonly onShow: (place: Mark) => void;
}

/** Each place of the row with its own box, and the words around it, or its page while they are not here. */
export function PlaceList({ name, places, visible, lost, selected, texts, onNeedText, disabled, onToggle, onShow }: PlaceListProps) {
  useEffect(() => {
    for (const { target } of places) if (target.kind === "text") for (const { page } of target.pieces) if (!texts.has(page)) onNeedText(page);
  }, [places, texts, onNeedText]);
  return (
    <ul aria-label={`Places of ${name}`} className="flex flex-col pt-0.5 pb-1 text-xs text-ink-muted">
      {places.map((place, at) => {
        const page = `page ${firstPage(place.target) + 1}`;
        // A lost place's offsets point at other letters.
        const around = place.target.kind === "text" && !lost.has(place.id) ? surroundings(place.target, texts) : undefined;
        return (
          <li key={place.id} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              aria-label={`Hide ${name}, Place ${at + 1}, ${page}`}
              checked={!visible.has(place.id)}
              disabled={disabled}
              onChange={() => onToggle(place)}
              className="size-3.5 shrink-0 accent-mark disabled:opacity-40"
            />
            <button
              type="button"
              title={`Place ${at + 1}, ${page}`}
              aria-current={place === selected || undefined}
              onClick={() => onShow(place)}
              className="min-h-6 min-w-0 flex-1 truncate rounded px-1 text-left hover:bg-paper-sunk hover:text-ink aria-current:bg-paper-sunk aria-current:text-ink"
            >
              {around === undefined ? (
                `Place ${at + 1}, ${page}`
              ) : (
                <>
                  {around.before}
                  <b className="font-semibold text-ink">{markName(place)}</b>
                  {around.after}
                </>
              )}
            </button>
            {lost.has(place.id) && <span className="shrink-0">lost</span>}
          </li>
        );
      })}
    </ul>
  );
}
