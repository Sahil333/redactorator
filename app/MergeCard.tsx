import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { markTypeLabel, type MarkType } from "../engine/model/markTypes";
import { isPlainMerge, stretchText, type MergeHow, type MergeKind } from "../engine/model/merges";
import { mainOffered, typesOffered } from "../engine/model/spellings";
import { InfoHint } from "./InfoHint";
import { mergeNames, pagesList } from "./marks";
import { stretchIn, waysOf, wholeText, type MergeWay, type Merging, type PickedPlace } from "./useMerging";
import type { ValueRow } from "./useReview";

/**
 * The space between the pill and the foot of the pages, in CSS pixels; and what it leaves the zoom controls at their right, where the
 * pages are too narrow for it to stand in their middle, or, where both don't fit beside each other, under it.
 */
const FOOT = 14;
const CONTROLS = { width: 220, height: 48 } as const;
const [MIDDLE, NARROW] = [860, 640] as const;

/** The words of the pill and the card, in one place so they are easy to change. */
const words = {
  others: "picked. Click the others.",
  one: "These are one value already.",
  main: "Which is the main spelling?",
  type: "Type",
  otherWays: "Other ways to merge",
} as const;

/** What each merge does, in one sentence. */
const does: Readonly<Record<MergeKind, string>> = {
  between: "Hides everything from the first value to the last.",
  values: "Joins the values as one. The text between stays readable.",
  one: "Makes several spellings one value, with a main one.",
  plain: "Nothing stands between them, so Fill merge and Concatenate merge give the same.",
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

/** What a merge on several pages hides: each value, after its page. */
const pagesOf = (places: readonly PickedPlace[]): Run[] =>
  places.flatMap(({ pieces: [first], text }): Run[] => [{ kind: "text", text: `p. ${first.page + 1} ` }, { kind: "hidden", text }, { kind: "text", text: "  " }]);

/** A picture of the page, in one or two small lines, so that the card covers little of it. */
function Picture({ runs }: { readonly runs: readonly Run[] }) {
  return (
    // Drawn as the page is, on white in either theme.
    <span aria-hidden="true" data-picture="" className="block max-h-10 overflow-hidden rounded border border-[#dcd2bf] bg-white px-2 py-0.5 font-serif text-[11px] leading-[1.6] text-[#1f1b16]">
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
      const isNarrow = width < NARROW;
      setFoot({ left, width: width < MIDDLE && !isNarrow ? width - CONTROLS.width : width, bottom: innerHeight - bottom + FOOT + (isNarrow ? CONTROLS.height : 0) });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(pane);
    return () => watch.disconnect();
  }, []);
  return foot;
}

/** A way in the card, with a stronger border while it is the one chosen. Pointing at it or focusing it chooses it: the pages, the rows and the pill then show what it takes. */
function optionOf(way: MergeWay, kind: MergeKind, { chosen, choose }: Merging) {
  return {
    "data-option": way,
    "data-chosen": chosen === way ? "" : undefined,
    onPointerEnter: () => choose(way, kind),
    onFocus: () => choose(way, kind),
    className: `relative flex flex-col gap-1 rounded-md border px-2.5 pt-0.5 pb-1.5 ${chosen === way ? "border-accent bg-accent-wash" : "border-field"}`,
  };
}

/** The name of a way to merge, and its "i" beside it, which says what it does. */
function WayTitle({ kind }: { readonly kind: MergeKind }) {
  return (
    <span className="relative -mb-0.5 flex w-fit items-center gap-0.5">
      <b className="text-[13px]">{mergeNames[kind]}</b>
      <span className="pointer-events-auto relative">
        <InfoHint text={does[kind]} align="beside" />
      </span>
    </span>
  );
}

