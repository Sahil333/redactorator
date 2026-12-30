import { use, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import type { PlacedImage } from "../engine/model/document";
import type { Mark } from "../engine/model/marks";
import type { MarkType } from "../engine/model/markTypes";
import { rowSections } from "../engine/model/places";
import type { Phase } from "../engine/model/project";
import { stageSources } from "../engine/model/settle";
import { plural } from "./marks";
import { MergeCard } from "./MergeCard";
import { hindiNotSearched } from "./errors";
import { PanelNotice } from "./RunNotices";
import { ReviewRow, type PageTexts, type RowShared } from "./ReviewRow";
import { groupName, newFirst, ReviewSection } from "./ReviewSection";
import type { PanelWidth } from "./Splitter";
import { IsText } from "./TextSheet";
import { TickBox } from "./TickBox";
import { Chevron, TypeGroups, useFolded, type Folded } from "./TypeGroups";
import { useGateInView, type OpenValues, type Review, type ValueRow } from "./useReview";

export const reviewPanelWidth: PanelWidth = { initial: 288, min: 240, max: 480 };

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

interface RowListProps {
  readonly rows: readonly ValueRow[];
  readonly shared: RowShared;
  readonly highlighted: Mark["id"] | undefined;
  readonly changes: ReturnType<typeof useRowChanges>;
}

function RowList({ rows, shared, highlighted, changes }: RowListProps) {
  return (
    <ul>
      {rows.map((row) => (
        <ReviewRow
          key={row.key}
          row={row}
          shared={shared}
          at={shared.review.selectedIn(row)}
          highlighted={row.marks.some(({ id }) => id === highlighted)}
          pickedByPointer={changes.pointerPick === row.key}
          onRetype={(type, byPointer) => changes.retype(row, type, byPointer)}
          onRemove={() => changes.remove(row)}
          onSplit={() => changes.split(row)}
        />
      ))}
    </ul>
  );
}

/** What the panel says while it lists nothing; undefined when there is something to list. */
function emptyText({ rows, removed }: Review, gate: ReactNode, { stages }: OpenValues["findings"], phase: Phase): string | undefined {
  if (rows.length > 0 || (removed.length > 0 && phase !== "approved") || gate !== undefined || stages.length > 0) return undefined;
  return phase === "auto" ? "Run Auto, or select text to mark it." : "Nothing listed. Select text to mark it.";
}

/** Which sections and types are folded; those of the row selected open. */
function useGroups({ rows, selectedIn }: Review, approved: boolean): Folded {
  const selected = rows.find((row) => selectedIn(row) !== undefined);
  return useFolded(selected && (approved ? [selected.type] : [selected.section, groupName(selected.section, selected.type)]));
}

/** Retyping, removing and splitting a row: where focus goes after, and the group a retyped row moves to, which opens. */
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
    /** The rows it is split into come in its place, the first of which takes the focus. */
    split(row: ValueRow) {
      refocus.removing(row.key);
      review.split(row);
    },
  };
}

const HINDI = /\p{Script=Devanagari}/u;

/** That Hindi is not searched, over the list of a text that has some, while it is in review. A PDF says nothing: its letters are often not what they look like. */
function HindiNotice({ phase, texts }: Pick<ReviewPanelProps, "phase" | "texts">) {
  const isText = use(IsText);
  const has = useMemo(() => isText && [...texts.values()].some(({ chars }) => chars.some(({ c }) => HINDI.test(c))), [texts, isText]);
  return has && phase === "review" ? (
    <div className="pt-2">
      <PanelNotice line={{ text: hindiNotSearched, tone: "info" }} />
    </div>
  ) : null;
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
    <ReviewSection key={section} section={section} rows={rows.filter((row) => row.section === section)} stage={stages.find(({ stage }) => stageSources[stage] === section)} folded={folded}>
      {children}
    </ReviewSection>
  ));
}

