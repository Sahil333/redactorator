import { useEffect, useRef, useState } from "react";
import type { EngineError, Result } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { SessionState, StandInRow } from "../engine/api/state";
import { markTypeLabel } from "../engine/model/markTypes";
import type { Spelling, StandIn } from "../engine/model/standIns";
import { errorText } from "./errors";
import { plural } from "./marks";
import { GroupToggle, groupByType, useFolded, type Folded } from "./TypeGroups";

/** Where a stand-in occurs: "2 places in 1 document". */
export const reachText = ({ reach }: StandInRow) => `${plural(reach.places, "place")} in ${plural(reach.documents, "document")}`;

/** Whether `row`'s stand-in or one of its spellings holds `search`, ignoring case. */
function matches(row: StandInRow, search: string): boolean {
  const wanted = search.trim().toLocaleLowerCase();
  return [row.standIn, ...row.spellings.map(({ text }) => text)].some((text) => text.toLocaleLowerCase().includes(wanted));
}

/** The first step of linking done: the stand-in that survives, and the rows of its type ticked to merge into it. */
interface Choosing {
  readonly survivor: StandInRow;
  readonly ticked: ReadonlySet<StandIn>;
}

/** What a row offers: in the first step, "One value merge"; in the second, a tick box on the other rows of the survivor's type. */
interface RowActions {
  readonly choosing: Choosing | undefined;
  /** The stand-ins that have another row of their type to link. */
  readonly linkable: ReadonlySet<StandIn>;
  onChoose(row: StandInRow): void;
  onTicked(standIn: StandIn, ticked: boolean): void;
  onSplit(row: StandInRow, spelling: Spelling): void;
}

const button = "rounded-md border border-rule px-2.5 py-1 text-xs whitespace-nowrap hover:bg-paper-sunk";

function RowAction({ row, actions }: { readonly row: StandInRow; readonly actions: RowActions }) {
  const { choosing } = actions;
  if (choosing === undefined) {
    return actions.linkable.has(row.standIn) ? (
      <button type="button" data-focus={row.standIn} aria-description={`Writes other stand-ins as ${row.standIn}.`} onClick={() => actions.onChoose(row)} className={button}>
        One value merge
      </button>
    ) : null;
  }
  if (row.standIn === choosing.survivor.standIn) return <span className="text-xs font-medium">Linking into this</span>;
  if (row.type !== choosing.survivor.type) return null;
  return (
    <input
      type="checkbox"
      data-focus={row.standIn}
      aria-label={`Link ${row.standIn} into ${choosing.survivor.standIn}`}
      checked={choosing.ticked.has(row.standIn)}
      onChange={(event) => actions.onTicked(row.standIn, event.currentTarget.checked)}
      className="size-4 accent-accent"
    />
  );
}