/** One way to merge the places picked, with a picture of its result: a press anywhere on it merges. */
function Way({ how, isPlain, merging, texts, rows }: Pick<MergeCardProps, "merging" | "texts" | "rows"> & { readonly how: MergeHow; readonly isPlain: boolean }) {
  const { places, merge } = merging;
  const stretch = stretchIn(places, texts);
  const chars = stretch && texts.get(stretch.page)?.chars.map(({ c }) => c);
  const whole = wholeText(places);
  const kind = isPlain ? "plain" : how;
  return (
    <div {...optionOf(how, kind, merging)}>
      <button type="button" data-way={kind} aria-label={`${mergeNames[kind]}: ${how === "between" ? (stretch?.text ?? whole) : whole}`} onClick={() => merge(how, isPlain)} className="absolute inset-0 rounded-md" />
      <span className="pointer-events-none flex flex-col gap-1">
        <WayTitle kind={kind} />
        <Picture runs={chars === undefined ? pagesOf(places) : pictureOf(places, how, chars, rows)} />
      </span>
    </div>
  );
}

/** What the user picked in the card of the rows `rows`, by their keys, as one value: the main spelling's key, and the type. */
interface OneValueChoice {
  readonly rows: string;
  readonly main?: string;
  readonly type?: MarkType;
}

const keysOf = (rows: readonly ValueRow[]) => rows.map(({ key }) => key).join();

/** What the rows picked are as one value: their spellings, every place they have, and the main spelling and the type, those `choice` has of these rows or else those offered. */
function asOneValue(rows: readonly ValueRow[], choice: OneValueChoice | undefined) {
  const spellings = rows.flatMap((row) => row.spellings);
  // One that is a merge of spellings already keeps its main one.
  const kept = rows.find(({ merge }) => merge === "one")?.spellings[0];
  const picked = choice?.rows === keysOf(rows) ? choice : undefined;
  const main = spellings.find(({ key }) => key === picked?.main) ?? kept ?? spellings[mainOffered(spellings.map(({ text }) => text))];
  const types = typesOffered(rows.map(({ type }) => type));
  return { spellings, main, types, type: types.find((type) => type === picked?.type) ?? types[0], places: rows.reduce((sum, row) => sum + row.places.length, 0) };
}

/** One value merge: its picture is the choice of the main spelling, with what they become beside it; and the type, where the rows differ in it. */
function OneValueWay({ merging, choice, onChoice }: Pick<MergeCardProps, "merging"> & Pick<Ways, "choice" | "onChoice">) {
  const { rows, mergeAsOne } = merging;
  const { spellings, main, types, type, places } = asOneValue(rows, choice);
  const pick = (picked: Pick<OneValueChoice, "main" | "type">) => onChoice({ rows: keysOf(rows), ...(main && { main: main.key }), ...(type !== undefined && { type }), ...picked });
  const typeName = useId();
  if (main === undefined || type === undefined) return null;
  return (
    <form
      {...optionOf("one", "one", merging)}
      onSubmit={(event) => {
        event.preventDefault();
        mergeAsOne(main, type);
      }}
    >
      <WayTitle kind="one" />
      <fieldset>
        <legend className="mb-0.5 text-xs text-ink-muted">{words.main}</legend>
        <span className="flex items-stretch gap-2 rounded border border-[#dcd2bf] bg-white px-2 py-1 text-[#1f1b16] scheme-light">
          <span className="flex min-w-0 flex-[1.3] flex-col">
            {spellings.map(({ key, text }) => (
              <label key={key} className="flex min-h-6 items-center gap-2 text-xs break-words">
                <input type="radio" name="main-spelling" value={key} checked={key === main.key} onChange={() => pick({ main: key })} className="size-4 shrink-0 accent-[#35588a]" />
                <span className="min-w-0">{text}</span>
              </label>
            ))}
          </span>
          <span aria-hidden="true" className="my-2 w-2.5 shrink-0 rounded-r border border-l-0 border-[#857a69]" />
          <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col justify-center">
            <b className="text-[13px] leading-tight break-words">{main.text}</b>
            <span className="text-xs text-[#5b5347]">{allPlaces(places)}</span>
          </span>
        </span>
      </fieldset>
      <span className="flex items-center gap-2">
        {types.length > 1 && (
          <span role="radiogroup" aria-label={words.type} className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs">
            <span aria-hidden="true" className="text-ink-muted">
              {words.type}
            </span>
            {types.map((each) => (
              <label key={each} className="flex min-h-6 items-center rounded-full border border-field px-2.5 has-checked:border-primary has-checked:bg-primary has-checked:font-semibold has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
                <input type="radio" name={typeName} checked={each === type} onChange={() => pick({ type: each })} className="sr-only" />
                {markTypeLabel(each)}
              </label>
            ))}
          </span>
        )}
        <button type="submit" data-way="one" aria-label={`${mergeNames.one}: ${main.text}, ${allPlaces(places)}`} className="ml-auto shrink-0 rounded-md bg-primary px-3.5 py-1 text-sm font-medium text-white hover:bg-primary/85">
          Merge
        </button>
      </span>
    </form>
  );
}

