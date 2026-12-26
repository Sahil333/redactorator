import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PlacedImage } from "../engine/model/document";
import type { Mark } from "../engine/model/marks";
import type { MarkType } from "../engine/model/markTypes";
import type { Phase } from "../engine/model/project";
import { plural } from "./marks";
import { ReviewRow, type PageTexts, type RowShared } from "./ReviewRow";
import { groupName, newFirst, ReviewSection } from "./ReviewSection";
import type { PanelWidth } from "./Splitter";
import { TickBox } from "./TickBox";
import { TypeGroups, useFolded, type Folded } from "./TypeGroups";
import type { OpenReview } from "./useFindings";
import { rowSections, useGateInView, type OpenValues, type Review, type RowSection, type ValueRow } from "./useReview";

export const reviewPanelWidth: PanelWidth = { initial: 288, min: 240, max: 480 };

/** The section of the list a stage's findings stand in. */
const sectionStage = { pattern: "patterns", model: "model", manual: undefined } as const satisfies Record<RowSection, unknown>;

interface ReviewPanelProps extends PageTexts, OpenValues {
  readonly phase: Phase;
  /** Whether the values can be changed now. */
  readonly canEdit: boolean;
  /** Why they can't while the cleaned pages show, said under the heading. */
  readonly locked: string | undefined;
  readonly images: readonly PlacedImage[] | undefined;
  readonly labelling: boolean;
  /** The gate at the top of the list; undefined while it does not show. */
  readonly gate: ReactNode | undefined;
}

interface HeadingProps extends Pick<ReviewPanelProps, "canEdit" | "locked"> {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly rows: readonly ValueRow[];
  readonly approved: boolean;
  readonly onTickAll: Review["tickAll"];
}

/** The panel's name, with the box for every value, and how many there are: "13", or "14 values, 3 new". */
function Heading({ headingRef, rows, approved, canEdit, locked, onTickAll }: HeadingProps) {
  const isNew = rows.filter((row) => row.isNew).length;
  const places = rows.flatMap((row) => row.places);
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-rule px-4 pt-3.5 pb-2.5 has-[h2:focus-visible]:outline-2 has-[h2:focus-visible]:-outline-offset-2 has-[h2:focus-visible]:outline-accent">
        {!approved && rows.length > 0 && (
          <TickBox
            aria-label="Hide every value"
            all={places.every(({ ticked }) => ticked)}
            some={places.some(({ ticked }) => ticked)}
            disabled={!canEdit}
            onTick={onTickAll}
            className="size-4 shrink-0 accent-mark disabled:opacity-40"
          />
        )}
        <h2 ref={headingRef} tabIndex={-1} className="flex-1 font-display text-lg font-semibold outline-none">
          Values
        </h2>
        {rows.length > 0 && (
          <span className="text-xs text-ink-muted">
            {isNew === 0 ? rows.length : `${plural(rows.length, "value")}, ${isNew} new`}
            {isNew === 0 && <span className="sr-only"> {rows.length === 1 ? "value" : "values"}</span>}
          </span>
        )}
      </div>
      {locked !== undefined && <p className="border-b border-rule px-4 py-2 text-xs text-ink-muted">{locked}</p>}
    </>
  );
}

/**
 * The bar over the rows while findings are picked to merge (docs/designs/merge-findings.md): how
 * many are picked, Merge, which says why when it can't merge them, and Clear. It stays in view as the list scrolls.
 */
function MergeBar({ review, canEdit, onCleared }: { readonly review: OpenReview; readonly canEdit: boolean; readonly onCleared: () => void }) {
  const { picks, mergeRefusal } = review;
  return (
    <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-rule bg-accent-wash px-4 py-2">
      <span className="flex-1 text-sm font-semibold text-accent">{picks.length} picked</span>
      <button
        type="button"
        disabled={!canEdit || mergeRefusal !== undefined}
        title={mergeRefusal}
        aria-description={mergeRefusal}
        onClick={review.merge}
        className="min-h-6 shrink-0 rounded-md bg-accent px-3 py-1 text-sm font-semibold whitespace-nowrap text-paper-raised enabled:hover:bg-accent/85 disabled:opacity-40"
      >
        Merge
      </button>
      <button
        type="button"
        onClick={() => {
          review.clearPicks();
          onCleared();
        }}
        className="min-h-6 shrink-0 rounded-md border border-rule bg-paper-raised px-3 py-1 text-sm whitespace-nowrap hover:bg-paper-sunk"
      >
        Clear
      </button>
    </div>
  );
}

/** The heading last scrolled past in `list`: its section, and its type with how many there are. */
function headingPast(list: HTMLElement): { readonly section: string | undefined; readonly type: string | undefined } | undefined {
  if (list.scrollTop < 3) return undefined;
  const line = list.getBoundingClientRect().top + 22;
  const past = [...list.querySelectorAll<HTMLElement>("[data-list-heading]")].filter((heading) => heading.closest("#proposal-gate") === null && heading.getBoundingClientRect().top < line).at(-1);
  if (past === undefined) return undefined;
  return { section: past.closest<HTMLElement>("[data-section]")?.dataset.section, type: past.dataset.listHeading === "type" ? (past.textContent ?? undefined) : undefined };
}

