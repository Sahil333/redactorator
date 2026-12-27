import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { isSideBySide, namesText, stretchText, type MergeHow } from "../engine/model/merges";
import { plural } from "./marks";
import { stretchIn, waysOf, type Merging, type PickedPlace } from "./useMerging";
import type { ValueRow } from "./useReview";

const WIDTH = 340;
/** The space kept around the card, and between it and the value it opens by, in CSS pixels. */
const GAP = 12;

/** The words of the card, in one place so they are easy to change. */
const words = {
  others: "Click the other values, on the page or in the list.",
  one: "These are one value already.",
  between: "With the text between",
  values: "Only the values",
  only: "Merge into one",
  each: "Every place of each",
};

// How much of the text around and between the values a picture shows.
const BEFORE = 10;
const AFTER = 14;
const MOST_BETWEEN = 48;

/** A run of a picture: text left readable, a value that will be hidden, or another that is hidden already. */
interface Run {
  readonly kind: "text" | "hidden" | "other";
  readonly text: string;
}

const looks: Readonly<Record<Run["kind"], string>> = { text: "", hidden: "rounded-[1px] bg-[#1f1b16] text-[#1f1b16]", other: "rounded-[1px] bg-[#a79d8c] text-[#a79d8c]" };

const shortened = (text: string) => (text.length > MOST_BETWEEN ? `${text.slice(0, 20)} … ${text.slice(-16)}` : text);

/** What one page looks like once `places` are merged as `how` says: the values hidden, the words beside them, and, between them, what is hidden already. */
function pictureOf(places: readonly PickedPlace[], how: MergeHow, chars: readonly string[], rows: readonly ValueRow[]): Run[] {
  const pieces = places.flatMap((place) => place.pieces);
  const [start, end] = [Math.min(...pieces.map((piece) => piece.start)), Math.max(...pieces.map((piece) => piece.end))];
  const read = (from: number, to: number) => stretchText(chars, from, to);
  const [page] = pieces.map((piece) => piece.page);
  const others = rows.flatMap((row) => row.places.flatMap(({ pieces: own = [], ticked }) => (ticked ? own.filter((piece) => piece.page === page) : [])));
  const hidden = [
    ...(how === "between" ? [{ start, end }] : pieces).map((range) => ({ ...range, kind: "hidden" as const })),
    ...(how === "between" ? [] : others.filter((other) => !pieces.some((piece) => other.start < piece.end && piece.start < other.end))).map((range) => ({ ...range, kind: "other" as const })),
  ].filter((range) => range.start >= start && range.end <= end);
  // The words beside them are their own line's.
  const lineBefore = chars.slice(chars.lastIndexOf("\n", start - 1) + 1, start);
  const lineAfter = chars.slice(end, chars.includes("\n", end) ? chars.indexOf("\n", end) : undefined);
  const runs: Run[] = [{ kind: "text", text: lineBefore.slice(-BEFORE).join("") }];
  let at = start;
  for (const range of hidden.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    if (range.start < at) continue;
    if (range.start > at) runs.push({ kind: "text", text: shortened(read(at, range.start)) });
    runs.push({ kind: range.kind, text: read(range.start, range.end) });
    at = range.end;
  }
  return [...runs, { kind: "text", text: `${lineAfter.slice(0, AFTER).join("")}…` }];
}

/** The picture of a merge of values on more than one page: each under its page's number. */
const byPage = (places: readonly PickedPlace[]): readonly (readonly Run[])[] => places.map(({ pieces: [piece], text }) => [{ kind: "text", text: `p. ${piece.page + 1} ` }, { kind: "hidden", text }]);