/** "all 4 places": a one value merge takes every place of each value, whichever was picked. */
const allPlaces = (count: number) => (count === 1 ? "1 place" : `all ${count} places`);

interface ChoicesProps extends Pick<MergeCardProps, "merging" | "texts" | "rows">, Pick<Ways, "choice" | "onChoice"> {
  readonly ways: readonly MergeHow[];
  readonly isPlain: boolean;
}

/** The ways to merge, the likeliest first: One value merge where the values read alike, else last. The first takes the focus as they open. */
function Choices({ ways, isPlain, choice, onChoice, ...card }: ChoicesProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>("input:checked, button[data-way]")?.focus(), []);
  const one = <OneValueWay merging={card.merging} {...{ choice, onChoice }} />;
  const { isAlike } = card.merging;
  return (
    <div ref={ref} role="group" aria-label="How to merge" className="pointer-events-auto flex w-[21rem] max-w-full flex-col gap-1 rounded-lg border border-rule bg-paper-raised p-2 shadow-[0_6px_24px_rgb(31_27_22/0.22)]">
      {isAlike && one}
      {ways.map((how) => (
        <Way key={how} {...{ how, isPlain, ...card }} />
      ))}
      {!isAlike && one}
    </div>
  );
}

interface Ways {
  readonly said: string;
  /** The ways to merge the places picked; undefined while they allow none. */
  readonly ways: readonly MergeHow[] | undefined;
  /** Nothing stands between them, so there is one way, whatever it is called. */
  readonly isPlain: boolean;
  readonly isOpen: boolean;
  readonly setOpen: (open: boolean) => void;
  /** The main spelling and the type picked for a one value merge, which the pill's button makes too. */
  readonly choice: OneValueChoice | undefined;
  readonly onChoice: (choice: OneValueChoice) => void;
}

/** What the pill offers for the picks: its words, and the ways to merge them and whether they show. */
function useWays({ places, rows, takesAll, choose }: Merging, texts: MergeCardProps["texts"]): Ways {
  const [openFor, setOpenFor] = useState<string | undefined>(undefined);
  const [choice, onChoice] = useState<OneValueChoice | undefined>(undefined);
  const picks = places.map(({ id }) => id).join();
  // The ways are those of the picks they were opened for, and stay closed once those change.
  if (openFor !== undefined && openFor !== picks) setOpenFor(undefined);
  const shows = {
    choice,
    onChoice,
    isOpen: openFor === picks,
    // Closed by the user, the ways let go of the one chosen in them; folded away as the picks move, they don't.
    setOpen(open: boolean) {
      setOpenFor(open ? picks : undefined);
      if (!open) choose(undefined);
    },
  };
  const ways = waysOf(places, texts);
  if (ways === "one") return { said: words.one, ways: undefined, isPlain: false, ...shows };
  if (ways === "few") return { said: `${places[0]?.text ?? ""} ${words.others}`, ways: undefined, isPlain: false, ...shows };
  return { said: (takesAll ? takenText(rows, places.length) : undefined) ?? `${places.length} picked`, ways: ways.toReversed(), isPlain: isPlainMerge(ways), ...shows };
}

/** What a merge that takes more than the `picked` places takes: "All 5 places, pages 1–2"; undefined where it takes no more. */
function takenText(rows: readonly ValueRow[], picked: number): string | undefined {
  const places = rows.flatMap((row) => row.places);
  if (places.length === picked) return undefined;
  const pages = [...new Set(places.map(({ page }) => page + 1))].toSorted((a, b) => a - b);
  const [first = 1, last = first] = [pages[0], pages.at(-1)];
  const isRun = pages.length > 1 && last - first === pages.length - 1;
  return `All ${places.length} places${pages.length < 2 ? "" : isRun ? `, pages ${first}–${last}` : `, ${pagesList(pages)}`}`;
}