/** The one line at the top of the list as it scrolls, which says where in it the user is: "Pattern › Phone · 15". The headings themselves scroll away. */
function WhereLine({ listRef }: { readonly listRef: RefObject<HTMLElement | null> }) {
  const [at, setAt] = useState<ReturnType<typeof headingPast>>(undefined);
  const measure = () => {
    const now = listRef.current === null ? undefined : headingPast(listRef.current);
    setAt((was) => (was?.section === now?.section && was?.type === now?.type && (was === undefined) === (now === undefined) ? was : now));
  };
  // The rows above can change with no scroll, so it is measured after each change too.
  useEffect(measure);
  useEffect(() => {
    const list = listRef.current;
    list?.addEventListener("scroll", measure, { passive: true });
    return () => list?.removeEventListener("scroll", measure);
  }, [listRef]);
  return (
    <div aria-hidden="true" className="sticky top-0 z-10 h-0">
      {at !== undefined && (
        <p data-where-line="" className="h-9 truncate border-b border-rule bg-paper-sunk px-4 text-xs leading-9 text-ink-muted">
          {at.section !== undefined && <b className="text-ink">{at.section}</b>}
          {at.section !== undefined && at.type !== undefined && " › "}
          {at.type}
        </p>
      )}
    </div>
  );
}

/**
 * Where focus goes once the rows are drawn again: after a removal, the row now in the removed one's
 * place, or the heading; after a retype, the row's type control or ⋯ button in its new group. Call `removing`
 * with the row's place among the rows shown just before it is removed, and `retyping` with its key.
 */
function useFocusAfterChange(rows: readonly ValueRow[], headingRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLElement | null>) {
  const after = useRef<{ readonly removed: number } | { readonly retyped: string } | undefined>(undefined);
  useEffect(() => {
    const wanted = after.current;
    if (wanted === undefined) return;
    after.current = undefined;
    const shown = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    if ("retyped" in wanted) {
      const row = shown.find((each) => each.dataset.row === wanted.retyped);
      (row?.querySelector<HTMLElement>("[data-retype]") ?? row?.querySelector<HTMLElement>("[aria-haspopup=menu]"))?.focus();
      return;
    }
    (shown[Math.min(wanted.removed, shown.length - 1)]?.querySelector("a") ?? headingRef.current)?.focus();
  }, [rows, headingRef, listRef]);
  return {
    removing: (key: string) => {
      const shown = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
      after.current = { removed: shown.findIndex((each) => each.dataset.row === key) };
    },
    retyping: (key: string) => {
      after.current = { retyped: key };
    },
  };
}

/** Focus left nowhere as the phase, or a run, takes away the control that had it goes to the panel's heading. */
function useFocusAfterPhase(headingRef: RefObject<HTMLElement | null>, phase: Phase, isRunning: boolean) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (document.activeElement === document.body) headingRef.current?.focus();
  }, [headingRef, phase, isRunning]);
}

/** What the panel says while it lists nothing. */
const emptyText = (phase: Phase) => (phase === "auto" ? "Run Auto, or select text to mark it." : "Nothing listed. Select text to mark it.");

interface RowListProps {
  readonly rows: readonly ValueRow[];
  readonly shared: RowShared;
  readonly found: OpenReview | undefined;
  /** The keys of the findings picked to merge. */
  readonly picks: ReadonlySet<string>;
  readonly highlighted: Mark["id"] | undefined;
  readonly changes: ReturnType<typeof useRowChanges>;
}

function RowList({ rows, shared, found, picks, highlighted, changes }: RowListProps) {
  return (
    <ul>
      {rows.map((row) => (
        <ReviewRow
          key={row.key}
          row={row}
          shared={shared}
          at={shared.review.selectedIn(row)}
          highlighted={row.marks.some(({ id }) => id === highlighted)}
          picked={picks.has(row.key)}
          onPick={found === undefined || row.finding === undefined ? undefined : () => found.pick(row.key)}
          pickedByPointer={changes.pointerPick === row.key}
          onRetype={(type, byPointer) => changes.retype(row, type, byPointer)}
          onRemove={() => changes.remove(row)}
        />
      ))}
    </ul>
  );
}

const hasNothing = (rows: readonly ValueRow[], gate: ReactNode, { stages }: OpenValues["findings"]) => rows.length === 0 && gate === undefined && stages.length === 0;

/** The review while findings in it are picked to merge. */
const mergingIn = ({ review }: OpenValues["findings"]) => (review !== undefined && review.picks.length > 0 ? review : undefined);

/** Which sections and types are folded; those of the row selected open. */
function useGroups({ rows, selectedIn }: Review, approved: boolean): Folded {
  const selected = rows.find((row) => selectedIn(row) !== undefined);
  return useFolded(selected && (approved ? [selected.type] : [selected.section, groupName(selected.section, selected.type)]));
}