/** A row's spellings, its own first; each of the others has "Split off" outside the choosing, but one that a merge in a document's list brings, which is taken apart there. */
function Spellings({ row, actions }: { readonly row: StandInRow; readonly actions: RowActions }) {
  return (
    <ul className="flex flex-col gap-1">
      {row.spellings.map((spelling, index) => (
        <li key={spelling.key} className="flex items-baseline gap-3 break-words">
          <span>{spelling.text}</span>
          {index === 0 && row.spellings.length > 1 && <span className="text-xs text-ink-muted">main</span>}
          {index > 0 && spelling.isMerged !== true && actions.choosing === undefined && (
            <button type="button" aria-label={`Split off ${spelling.text}`} onClick={() => actions.onSplit(row, spelling)} className={button}>
              Split off
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The stand-ins under a header row per type, each group folding under its button. */
function Rows({ rows, actions, folded }: { readonly rows: readonly StandInRow[]; readonly actions: RowActions; readonly folded: Folded }) {
  return (
    <table className="w-full border-collapse text-left">
      <thead className="text-xs text-ink-muted">
        <tr className="border-b border-rule">
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Stand-in
          </th>
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Spellings
          </th>
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Type
          </th>
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Where
          </th>
          <th scope="col" className="py-1.5 font-normal">
            <span className="sr-only">Linking</span>
          </th>
        </tr>
      </thead>
      {groupByType(rows, ({ type }) => type).map((group) => {
        const open = folded.isOpen(group.type);
        return (
          <tbody key={group.type}>
            <tr data-group="" className="border-b border-rule">
              <th scope="colgroup" colSpan={5} className="pt-3 pb-1 text-xs font-semibold text-ink-muted">
                <GroupToggle group={group} open={open} onToggle={() => folded.toggle(group.type)} />
              </th>
            </tr>
            {open &&
              group.rows.map((row) => (
                <tr key={row.standIn} className={`border-b border-rule align-top ${row.standIn === actions.choosing?.survivor.standIn ? "bg-paper-sunk" : ""}`}>
                  <th scope="row" className="py-2 pr-4 font-mono text-[13px] font-normal">
                    {row.standIn}
                  </th>
                  <td className="py-2 pr-4">
                    <Spellings row={row} actions={actions} />
                  </td>
                  <td className="py-2 pr-4">{markTypeLabel(row.type)}</td>
                  <td className="py-2 pr-4 text-ink-muted">{reachText(row)}</td>
                  <td className="py-2">
                    <RowAction row={row} actions={actions} />
                  </td>
                </tr>
              ))}
          </tbody>
        );
      })}
    </table>
  );
}

/** The second step of linking: what to do, how many are ticked, the confirm, and the way out without linking. */
function ChoosingBar({ choosing, onLink, onLeave }: { readonly choosing: Choosing; readonly onLink: () => void; readonly onLeave: () => void }) {
  const into = choosing.survivor.standIn;
  return (
    <div role="group" aria-label={`Linking into ${into}`} className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-rule bg-paper py-3">
      <p className="mr-auto">Tick the stand-ins to link into {into}.</p>
      <button type="button" data-focus="leave" aria-keyshortcuts="Escape" onClick={onLeave} className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk">
        Cancel
      </button>
      <button
        type="button"
        disabled={choosing.ticked.size === 0}
        onClick={onLink}
        className="rounded-md bg-primary px-3.5 py-1.5 text-white hover:bg-primary/85 disabled:opacity-40 disabled:hover:bg-primary"
      >
        Link {plural(choosing.ticked.size, "stand-in")} into {into}
      </button>
    </div>
  );
}

/** The choosing as the rows are now: none once its survivor has no row, and only ticks on rows of its type that are still there. */
function choosingIn(rows: readonly StandInRow[], survivor: StandIn | undefined, ticked: ReadonlySet<StandIn>): Choosing | undefined {
  const kept = rows.find((row) => row.standIn === survivor);
  if (kept === undefined) return undefined;
  const offered = new Set(rows.filter((row) => row.type === kept.type && row.standIn !== kept.standIn).map((row) => row.standIn));
  return { survivor: kept, ticked: new Set([...ticked].filter((standIn) => offered.has(standIn))) };
}

/** Each stand-in that shares its type with another row. */
function linkableIn(rows: readonly StandInRow[]): ReadonlySet<StandIn> {
  const counts = new Map<string, number>();
  for (const { type } of rows) counts.set(type, (counts.get(type) ?? 0) + 1);
  return new Set(rows.filter(({ type }) => (counts.get(type) ?? 0) > 1).map(({ standIn }) => standIn));
}

/** How many stand-ins the search shows, for a screen reader; on screen only when it shows none. */
function SearchCount({ shown }: { readonly shown: number }) {
  return (
    <p aria-live="polite" className={shown === 0 ? "text-ink-muted" : "sr-only"}>
      {shown === 0 ? "No stand-in or spelling matches this search." : `${plural(shown, "stand-in")} shown.`}
    </p>
  );
}

/**
 * Where focus goes once the rows are drawn again, as the control that had it is gone: `focusNext`
 * names a row's control by its stand-in, or Cancel; the search box takes it when that row has none.
 */
function useFocusNext() {
  const tab = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string>(undefined);
  useEffect(() => {
    const wanted = focusNext.current;
    if (wanted === undefined) return;
    focusNext.current = undefined;
    (tab.current?.querySelector<HTMLElement>(`[data-focus="${wanted}"]`) ?? tab.current?.querySelector<HTMLElement>('input[type="search"]'))?.focus();
  });
  return { tab, focusNext };
}

/**
 * The Stand-ins tab: one row for each stand-in in use, under its type, with its spellings, its type
 * and where it occurs, and a search box that filters them by stand-in or by spelling. Linking takes two steps:
 * "One value merge" picks the stand-in that survives, then the other rows of its type are
 * ticked and confirmed; Cancel or Escape leaves without linking. A spelling that is not the
 * stand-in's own has "Split off". A screen reader is told each step, and what a link or a split did.
 */
export function StandInsTab({ rows, session }: { readonly rows: SessionState["standIns"]; readonly session: Session }) {
  const [search, setSearch] = useState("");
  const [survivor, setSurvivor] = useState<StandIn>();
  const [ticked, setTicked] = useState<ReadonlySet<StandIn>>(new Set());
  const [said, setSaid] = useState("");
  const [error, setError] = useState<EngineError>();
  const { tab, focusNext } = useFocusNext();

  // Kept here, so a search that shows no row leaves the groups folded as they were.
  const linking = rows === "unreadable" ? undefined : rows.find((row) => row.standIn === survivor);
  const folded = useFolded(linking && [linking.type]);

  if (rows === "unreadable") return <p className="m-auto max-w-md p-8 text-ink-muted">{errorText({ code: "stand-ins-unreadable" })}</p>;
  if (rows.length === 0) return <p className="m-auto max-w-md p-8 text-ink-muted">Stand-ins are given when you first view or download a pseudonymised file.</p>;
  const shown = rows.filter((row) => matches(row, search));
  const choosing = choosingIn(rows, survivor, ticked);

  /** Ends the choosing, says `done` and moves focus to `focusOn`'s control. */
  function end(done: string, focusOn: string) {
    setSurvivor(undefined);
    setTicked(new Set());
    setError(undefined);
    setSaid(done);
    focusNext.current = focusOn;
  }

  /** After a link or a split: what it did, or why it was refused. */
  function finish(result: Result<void>, done: string, focusOn: string) {
    if (result.ok) end(done, focusOn);
    else setError(result.error);
  }

  const actions: RowActions = {
    choosing,
    linkable: linkableIn(rows),
    onChoose(row) {
      setSurvivor(row.standIn);
      setTicked(new Set());
      setError(undefined);
      setSaid(`Tick the stand-ins to link into ${row.standIn}.`);
      const first = shown.find((each) => each.type === row.type && each.standIn !== row.standIn);
      focusNext.current = first?.standIn ?? "leave";
    },
    onTicked(standIn, on) {
      setTicked((current) => new Set(on ? [...current, standIn] : [...current].filter((each) => each !== standIn)));
    },
    onSplit(row, spelling) {
      finish(session.standIns.split(row.type, spelling.key), `${spelling.text} is split off ${row.standIn}.`, row.standIn);
    },
  };

  function leave() {
    if (choosing !== undefined) end("Nothing was linked.", choosing.survivor.standIn);
  }

  function link() {
    if (choosing === undefined) return;
    const { survivor: into, ticked: others } = choosing;
    finish(session.standIns.link(into.standIn, [...others]), `Linked ${plural(others.size, "stand-in")} into ${into.standIn}.`, into.standIn);
  }

  return (
    <div
      ref={tab}
      onKeyDown={(event) => {
        if (event.key === "Escape") leave();
      }}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6"
    >
      <h2 className="font-display text-base font-semibold">Stand-ins</h2>
      <input
        type="search"
        aria-label="Search stand-ins"
        placeholder="Stand-in or spelling"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        className="h-8 w-72 shrink-0 rounded border border-field bg-field-fill px-2"
      />
      <SearchCount shown={shown.length} />
      <p role="status" className="sr-only">
        {said}
      </p>
      {error !== undefined && (
        <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2">
          {errorText(error)}
        </p>
      )}
      {shown.length > 0 && <Rows rows={shown} actions={actions} folded={folded} />}
      {choosing !== undefined && <ChoosingBar choosing={choosing} onLink={link} onLeave={leave} />}
    </div>
  );
}
