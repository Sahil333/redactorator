// The parts of a row that lists the places of a value, in the list and
// the gate (docs/designs/phased-workbench.md, section 3): its places, which open as a list, each
// with a box of its own; the arrows that go through them; and a row's ⋯ menu,
// with Spread. A ticked place is hidden; an unticked one is left visible, and stays in the list.
import { use, useEffect, useId } from "react";
import type { PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import type { RowReach } from "../engine/model/places";
import { plural } from "./marks";
import { Menu, MenuChoice, MenuItem, MenuSwitch } from "./Menu";
import { stepFrom } from "./PlaceSteps";
import { surroundings } from "./surroundings";
import { IsText } from "./TextSheet";
import type { RowPlace, RowSpelling } from "./useReview";

/** "3 places", "1 of 3 places" while some are left visible, or "3 places, left visible" while none is hidden. */
export function hiddenText(count: number, hidden: number): string {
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

interface PlacesToggleProps {
  readonly name: string;
  /** How many places the row has and hides. */
  readonly words: string;
  /** Whether the list of places is shown, and the press that opens and closes it; undefined where the row has no list. */
  readonly list: { readonly open: boolean; readonly onToggle: () => void } | undefined;
}

/** How many places the row has and hides, which opens their list. The words give way when room is short. */
export function PlacesToggle({ name, words, list }: PlacesToggleProps) {
  if (list === undefined) return <span className="min-w-0 truncate">{words}</span>;
  return (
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
  );
}

/** That a row's value isn't spread. */
export function NotSpread() {
  return (
    <span role="img" aria-label="Not spread" title="Not spread: only the ticked places" className="shrink-0 text-accent">
      <SpreadIcon off />
    </span>
  );
}

const arrows = [
  { label: "Previous", path: "m10 4-4 4 4 4", by: -1 },
  { label: "Next", path: "m6 4 4 4-4 4", by: 1 },
] as const;

interface PlaceArrowsProps {
  readonly name: string;
  readonly count: number;
  /** The place selected, by its order in the row, while one is. */
  readonly at: number | undefined;
  /** Its page, said to a screen reader with the place. */
  readonly page: PageIndex | undefined;
  readonly onStep: (at: number) => void;
}

/**
 * "‹ 2 / 4 ›", at the end of the row's line: goes through its places, round from either end; none
 * for a row with one place. Shown while the row is pointed at, selected or holds focus, and always
 * in the tab order.
 */
export function PlaceArrows({ name, count, at, page, onStep }: PlaceArrowsProps) {
  const isText = use(IsText);
  if (count < 2) return null;
  const [previous, next] = arrows.map((arrow) => (
    <button
      key={arrow.label}
      type="button"
      aria-label={`${arrow.label} place of ${name}`}
      title={`${arrow.label} place`}
      onClick={() => onStep(stepFrom(at, arrow.by, count))}
      className="inline-flex size-6 items-center justify-center rounded hover:bg-paper-sunk hover:text-ink"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={arrow.path} />
      </svg>
    </button>
  ));
  const digits = String(count).length;
  return (
    <span className={`ml-auto inline-flex shrink-0 items-center ${at === undefined ? "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" : ""}`}>
      {previous}
      <span aria-hidden="true" className="text-center whitespace-nowrap tabular-nums" style={{ minWidth: `${2 * digits + 3}ch` }}>
        {at === undefined ? "–" : at + 1} / {count}
      </span>
      {next}
      <span aria-live="polite" className="sr-only">
        {at === undefined || page === undefined ? "" : `Place ${at + 1} of ${count}${isText ? "" : `, page ${page + 1}`}`}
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
  /** What Change type is for, said to a screen reader. */
  readonly typeHint: string | undefined;
  /** Picks the row to merge with others; undefined for one that can't be merged. */
  readonly onMerge: (() => void) | undefined;
  /** The spellings of a one value merge, the main one first; one alone for any other row. */
  readonly spellings: readonly [RowSpelling, ...RowSpelling[]];
  readonly onMain: (spelling: RowSpelling) => void;
  /** Takes a merged row apart; undefined for one that was not merged. */
  readonly onSplit: (() => void) | undefined;
  /** Takes the row away, with all its places. */
  readonly onRemove: () => void;
}

/** The row's ⋯ menu: Spread, a switch; Change type; Merge with…; Main spelling, of a one value merge; Split, of a merged row; and Remove. */
export function RowMenu({ name, where, reach, stays, disabled, onReach, onRetype, typeHint, onMerge, spellings, onMain, onSplit, onRemove }: RowMenuProps) {
  // In one order whichever is the main one, so that none moves under the pointer.
  const listed = spellings.toSorted((a, b) => (a.key < b.key ? -1 : 1));
  return (
    <Menu label={`More for ${name}`} disabled={disabled} boxed>
      {!stays && (
        <MenuSwitch label="Spread" icon={<SpreadIcon />} on={reach === "every"} onSwitch={(on) => onReach(on ? "every" : "here")} hint={`On: ${spreadWords.on} Off: ${spreadWords.off}`}>
          <b>On:</b> {spreadWords.on}
          <br />
          <b>Off:</b> {spreadWords.off}
        </MenuSwitch>
      )}
      <MenuItem label="Change type" name={`Change type of ${where}`} icon="M4 16v-3.5l9-9 3.5 3.5-9 9Z" hint={typeHint} onSelect={onRetype} />
      {onMerge && <MenuItem label="Merge with…" name={`Merge ${name} with other values`} icon="M10 4v12M4 10h12" onSelect={onMerge} />}
      {spellings.length > 1 && (
        <MenuChoice
          label="Main spelling"
          options={listed}
          picked={spellings[0].key}
          onPick={(key) => {
            const spelling = spellings.find((each) => each.key === key);
            if (spelling !== undefined && key !== spellings[0].key) onMain(spelling);
          }}
        />
      )}
      {onSplit && <MenuItem label="Split" name={`Split ${name}`} icon="M10 3v14M7 7l-3 3 3 3M13 7l3 3-3 3" onSelect={onSplit} />}
      <MenuItem label="Remove" name={`Remove ${where}`} icon="m5 5 10 10M15 5 5 15" onSelect={onRemove} />
    </Menu>
  );
}

/** One place as its row lists it. */
interface ListedPlace extends Omit<RowPlace, "text" | "of"> {
  /** Its letters as the page has them. */
  readonly text: string;
}

interface PlaceListProps {
  readonly name: string;
  /** The row's places in page order. */
  readonly places: readonly ListedPlace[];
  /** The place selected, by its order, while one is: its line is tinted. */
  readonly at: number | undefined;
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  /** Asks for a page's text, once. */
  readonly onNeedText: (page: PageIndex) => void;
  readonly disabled: boolean;
  readonly onToggle: (at: number) => void;
  /** Shows the place on its page and selects it. */
  readonly onShow: (at: number) => void;
}

/** Each place of the row with its own box, and the words around it, or its page while they are not here. */
export function PlaceList({ name, places, at: selected, texts, onNeedText, disabled, onToggle, onShow }: PlaceListProps) {
  const isText = use(IsText);
  useEffect(() => {
    for (const { pieces = [] } of places) for (const { page } of pieces) if (!texts.has(page)) onNeedText(page);
  }, [places, texts, onNeedText]);
  return (
    <ul aria-label={`Places of ${name}`} className="flex flex-col pt-0.5 pb-1 text-xs text-ink-muted">
      {places.map((place, at) => {
        const where = `Place ${at + 1}${isText ? "" : `, page ${place.page + 1}`}`;
        const around = place.pieces && surroundings(place.pieces, texts);
        return (
          <li key={place.id} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              aria-label={`Hide ${name}, ${where}`}
              checked={place.ticked}
              disabled={disabled}
              onChange={() => onToggle(at)}
              className="size-3.5 shrink-0 accent-mark disabled:opacity-40"
            />
            <button
              type="button"
              title={where}
              aria-current={at === selected || undefined}
              onClick={() => onShow(at)}
              className="min-h-6 min-w-0 flex-1 truncate rounded px-1 text-left hover:bg-paper-sunk hover:text-ink aria-current:bg-paper-sunk aria-current:text-ink"
            >
              {around === undefined ? (
                where
              ) : (
                <>
                  {around.before}
                  <b className="font-semibold text-ink">{place.text}</b>
                  {around.after}
                </>
              )}
            </button>
            {place.lost && <span className="shrink-0">lost</span>}
          </li>
        );
      })}
    </ul>
  );
}