/** Retyping and removing a row: where focus goes after, and the group a retyped row moves to, which opens. */
function useRowChanges(review: Review, approved: boolean, openGroup: (name: string) => void, refocus: ReturnType<typeof useFocusAfterChange>) {
  const [pointerPick, setPointerPick] = useState<string>();
  return {
    /** The row whose type was last picked with the pointer. */
    pointerPick,
    retype(row: ValueRow, type: MarkType, byPointer: boolean) {
      // A type it already has moves nothing, and leaves no focus to move later.
      if (type !== row.type) {
        openGroup(approved ? type : groupName(row.section, type));
        refocus.retyping(row.key);
      }
      setPointerPick(byPointer ? row.key : undefined);
      review.retype(row, type);
    },
    remove(row: ValueRow) {
      refocus.removing(row.key);
      review.remove(row);
    },
  };
}

interface GroupsProps {
  readonly rows: readonly ValueRow[];
  readonly approved: boolean;
  readonly stages: OpenValues["findings"]["stages"];
  readonly folded: Folded;
  readonly children: (rows: readonly ValueRow[]) => ReactNode;
}

/** The rows by type in the three sections, or, of an approved document, by type alone. */
function Groups({ rows, approved, stages, folded, children }: GroupsProps) {
  if (approved)
    return (
      <TypeGroups groups={newFirst(rows)} folded={folded} heading="h3">
        {children}
      </TypeGroups>
    );
  return rowSections.map((section) => (
    <ReviewSection key={section} section={section} rows={rows.filter((row) => row.section === section)} stage={stages.find(({ stage }) => stage === sectionStage[section])} folded={folded}>
      {children}
    </ReviewSection>
  ));
}

interface ValueListProps {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly gate: ReactNode;
  /** The review while findings in it are picked to merge. */
  readonly merging: OpenReview | undefined;
  readonly canEdit: boolean;
  readonly onCleared: () => void;
  readonly children: ReactNode;
}

/** What scrolls: the gate, then the rows; under the line that says where it is, or the merge bar while findings are picked. */
function ValueList({ listRef, gate, merging, canEdit, onCleared, children }: ValueListProps) {
  return (
    <div
      ref={listRef}
      onKeyDown={(event) => {
        // The type picker takes its own Escape.
        if (event.key === "Escape" && !event.defaultPrevented) merging?.clearPicks();
      }}
      // What a scroll brings into view stands clear of the line at the top.
      className="min-h-0 flex-1 scroll-pt-9 overflow-y-auto"
    >
      {merging === undefined && <WhereLine listRef={listRef} />}
      {gate}
      {merging !== undefined && <MergeBar review={merging} canEdit={canEdit} onCleared={onCleared} />}
      {children}
    </div>
  );
}

/**
 * The open document's values (docs/designs/phased-workbench.md, section 3): one row for each,
 * whichever way it was found or marked, in three sections, Pattern, Model and Manual, by type
 * inside each; an approved document's by type alone. The box beside the heading ticks or unticks them
 * all. The gate, when it shows, is at the top of the list.
 */
export function ReviewPanel({ review, marking, findings, phase, canEdit, locked, images, labelling, gate, texts, onNeedText }: ReviewPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { rows } = review;
  const approved = phase === "approved";
  const isRunning = findings.lock?.kind === "running";
  const folded = useGroups(review, approved);
  const changes = useRowChanges(review, approved, (name) => folded.open([name]), useFocusAfterChange(rows, headingRef, listRef));
  useFocusAfterPhase(headingRef, phase, isRunning);
  useGateInView(listRef, gate !== undefined, isRunning);

  const found = findings.review;
  const picks = new Set(found?.picks.map(({ key }) => key));
  const shared: RowShared = {
    review,
    canEdit,
    approved,
    typeOptions: marking.typeOptions,
    images,
    marks: marking.marks,
    labelling,
    onHighlight: marking.highlight,
    texts,
    onNeedText,
  };

  return (
    <aside aria-label="Values" data-tour="values" className="flex min-h-0 flex-1 flex-col">
      <Heading headingRef={headingRef} rows={rows} approved={approved} canEdit={canEdit} locked={locked} onTickAll={review.tickAll} />
      <p className="sr-only" aria-live="polite">
        {found?.pickSaid}
      </p>
      {hasNothing(rows, gate, findings) ? (
        <p className="px-4 py-3 text-ink-muted">{emptyText(phase)}</p>
      ) : (
        <ValueList listRef={listRef} gate={gate} merging={mergingIn(findings)} canEdit={canEdit} onCleared={() => headingRef.current?.focus()}>
          <Groups rows={rows} approved={approved} stages={findings.stages} folded={folded}>
            {(grouped) => <RowList rows={grouped} highlighted={marking.highlighted} {...{ shared, found, picks, changes }} />}
          </Groups>
        </ValueList>
      )}
    </aside>
  );
}