/** What the user removed, at the end of the list, folded until it is asked for: each with Bring back (docs/designs/phased-workbench.md, section 3, "A removed value"). */
function RemovedValues({ review: { removed, bringBack }, approved, canEdit }: { readonly review: Review; readonly approved: boolean; readonly canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const headingRef = useRef<HTMLButtonElement>(null);
  if (approved || removed.length === 0) return null;
  return (
    <section aria-label="Removed" data-removed="">
      <h3 className="flex h-9 items-center border-b border-rule bg-paper-sunk px-4 text-[13px]">
        <button ref={headingRef} type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)} className="flex min-h-6 items-center gap-1 rounded text-ink-muted">
          Removed · {removed.length}
          <Chevron open={open} />
        </button>
      </h3>
      {open && (
        <ul>
          {removed.map((each) => (
            <li key={each.by} className="flex items-center gap-2 border-b border-rule py-2 pr-2 pl-4">
              <div className="min-w-0 flex-1">
                <p className="truncate" title={each.name}>
                  {each.name}
                </p>
                <p className="text-xs text-ink-muted">{plural(each.count, "place")}</p>
              </div>
              <button
                type="button"
                aria-label={`Bring back ${each.name}`}
                disabled={!canEdit}
                onClick={() => {
                  bringBack(each);
                  // The button goes with its line.
                  headingRef.current?.focus();
                }}
                className="min-h-6 shrink-0 rounded border border-rule px-2 text-xs enabled:hover:bg-paper-sunk disabled:opacity-40"
              >
                Bring back
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface ValueListProps {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly gate: ReactNode;
  /** What stands in place of an empty list; undefined when there is something to list. */
  readonly empty: string | undefined;
  readonly children: ReactNode;
}

/** What scrolls: the gate, then the rows, under the line that says where it is; or what an empty list says. */
function ValueList({ listRef, gate, empty, children }: ValueListProps) {
  if (empty !== undefined) return <p className="px-4 py-3 text-ink-muted">{empty}</p>;
  return (
    // What a scroll brings into view stands clear of the line at the top.
    <div ref={listRef} className="min-h-0 flex-1 scroll-pt-9 overflow-y-auto">
      <WhereLine listRef={listRef} />
      {gate}
      {children}
    </div>
  );
}

/** Where the focus goes once a phase or a run takes its control away, and the gate brought into view as a run ends. */
function useViewKept({ headingRef, listRef }: { readonly headingRef: RefObject<HTMLHeadingElement | null>; readonly listRef: RefObject<HTMLDivElement | null> }, phase: Phase, hasGate: boolean, isRunning: boolean) {
  useFocusAfterPhase(headingRef, phase, isRunning);
  useGateInView(listRef, hasGate, isRunning);
}

/** What says and shows the values picked to merge: the live region, and the card while some are. */
function Picking({ canEdit, ...card }: ComponentProps<typeof MergeCard> & { readonly canEdit: boolean }) {
  return (
    <>
      <p className="sr-only" aria-live="polite">
        {card.merging.said}
      </p>
      {card.merging.isOn && canEdit && <MergeCard {...card} />}
    </>
  );
}

/**
 * The open document's values (docs/designs/phased-workbench.md, section 3): one row for each,
 * whichever way it was found or marked, in three sections, Manual, Pattern and Model, by type
 * inside each; an approved document's by type alone. The box beside the heading ticks or unticks them
 * all. The gate, when it shows, is at the top of the list.
 */
export function ReviewPanel({ review, marking, findings, merging, phase, canEdit, locked, images, labelling, gate, texts, onNeedText }: ReviewPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { rows } = review;
  const approved = phase === "approved";
  const isRunning = findings.lock?.kind === "running";
  const folded = useGroups(review, approved);
  const changes = useRowChanges(review, approved, folded.open, useFocusAfterChange(rows, headingRef, listRef));
  useViewKept({ headingRef, listRef }, phase, gate !== undefined, isRunning);

  const shared = { review, canEdit, approved, typeOptions: marking.typeOptions, images, marks: marking.marks, labelling, onHighlight: marking.highlight, merging: canEdit ? merging : undefined, texts, onNeedText };

  return (
    <aside aria-label="Values" data-tour="values" className="flex min-h-0 flex-1 flex-col">
      <Heading headingRef={headingRef} rows={rows} approved={approved} canEdit={canEdit} locked={locked} onTickAll={review.tickAll} />
      <Picking merging={merging} canEdit={canEdit} {...{ rows, texts, onNeedText }} onCancelled={() => headingRef.current?.focus()} />
      <HindiNotice phase={phase} texts={texts} />
      <ValueList listRef={listRef} gate={gate} empty={emptyText(review, gate, findings, phase)}>
        <Groups rows={rows} approved={approved} stages={findings.stages} folded={folded}>
          {(grouped) => <RowList rows={grouped} highlighted={marking.highlighted} {...{ shared, changes }} />}
        </Groups>
        {/* Folded again in each phase. */}
        <RemovedValues key={phase} review={review} approved={approved} canEdit={canEdit} />
      </ValueList>
    </aside>
  );
}