/**
 * The way the pill's button takes: the one chosen in the card, else the likeliest. Undefined where there is a
 * choice to make: with several ways and none chosen, or while they are open for values that don't read alike.
 */
function wayNow({ chosen, isAlike }: Merging, { ways = [], isOpen }: Ways): MergeWay | undefined {
  const [only, ...others] = ways;
  const picked = isAlike || !isOpen ? chosen : undefined;
  // With one way to merge the places, as on two pages, one chosen before the picks moved gives way to it.
  if (picked !== undefined) return picked === "one" || ways.includes(picked) ? picked : only;
  if (isAlike) return "one";
  return others.length > 0 ? undefined : only;
}

/** What the pill's button does in one press, and its name. */
function quickWay(merging: Merging, offered: Ways): { readonly kind: MergeKind; readonly onMerge: () => void } | undefined {
  const { rows, merge, mergeAsOne } = merging;
  const { isPlain, choice } = offered;
  const way = wayNow(merging, offered);
  if (way === undefined) return undefined;
  if (way !== "one") return { kind: isPlain ? "plain" : way, onMerge: () => merge(way, isPlain) };
  const { main, type } = asOneValue(rows, choice);
  return main === undefined || type === undefined ? undefined : { kind: "one", onMerge: () => mergeAsOne(main, type) };
}

/** The pill's button: the merge chosen, or the likeliest, at once, and an arrow that opens the others; or, where there is a choice, "Merge…", which opens them. */
function MergeButtons({ merging, offered, moreRef }: { readonly merging: Merging; readonly offered: Ways; readonly moreRef: RefObject<HTMLButtonElement | null> }) {
  const quick = quickWay(merging, offered);
  const toggle = { type: "button", ref: moreRef, "aria-expanded": offered.isOpen, onClick: () => offered.setOpen(!offered.isOpen) } as const;
  if (quick === undefined)
    return (
      <button {...toggle} className={`${mergeButton} rounded-full`}>
        Merge…
      </button>
    );
  return (
    <span className="flex shrink-0 gap-px">
      <button type="button" onClick={quick.onMerge} className={`${mergeButton} rounded-l-full pr-2.5`}>
        {mergeNames[quick.kind]}
      </button>
      <button {...toggle} aria-label={words.otherWays} title={words.otherWays} className={`${mergeButton} rounded-r-full pr-2.5 pl-2`}>
        <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 fill-none stroke-current stroke-[2] [stroke-linecap:round] [stroke-linejoin:round] ${offered.isOpen ? "" : "rotate-180"}`}>
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
    </span>
  );
}

/**
 * The pill of the values picked to merge (docs/designs/phased-workbench.md, section 5), at the foot of the pages, clear
 * of what the user picks next. It says how many are picked. Its button does the likeliest merge at once, and names it, with an
 * arrow beside it that opens the others over it; "Merge…" opens them where there is a choice. It is the first thing in the panel after its heading for the keyboard, and stands on the pages.
 */
export function MergeCard({ merging, texts, onNeedText, rows, onCancelled }: MergeCardProps) {
  const { places, cancel } = merging;
  const foot = useFoot();
  const moreRef = useRef<HTMLButtonElement>(null);
  const offered = useWays(merging, texts);
  const { said, ways, isPlain, isOpen, setOpen, choice, onChoice } = offered;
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
      {isOpen && ways !== undefined && <Choices {...{ ways, isPlain, choice, onChoice, merging, texts, rows }} />}
      <div
        // The pointer crosses the lowest way to get here, which it doesn't choose by that.
        onPointerEnter={() => {
          if (isOpen) merging.choose(undefined);
        }}
        className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full border border-field bg-paper-raised py-1.5 pr-1.5 pl-4 text-sm shadow-[0_6px_24px_rgb(31_27_22/0.22)]"
      >
        <span className="min-w-0 truncate">{said}</span>
        {ways !== undefined && <MergeButtons {...{ merging, offered, moreRef }} />}
        <button type="button" aria-label="Cancel" title="Cancel" onClick={leave} className="grid size-7 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper-sunk hover:text-ink">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
    </div>
  );
}

const mergeButton = "shrink-0 bg-primary px-3.5 py-1 font-medium text-white";
