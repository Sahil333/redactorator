import { use, useDeferredValue, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { keyOf } from "../engine/model/match";
import type { Mark } from "../engine/model/marks";
import { markTypeLabel, type MarkTypeOption } from "../engine/model/markTypes";
import { plural } from "./marks";
import { longEnough, search, SHORTEST_SEARCH, type SearchMatch, type SearchResult } from "./search";
import type { Drawn, Shown } from "./SearchMatches";
import { stepArrows, StepArrow, stepFrom } from "./PlaceSteps";
import { IsText } from "./TextSheet";
import { TypePicker } from "./TypePicker";
import { FIND_FIELD_ID, type FindBar } from "./useFindBar";
import type { Marks } from "./useMarks";

/** Where the search's text sits in the open document, and the match stepped to. */
interface Search {
  readonly query: string;
  /** The matches are those of the text typed, not yet of an earlier one. */
  readonly settled: boolean;
  readonly setQuery: (query: string) => void;
  readonly result: SearchResult;
  readonly at: number | undefined;
  readonly step: (by: number) => void;
}

/** The pages' text the search reads, those that could not be read, and the call that asks for every page's. */
interface Reading {
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  readonly unreadable: ReadonlySet<PageIndex>;
  readonly readAll: () => void;
}

const sameMatch = (a: Pick<SearchMatch, "page" | "start">, b: Pick<SearchMatch, "page" | "start">) => a.page === b.page && a.start === b.start;

/**
 * The search of the open document while the bar is open: every page's text is asked for once it
 * opens; the matches follow the text typed, deferred so typing stays quick.
 */
export function useSearch(bar: FindBar, pages: readonly PageModel[], reading: Reading, marks: readonly Mark[]): Search {
  const [query, setTyped] = useState(bar.last);
  const [current, setCurrent] = useState<SearchMatch | undefined>(undefined);
  const isOpen = bar.open;
  // Reopened, the bar has no match stepped to.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setCurrent(undefined);
  }
  const shown = useDeferredValue(query);
  const { texts, unreadable } = reading;
  const result = useMemo(() => search(pages, { texts, unreadable }, shown, marks), [pages, texts, unreadable, shown, marks]);
  const found = current === undefined ? -1 : result.matches.findIndex((match) => sameMatch(match, current));
  const at = found === -1 ? undefined : found;
  const readAll = useEffectEvent(reading.readAll);
  useEffect(() => {
    if (isOpen) readAll();
  }, [isOpen]);
  return {
    query,
    settled: shown === query,
    setQuery(next) {
      setTyped(next);
      setCurrent(undefined);
      bar.onQuery(next);
    },
    result,
    at,
    step(by) {
      const { matches } = result;
      setCurrent(matches[stepFrom(at, by, matches.length)]);
    },
  };
}

/**
 * What each page draws of a search, by page: every match no mark covers, and the one stepped to;
 * nothing while the bar is closed.
 */
export function shownOf(bar: FindBar, { result, at }: Search): Shown {
  const shown = new Map<PageIndex, Drawn[]>();
  if (!bar.open) return shown;
  result.matches.forEach((match, index) => {
    const current = index === at;
    if (match.marked && !current) return;
    const onPage = shown.get(match.page);
    if (onPage === undefined) shown.set(match.page, [{ match, current }]);
    else onPage.push({ match, current });
  });
  return shown;
}

const matchesText = (count: number) => `${count} ${count === 1 ? "match" : "matches"}`;

/** "2 of 4 · 1 marked", "4 matches · 1 marked", "No matches", with "so far" while pages are being read. */
function countText({ matches, unread }: SearchResult, at: number | undefined, marked: number): string {
  const soFar = unread > 0 ? " so far" : "";
  const counted = at !== undefined ? `${at + 1} of ${matches.length}` : matches.length === 0 ? `No matches${soFar}` : `${matchesText(matches.length)}${soFar}`;
  return marked === 0 ? counted : `${counted} · ${marked} marked`;
}

/** What the count line says for `query`: nothing before anything is typed. */
function lineFor(query: string, search: Search, marked: number): string {
  if (query.trim() === "") return "";
  if (!longEnough(query)) return `Type at least ${SHORTEST_SEARCH} characters.`;
  if (keyOf(query) === "") return "Type a letter or a digit.";
  return countText(search.result, search.at, marked);
}

/** What the bar says of a document's pages: why Mark all waits, and where a match is; and of a text, which has none. */
const pagesSay = { waiting: "Wait until every page is read.", on: (page: PageIndex) => `, page ${page + 1}` } as const;
const textSays = { waiting: "Wait until the text is read.", on: () => "" } as const;

interface SearchBarProps {
  readonly bar: FindBar;
  /** Why Mark all can't mark while the cleaned pages show. */
  readonly locked: string | undefined;
  readonly search: Search;
  readonly marks: Pick<Marks, "typeOptions" | "lastType" | "addAll">;
  /** Whether the pages take marks now: the original pages, with the engine free. */
  readonly canMark: boolean;
}

const buttonStyle = "grid size-7 shrink-0 place-items-center rounded text-ink enabled:hover:bg-paper-sunk disabled:opacity-40";

/**
 * The find bar over the pages (docs/designs/search-and-mark.md): the text to find, the count, the
 * steps through the matches, the type and Mark all, and close. Enter and Shift+Enter step, Escape
 * closes and gives focus back to where it was.
 */