function Picture({ lines }: { readonly lines: readonly (readonly Run[])[] }) {
  return (
    // Drawn as the page is, on white in either theme.
    <span aria-hidden="true" data-picture="" className="block max-h-24 overflow-hidden rounded border border-[#dcd2bf] bg-white px-2 py-1 font-serif text-xs leading-[1.7] text-[#1f1b16]">
      {lines.map((runs, line) => (
        <span key={line} className="block">
          {runs.map(({ kind, text }, at) => (
            <span key={at} {...(kind === "hidden" && { "data-hides": "" })} className={looks[kind]}>
              {text}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

interface MergeCardProps {
  readonly merging: Merging;
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  /** Asks for a page's text, once. */
  readonly onNeedText: (page: PageIndex) => void;
  readonly rows: readonly ValueRow[];
  /** The card's own Cancel was pressed: the focus needs a place to go. */
  readonly onCancelled: () => void;
}

/** The room left free above a card at the foot of the pane, in which a value to pick next may stand. */
const CLEAR = 80;

/**
 * Where the card stands in the window, always on the pages pane: while one value is picked at its foot, or its head,
 * clear of the lines around it, where the next to pick often stands; then under the value picked last, or over it.
 */
function useCardPlace(last: string | undefined, picks: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const pane = document.querySelector("main")?.getBoundingClientRect();
    const height = ref.current?.offsetHeight ?? 0;
    if (pane === undefined) return;
    const by = last === undefined ? undefined : document.getElementById(last)?.getBoundingClientRect();
    const isSeen = by !== undefined && by.bottom > pane.top && by.top < pane.bottom;
    if (picks < 2) {
      const foot = pane.bottom - GAP - height;
      setPlace({ left: pane.left + GAP, top: isSeen && by.bottom + CLEAR > foot ? pane.top + GAP : foot });
      return;
    }
    const left = Math.max(pane.left + GAP, Math.min(by?.left ?? pane.right, pane.right - GAP - WIDTH));
    const under = isSeen ? by.bottom + GAP : pane.top + GAP;
    const over = isSeen ? by.top - GAP - height : under;
    const fits = (top: number) => top >= pane.top + GAP && top + height <= pane.bottom - GAP;
    setPlace({ left, top: fits(under) ? under : fits(over) ? over : Math.max(pane.top + GAP, pane.bottom - GAP - height) });
  }, [last, picks]);
  return { ref, style: { width: WIDTH, ...(place ?? { visibility: "hidden" as const }) } };
}

/**
 * The card of the values picked to merge (docs/designs/phased-workbench.md, section 5): a picture of
 * each result, the exact stretch that will be hidden, and a click on one merges. It says what to do
 * next while one value is picked. It is the first thing in the panel after its heading for the keyboard, and stands on the pages.
 */
export function MergeCard({ merging, texts, onNeedText, rows, onCancelled }: MergeCardProps) {
  const { places, last, merge, cancel } = merging;
  const ways = waysOf(places, texts);
  const { ref, style } = useCardPlace(places.find(({ id }) => id === last)?.drawnAs, places.length);
  useEffect(() => {
    for (const { pieces } of places) for (const { page } of pieces) if (!texts.has(page)) onNeedText(page);
  }, [places, texts, onNeedText]);
  useEffect(() => {
    // Begun from a row's menu, whose button goes: the focus goes to that row's value.
    if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-row][data-picked] a`)?.focus();
  }, []);

  const names = namesText(places.map(({ text }) => text));
  const stretch = stretchIn(places, texts);
  const chars = stretch && texts.get(stretch.page)?.chars.map(({ c }) => c);
  const isOnly = typeof ways !== "string" && ways.length === 1;
  // With nothing between them, what is left to choose is how far the merge goes.
  const isNext = stretch !== undefined && isSideBySide(places, stretch, chars);
  const labelOf = (how: MergeHow) => (isOnly || (isNext && how === "between") ? words.only : isNext && places.every(({ isAll }) => isAll) ? words.each : words[how]);
  const [first] = places;
  const leave = () => {
    cancel();
    onCancelled();
  };
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Merge"
      data-merge-card=""
      onKeyDown={(event) => {
        // From inside the card, which goes, so the focus goes where Cancel takes it.
        if (event.key !== "Escape") return;
        event.preventDefault();
        leave();
      }}
      style={style}
      className="fixed z-30 flex flex-col gap-2 rounded-lg border border-rule bg-paper-raised p-3 shadow-[0_6px_24px_rgb(31_27_22/0.22)]"
    >
      <div className="flex items-center gap-2">
        <b className="min-w-0 flex-1 truncate text-sm">{typeof ways === "string" ? `Merge ${first?.text ?? ""} with…` : `Merge ${plural(places.length, "value")}`}</b>
        <button
          type="button"
          aria-label="Cancel"
          title="Cancel"
          onClick={leave}
          className="grid size-6 shrink-0 place-items-center rounded text-ink-muted hover:bg-paper-sunk hover:text-ink"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      {typeof ways === "string" ? (
        <p className="text-[13px] text-ink-muted">{ways === "one" ? words.one : words.others}</p>
      ) : (
        ways.map((how) => (
          <button
            key={how}
            type="button"
            aria-label={`${labelOf(how)}: ${how === "between" ? (stretch?.text ?? names) : names}`}
            onClick={() => merge(how)}
            className="flex flex-col gap-1 rounded-md border border-field px-2.5 py-2 text-left hover:border-accent hover:bg-accent-wash focus-visible:border-accent focus-visible:bg-accent-wash"
          >
            <b className="text-[13px]">{labelOf(how)}</b>
            <Picture lines={chars === undefined ? byPage(places) : [pictureOf(places, how, chars, rows)]} />
          </button>
        ))
      )}
    </div>
  );
}
