import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { stretchText, type MergeHow } from "../engine/model/merges";
import { stretchIn, waysOf, wholeText, type Merging, type PickedPlace } from "./useMerging";
import type { ValueRow } from "./useReview";

/** The space between the pill and the foot of the pages, in CSS pixels, and that it leaves the zoom controls where the pages are too narrow for both. */
const FOOT = 14;
const CONTROLS = 48;
const NARROW = 640;

/** The words of the pill, in one place so they are easy to change. */
const words = {
  others: "picked. Click the others.",
  one: "These are one value already.",
  between: "With the text between",
  values: "Only the values",
} as const;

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

function Picture({ runs }: { readonly runs: readonly Run[] }) {
  return (
    // Drawn as the page is, on white in either theme.
    <span aria-hidden="true" data-picture="" className="block max-h-24 overflow-hidden rounded border border-[#dcd2bf] bg-white px-2 py-1 font-serif text-xs leading-[1.7] text-[#1f1b16]">
      {runs.map(({ kind, text }, at) => (
        <span key={at} {...(kind === "hidden" && { "data-hides": "" })} className={looks[kind]}>
          {text}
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

/** Where the pill stands in the window: along the foot of the pages pane, over the zoom controls where both don't fit beside each other. */
function useFoot() {
  const [foot, setFoot] = useState<{ readonly left: number; readonly width: number; readonly bottom: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const pane = document.querySelector("main");
    if (pane === null) return;
    const place = () => {
      const { left, width, bottom } = pane.getBoundingClientRect();
      setFoot({ left, width, bottom: innerHeight - bottom + FOOT + (width < NARROW ? CONTROLS : 0) });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(pane);
    return () => watch.disconnect();
  }, []);
  return foot;
}

interface ChoicesProps extends Pick<MergeCardProps, "merging" | "texts" | "rows"> {
  readonly ways: readonly MergeHow[];
}

/** The ways to merge, each with a picture of its result; a press on one merges. The first takes the focus as they open. */
function Choices({ ways, merging: { places, merge }, texts, rows }: ChoicesProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector("button")?.focus(), []);
  const stretch = stretchIn(places, texts);
  const chars = stretch && texts.get(stretch.page)?.chars.map(({ c }) => c);
  const whole = wholeText(places);
  return (
    <div ref={ref} role="group" aria-label="How to merge" className="pointer-events-auto flex w-[21rem] max-w-full flex-col gap-2 rounded-lg border border-rule bg-paper-raised p-3 shadow-[0_6px_24px_rgb(31_27_22/0.22)]">
      {ways.map((how) => (
        <button
          key={how}
          type="button"
          aria-label={`${words[how]}: ${how === "between" ? (stretch?.text ?? whole) : whole}`}
          onClick={() => merge(how)}
          className="flex flex-col gap-1 rounded-md border border-field px-2.5 py-2 text-left hover:border-accent hover:bg-accent-wash focus-visible:border-accent focus-visible:bg-accent-wash"
        >
          <b className="text-[13px]">{words[how]}</b>
          {chars !== undefined && <Picture runs={pictureOf(places, how, chars, rows)} />}
        </button>
      ))}
    </div>
  );
}

interface Ways {
  readonly said: string;
  readonly only?: MergeHow;
  readonly choice?: readonly MergeHow[];
  readonly isOpen: boolean;
  readonly setOpen: (open: boolean) => void;
}

/** What the pill offers for the picks: its words, the one way there is, or the ways to choose from and whether they show. */
function useWays({ places }: Merging, texts: MergeCardProps["texts"]): Ways {
  const [openFor, setOpenFor] = useState<string | undefined>(undefined);
  const picks = places.map(({ id }) => id).join();
  // The ways are those of the picks they were opened for, and stay closed once those change.
  if (openFor !== undefined && openFor !== picks) setOpenFor(undefined);
  const isOpen = openFor === picks;
  const setOpen = (open: boolean) => setOpenFor(open ? picks : undefined);
  const ways = waysOf(places, texts);
  if (ways === "one") return { said: words.one, isOpen, setOpen };
  if (ways === "few") return { said: `${places[0]?.text ?? ""} ${words.others}`, isOpen, setOpen };
  return { said: `${places.length} picked`, ...(ways.length === 1 ? { only: ways[0] } : { choice: ways.toReversed() }), isOpen, setOpen };
}

/**
 * The pill of the values picked to merge (docs/designs/phased-workbench.md, section 5), at the foot of the pages, clear
 * of what the user picks next. It says how many are picked. "Merge" merges at once where there is one way to; "Merge…"
 * opens the ways over it. It is the first thing in the panel after its heading for the keyboard, and stands on the pages.
 */
export function MergeCard({ merging, texts, onNeedText, rows, onCancelled }: MergeCardProps) {
  const { places, merge, cancel } = merging;
  const foot = useFoot();
  const moreRef = useRef<HTMLButtonElement>(null);
  const { said, only, choice, isOpen, setOpen } = useWays(merging, texts);
  useEffect(() => {
    for (const { pieces } of places) for (const { page } of pieces) if (!texts.has(page)) onNeedText(page);
  }, [places, texts, onNeedText]);
  useEffect(() => {
    // Begun from a row's menu, whose button goes: the focus goes to that row's value.
    if (document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-row][data-picked] a`)?.focus();
  }, []);

  const leave = () => {
    cancel();
    onCancelled();
  };
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    // From inside, which goes, so the focus goes to what opened the ways, or where Cancel takes it.
    event.preventDefault();
    if (!isOpen) leave();
    else {
      setOpen(false);
      moreRef.current?.focus();
    }
  }
  return (
    <div role="dialog" aria-label="Merge" onKeyDown={onKeyDown} style={foot ?? { visibility: "hidden" }} className="pointer-events-none fixed z-30 flex flex-col items-center gap-2 px-3">
      {isOpen && choice !== undefined && <Choices ways={choice} {...{ merging, texts, rows }} />}
      <div className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full border border-field bg-paper-raised py-1.5 pr-1.5 pl-4 text-sm shadow-[0_6px_24px_rgb(31_27_22/0.22)]">
        <span className="min-w-0 truncate">{said}</span>
        {only !== undefined && (
          <button type="button" onClick={() => merge(only)} className={mergeButton}>
            Merge
          </button>
        )}
        {choice !== undefined && (
          <button ref={moreRef} type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className={mergeButton}>
            Merge…
          </button>
        )}
        <button type="button" aria-label="Cancel" title="Cancel" onClick={leave} className="grid size-7 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper-sunk hover:text-ink">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
    </div>
  );
}

const mergeButton = "shrink-0 rounded-full bg-primary px-3.5 py-1 font-medium text-white";