export function SearchBar({ bar, locked, search, marks, canMark }: SearchBarProps) {
  const fieldRef = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const [returnTo] = useState(() => document.activeElement);
  const { result, at, query } = search;
  useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, []);

  function close() {
    if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    bar.onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (result.matches.length > 0) search.step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  const unmarked = result.matches.filter((match) => !match.marked);
  const says = use(IsText) ? textSays : pagesSay;
  const why = locked ?? (result.unread > 0 ? says.waiting : undefined);
  const line = lineFor(query, search, result.matches.length - unmarked.length);
  const page = at === undefined ? undefined : result.matches[at]?.page;
  return (
    <div role="search" aria-label="Find in this document" className="absolute top-3 right-6 z-20 w-136 max-w-[calc(100%-3rem)] rounded-md border border-rule bg-paper-raised p-1.5 shadow-[0_2px_8px_rgb(31_27_22/0.12)]">
      <div className="flex items-center gap-1">
        <input
          ref={fieldRef}
          id={FIND_FIELD_ID}
          type="search"
          aria-label="Find"
          aria-describedby={helpId}
          placeholder="Find in this document"
          value={query}
          onChange={(event) => search.setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-7 min-w-0 flex-1 rounded border border-field bg-field-fill px-2 placeholder:text-ink-muted"
        />
        <span className="shrink-0 px-1 text-xs whitespace-nowrap text-ink-muted tabular-nums">{line}</span>
        {[stepArrows.previous, stepArrows.next].map((arrow) => (
          <button
            key={arrow.label}
            type="button"
            aria-label={`${arrow.label} match`}
            title={`${arrow.label} match`}
            disabled={result.matches.length === 0}
            onClick={() => search.step(arrow.by)}
            className={buttonStyle}
          >
            <StepArrow path={arrow.path} />
          </button>
        ))}
        <MarkAll marks={marks} unmarked={unmarked} query={query} why={why} disabled={!canMark || why !== undefined || unmarked.length === 0 || !search.settled} />
        <button type="button" aria-label="Close find" title="Close find" onClick={close} className={buttonStyle}>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
            <path d="m4 4 8 8 M12 4l-8 8" />
          </svg>
        </button>
      </div>
      {result.withoutText > 0 && (
        <p className="px-1 pt-1 text-xs text-ink-muted">
          {result.withoutText === 1 ? "1 page has" : `${result.withoutText} pages have`} no text to search.
        </p>
      )}
      <p id={helpId} className="sr-only">
        Enter goes to the next match, Shift+Enter to the previous one, Escape closes.
      </p>
      <p aria-live="polite" className="sr-only">
        {at === undefined || page === undefined ? line : `Match ${at + 1} of ${result.matches.length}${says.on(page)}`}
      </p>
    </div>
  );
}

interface MarkAllProps {
  readonly marks: SearchBarProps["marks"];
  /** The matches no mark covers, which it marks. */
  readonly unmarked: readonly SearchMatch[];
  /** The text searched for: what was said of a Mark all is said only while it stays. */
  readonly query: string;
  readonly why: string | undefined;
  readonly disabled: boolean;
}

/**
 * The type the marks get, which opens the type picker and starts at the last type used, and Mark
 * all, named by how many it marks; a screen reader hears what it marked.
 */
function MarkAll({ marks, unmarked, query, why, disabled }: MarkAllProps) {
  const [type, setType] = useState(() => marks.typeOptions.find((option) => option.id === marks.lastType) ?? marks.typeOptions[0]);
  const [choosing, setChoosing] = useState(false);
  // Each Mark all is counted, and every other one ends in a no-break space, so the same words said twice change the region and are heard twice.
  const [said, setSaid] = useState<{ readonly text: string; readonly query: string; readonly count: number } | undefined>(undefined);
  if (type === undefined) return null;
  const count = unmarked.length;
  const label = count === 0 ? "Mark all" : `Mark ${count}`;

  function mark(as: MarkTypeOption) {
    const marked = marks.addAll(
      unmarked.map(({ page, start, end }) => ({ kind: "text", pieces: [{ page, start, end }] })),
      as,
    );
    if (marked > 0) setSaid((last) => ({ text: `Marked ${plural(marked, "place")} as ${as.label}.`, query, count: (last?.count ?? 0) + 1 }));
  }

  return (
    <div className="relative flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label={`Type for the marks: ${type.label}`}
        title="Type for the marks"
        onClick={() => setChoosing(true)}
        className="h-7 max-w-32 shrink-0 truncate rounded border border-field bg-field-fill px-2 text-left text-xs hover:bg-paper-sunk"
      >
        {markTypeLabel(type.id)} ▾
      </button>
      <button
        type="button"
        aria-label={count === 0 ? "Mark all" : `Mark ${matchesText(count)} as ${type.label}`}
        aria-description={why}
        title={why ?? label}
        disabled={disabled}
        onClick={() => mark(type)}
        className="h-7 shrink-0 rounded-md border border-ink px-2.5 hover:bg-paper-sunk disabled:opacity-40"
      >
        {label}
      </button>
      {choosing && (
        <div className="absolute top-full right-0 z-10 mt-2.5">
          <TypePicker
            label="Type for the marks"
            options={marks.typeOptions}
            initial={type.id}
            onPick={(picked) => {
              setChoosing(false);
              setType(picked);
            }}
            onCancel={() => setChoosing(false)}
          />
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {said?.query === query ? `${said.text}${said.count % 2 === 0 ? "\u00a0" : ""}` : ""}
      </p>
    </div>
  );
}
