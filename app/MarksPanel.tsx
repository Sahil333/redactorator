import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { PlacedImage } from "../engine/model/document";
import { anchorOf } from "../engine/model/images";
import { byPlace, firstPage, itemKey, markName, markPages, type Mark } from "../engine/model/marks";
import { pagesLabel, pagesList, plural } from "./marks";
import { markTypeLabel, type MarkTypeOption } from "../engine/model/markTypes";
import { partlyHiddenBy, type RowReach } from "../engine/model/places";
import { PageLink } from "./PageLink";
import { headingFocus } from "./PanelTabs";
import { PlacesCount, PlaceSteps } from "./PlaceSteps";
import { HideAll, PlaceList, PlacesToggle, RowMenu, RowTick } from "./PlaceTicks";
import { groupByType, TypeGroups, useFolded, type Folded } from "./TypeGroups";
import { useKeptInView } from "./useKeptInView";
import type { MarkFocus } from "./useMarks";
import type { PanelTab } from "./usePanelTab";
import { markRowId, showMark } from "./pageGeometry";
import type { PanelWidth } from "./Splitter";
import { TypePicker } from "./TypePicker";

export const marksPanelWidth: PanelWidth = { initial: 288, min: 240, max: 480 };

interface MarksPanelProps {
  readonly id: string;
  /** The tab in front, its own or the findings'; undefined while there are no tabs and it stands alone. */
  readonly front: PanelTab | undefined;
  /** Every place of the document's rows: its marks, and the places left visible, which `focus.visibleIds` names. */
  readonly marks: readonly Mark[];
  /** Whether the marks can be changed: removed, retyped, linked, ticked or unticked. */
  readonly canMark: boolean;
  /** The document is approved: its marks wait for New version, so no row offers to remove one. */
  readonly approved: boolean;
  /** The document's images a box can spread over; undefined until they are read. */
  readonly images: readonly PlacedImage[] | undefined;
  readonly typeOptions: readonly MarkTypeOption[];
  /** The mark under the pointer here or on its page, and the one clicked on its page or stepped to from its row, whose row is tinted and kept in view. */
  readonly focus: MarkFocus;
  readonly onRetype: (mark: Mark, type: MarkTypeOption) => void;
  /** Ticks or unticks every place of a row. */
  readonly onTickRow: (row: readonly Mark[], hidden: boolean) => void;
  /** Sets how far the row of a place reaches. */
  readonly onReach: (place: Mark, reach: RowReach) => void;
  /** Labelling mode only: gives each item a link id field. */
  readonly onLink?: (mark: Mark, linkId: string) => void;
  /** Marks that no longer match the page, which the user marks again. */
  readonly lost: ReadonlySet<Mark["id"]>;
  /** Shown under the heading, such as the gate and the strip that steps through the new marks. */
  readonly children?: ReactNode;
}

/** One row of the list: every place of one value, hidden or left visible, or one box. */
type Item = readonly [Mark, ...Mark[]];

function itemsOf(marks: readonly Mark[]): Item[] {
  const byKey = new Map<string, [Mark, ...Mark[]]>();
  for (const mark of marks) {
    const item = byKey.get(itemKey(mark));
    if (item === undefined) byKey.set(itemKey(mark), [mark]);
    else item.push(mark);
  }
  return [...byKey.values()];
}

/** "page 2", "pages 2–3" for one mark across pages, or "3 places, pages 1 and 4". */
function placesLabel([first, ...rest]: Item): string {
  if (rest.length === 0) return pagesLabel(first.target);
  const pages = [...new Set([first, ...rest].flatMap((mark) => markPages(mark.target)))].toSorted((a, b) => a - b).map((page) => page + 1);
  return `${rest.length + 1} places, ${pagesList(pages)}`;
}

interface ItemRowProps extends Pick<MarksPanelProps, "canMark" | "approved" | "typeOptions" | "onLink"> {
  readonly onHighlight: MarkFocus["highlight"];
  readonly item: Item;
  /** Its places left visible. */
  readonly visible: ReadonlySet<Mark["id"]>;
  /** Its places that no longer match the page. */
  readonly lostPlaces: ReadonlySet<Mark["id"]>;
  /** A mark of another value that hides part of one of its visible places, where hiding wins. */
  readonly partlyBy: Mark | undefined;
  readonly onTick: (hidden: boolean) => void;
  readonly onToggle: (place: Mark) => void;
  readonly onReach: (reach: RowReach) => void;
  readonly highlighted: boolean;
  /** Its mark clicked on its page or stepped to, while one is. */
  readonly selected: Mark | undefined;
  /** Whether it is a box that no approval will spread, being mostly on no image. */
  readonly stays: boolean;
  /** Whether a mark of it no longer matches the page. */
  readonly lost: boolean;
  readonly onRemove: () => void;
  readonly onRetype: (type: MarkTypeOption) => void;
  readonly onSelect: MarkFocus["select"];
}

const tintOf = (highlighted: boolean, isNew: boolean) => (highlighted ? "bg-mark-wash" : isNew ? "bg-accent-wash" : "");

/** Delete removes the item while the marks can be changed, unless it is pressed in a field. */
function removeOnDelete(event: KeyboardEvent, canMark: boolean, remove: () => void) {
  if (event.key !== "Delete" || event.target instanceof HTMLInputElement || !canMark) return;
  event.preventDefault();
  remove();
}

interface ItemTitleProps {
  /** Its mark at the first place in page order, which the link goes to and selects. */
  readonly mark: Mark;
  readonly isNew: boolean;
  readonly lost: boolean;
  readonly onSelect: () => void;
}

/** The item's name, a link that selects its mark at the first place, after "New" for a mark another document's approval brought, or "Mark again" for one that no longer matches its page. */
function ItemTitle({ mark, isNew, lost, onSelect }: ItemTitleProps) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {isNew && <span className="shrink-0 rounded bg-accent px-1 py-px text-[10px] leading-3 font-medium text-paper-raised">New</span>}
      {lost && <span className="shrink-0 rounded bg-mark px-1 py-px text-[10px] leading-3 font-medium text-paper-raised">Mark again</span>}
      <PageLink page={firstPage(mark.target)} mark={mark.id} onFollow={onSelect} className="block min-h-6 min-w-0 truncate leading-6 hover:underline">
        {markName(mark)}
      </PageLink>
    </div>
  );
}

interface TypeLineProps extends Pick<ItemRowProps, "item" | "selected" | "canMark" | "approved"> {
  /** The item's places in page order. */
  readonly places: readonly Mark[];
  /** How many of them are hidden. */
  readonly hidden: number;
  /** Whether its list of places is shown. */
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onHideAll: () => void;
  /** What the row's controls name it by: "Jane Roe on 3 places, pages 1 and 4". */
  readonly where: string;
  readonly onRetype: () => void;
  /** Shows one of its marks on its page. */
  readonly onStep: (mark: Mark) => void;
}

/**
 * The item's type, which opens the type picker, and its places, "1 of 4 places" while some are left
 * visible, with the arrows that step through them in page order, the button that shows each with
 * its own box, and "Hide all 4" while some are hidden and some not.
 */
function TypeLine({ item, places, hidden, open, selected, where, canMark, approved, onRetype, onStep, onOpen, onHideAll }: TypeLineProps) {
  const [mark] = item;
  const at = selected === undefined ? undefined : places.indexOf(selected);
  const words = (
    <>
      {markTypeLabel(mark.type)} · <PlacesCount count={item.length} at={at} hidden={hidden} />
    </>
  );
  return (
    <div className="flex items-center text-xs text-ink-muted">
      {/* An approved document's type can't change, so it is plain text, as readable as any. */}
      {approved ? (
        <span className="min-h-6 leading-6">{words}</span>
      ) : (
        <button
          type="button"
          data-retype=""
          aria-label={`Change type of ${where}`}
          disabled={!canMark}
          onClick={onRetype}
          className="min-h-6 rounded text-left enabled:hover:text-ink enabled:hover:underline disabled:opacity-40"
        >
          {words}
        </button>
      )}
      <PlaceSteps
        name={markName(mark)}
        count={places.length}
        at={at}
        page={selected && firstPage(selected.target)}
        onStep={(next) => {
          const to = places[next];
          if (to !== undefined) onStep(to);
        }}
      />
      {!approved && <PlacesToggle name={markName(mark)} open={open} onToggle={onOpen} />}
      {!approved && hidden > 0 && hidden < item.length && <HideAll where={markName(mark)} count={item.length} disabled={!canMark} onHideAll={onHideAll} />}
    </div>
  );
}

/** What the row says under its type: that it reaches only here, and that another value hides part of a place it left visible. */
function RowNotes({ here, partlyBy }: { readonly here: boolean; readonly partlyBy: Mark | undefined }) {
  return (
    <>
      {here && <p className="text-xs text-ink-muted">Hidden only here.</p>}
      {partlyBy !== undefined && <p className="text-xs text-warn">Partly hidden by {markName(partlyBy)}</p>}
    </>
  );
}

interface ItemOptionsProps extends Pick<ItemRowProps, "stays" | "canMark"> {
  readonly mark: Mark;
  readonly where: string;
  readonly onLink: ItemRowProps["onLink"] | undefined;
}

/** "Stays in this document" for a box no approval spreads, and in labelling mode the link id field. */
function ItemOptions({ mark, where, stays, canMark, onLink }: ItemOptionsProps) {
  return (
    <>
      {stays && <p className="text-xs text-ink-muted">Stays in this document</p>}
      {onLink !== undefined && (
        <input
          aria-label={`Link id for ${where}`}
          placeholder="Link id"
          disabled={!canMark}
          value={mark.linkId}
          onChange={(event) => onLink(mark, event.target.value)}
          className="mt-1 block h-7 w-full rounded border border-field bg-field-fill px-2 text-xs placeholder:text-ink-muted disabled:opacity-40"
        />
      )}
    </>
  );
}

/** A row's remove cross: greyed while marks can't be changed for the moment, and not there at all on an approved document. */
function RemoveButton({ where, canMark, approved, onRemove }: Pick<ItemRowProps, "canMark" | "approved" | "onRemove"> & { readonly where: string }) {
  if (approved) return null;
  return (
    <button
      type="button"
      aria-label={`Remove mark ${where}`}
      title="Remove"
      disabled={!canMark}
      onClick={onRemove}
      className="min-h-6 min-w-6 rounded text-ink-muted enabled:hover:bg-paper-sunk enabled:hover:text-ink disabled:opacity-40"
    >
      ×
    </button>
  );
}

function ItemRow(props: ItemRowProps) {
  const { item, highlighted, selected, stays, lost, canMark, approved, typeOptions, onHighlight, onRetype, onLink, onRemove, onSelect, visible } = props;
  const [retyping, setRetyping] = useState(false);
  const [open, setOpen] = useState(false);
  const [mark] = item;
  const hidden = item.filter(({ id }) => !visible.has(id)).length;
  const reach: RowReach = item.every((each) => each.reach === "here") ? "here" : "every";
  const where = `${markName(mark)} on ${placesLabel(item)}`;
  const isNew = item.some((each) => each.isNew);
  const isSelected = selected !== undefined;
  const tint = tintOf(highlighted || isSelected, isNew);
  const rowRef = useKeptInView<HTMLLIElement>(isSelected);
  const places = item.toSorted(byPlace);
  const first = places[0] ?? mark;
  // One place of the row is strong on its page at a time: the one selected, else its first.
  const shown = selected ?? first;
  const choose = (to: Mark) => {
    onSelect(to.id);
    onHighlight(to.id);
  };
  return (
    <li
      ref={rowRef}
      id={markRowId(itemKey(mark))}
      data-item={itemKey(mark)}
      onKeyDown={(event) => removeOnDelete(event, canMark, onRemove)}
      onPointerEnter={() => onHighlight(shown.id)}
      onPointerLeave={(event) => {
        if (!event.currentTarget.contains(document.activeElement)) onHighlight(undefined);
      }}
      onFocus={() => onHighlight(shown.id)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onHighlight(undefined);
      }}
      className={`group relative flex items-center gap-2 border-b border-rule px-4 py-2 ${tint}`}
    >
      {!approved && <RowTick where={where} hidden={hidden} count={item.length} disabled={!canMark} onTick={props.onTick} />}
      <div className="min-w-0 flex-1">
        <ItemTitle mark={first} isNew={isNew} lost={lost} onSelect={() => choose(first)} />
        <TypeLine
          item={item}
          places={places}
          hidden={hidden}
          open={open}
          selected={selected}
          where={where}
          canMark={canMark}
          approved={approved}
          onRetype={() => setRetyping(true)}
          onStep={(to) => {
            choose(to);
            showMark(to.id);
          }}
          onOpen={() => setOpen((was) => !was)}
          onHideAll={() => props.onReach("every")}
        />
        <RowNotes here={reach === "here" && hidden > 0} partlyBy={props.partlyBy} />
        {open && !approved && (
          <PlaceList
            name={markName(mark)}
            places={places}
            visible={visible}
            lost={props.lostPlaces}
            disabled={!canMark}
            onToggle={props.onToggle}
            onShow={(to) => {
              choose(to);
              showMark(to.id);
            }}
          />
        )}
        <ItemOptions mark={mark} where={where} stays={stays} canMark={canMark} onLink={onLink} />
      </div>
      {!approved && <RowMenu name={markName(mark)} reach={reach} allHidden={hidden === item.length} disabled={!canMark} onReach={props.onReach} />}
      <RemoveButton where={where} canMark={canMark} approved={approved} onRemove={onRemove} />
      {retyping && (
        <div className="absolute top-full right-4 z-10">
          <TypePicker
            options={typeOptions}
            initial={mark.type}
            onPick={(type) => {
              setRetyping(false);
              onRetype(type);
            }}
            onCancel={() => setRetyping(false)}
          />
        </div>
      )}
    </li>
  );
}

/** Whether a mark is a box that approving won't spread: one not yet anchored, and mostly on no image. */
function staysPut({ target }: Mark, images: readonly PlacedImage[] | undefined): boolean {
  return target.kind === "box" && target.image === undefined && images !== undefined && anchorOf(target.page, target.box, images) === undefined;
}

/**
 * Where focus goes once the rows are drawn again: after a removal, the row now in the removed one's
 * place, or the heading; after a retype, the item's type button in its new group. Call `removing`
 * with the row's place among the rows shown just before it is removed, and `retyping` with the
 * item's key.
 */
function useFocusAfterChange(marks: readonly Mark[]) {
  const listRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const after = useRef<{ readonly removed: number } | { readonly retyped: string } | undefined>(undefined);
  useEffect(() => {
    const wanted = after.current;
    if (wanted === undefined) return;
    after.current = undefined;
    const list = listRef.current;
    if ("retyped" in wanted) {
      const rows = [...(list?.querySelectorAll<HTMLElement>("[data-item]") ?? [])];
      rows.find((row) => row.dataset.item === wanted.retyped)?.querySelector<HTMLElement>("[data-retype]")?.focus();
      return;
    }
    const links = list?.querySelectorAll("a");
    const next = links?.[Math.min(wanted.removed, links.length - 1)];
    (next ?? headingRef.current)?.focus();
  }, [marks]);
  return {
    listRef,
    headingRef,
    removing: (index: number) => {
      after.current = { removed: index };
    },
    retyping: (key: string) => {
      after.current = { retyped: key };
    },
  };
}

/** What every row of the list shares: the panel's state and its handlers, and where focus goes after a change. */
interface RowContext extends Pick<MarksPanelProps, "focus" | "images" | "lost" | "onRetype" | "onTickRow" | "onReach"> {
  /** The places hidden, of every row. */
  readonly hidden: readonly Mark[];
  readonly row: Pick<MarksPanelProps, "canMark" | "approved" | "typeOptions" | "onLink">;
  readonly chosen: Mark | undefined;
  readonly folded: Folded;
  readonly refocus: Pick<ReturnType<typeof useFocusAfterChange>, "removing" | "retyping">;
}

/** The props of `item`'s row, `index` its place among the rows shown. */
function itemRowProps(item: Item, index: number, context: RowContext): ItemRowProps {
  const { chosen, focus, refocus } = context;
  const [mark] = item;
  return {
    item,
    highlighted: item.some((each) => each.id === focus.highlighted),
    selected: chosen !== undefined && item.includes(chosen) ? chosen : undefined,
    stays: staysPut(mark, context.images),
    lost: item.some((each) => context.lost.has(each.id)),
    lostPlaces: context.lost,
    visible: focus.visibleIds,
    partlyBy: item.flatMap((each) => (focus.visibleIds.has(each.id) ? (partlyHiddenBy(context.hidden, each) ?? []) : []))[0],
    ...context.row,
    onHighlight: focus.highlight,
    onTick: (hidden) => context.onTickRow(item, hidden),
    onToggle: focus.toggle,
    onReach: (reach) => context.onReach(mark, reach),
    onRemove: () => {
      refocus.removing(index);
      focus.remove(mark);
    },
    onRetype: (type) => {
      // A type it already has moves nothing, and leaves no focus to move later.
      if (type.id !== mark.type) {
        context.folded.open(type.id);
        refocus.retyping(itemKey(mark));
      }
      context.onRetype(mark, type);
    },
    onSelect: focus.select,
  };
}

const emptyText = "Select text or draw a box on a page to mark it.";

/** The panel's name and its count of marks; the name is for screen readers only while the tab says it (`tabbed`). */
function Heading({ headingRef, tabbed, count }: { readonly headingRef: Ref<HTMLHeadingElement>; readonly tabbed: boolean; readonly count: number }) {
  return (
    <div className={tabbed ? `px-4 pt-3 pb-2 ${headingFocus}` : "flex items-baseline justify-between px-4 pt-4 pb-2"}>
      <h2 ref={headingRef} tabIndex={-1} className={tabbed ? "sr-only" : "font-display font-semibold text-lg"}>
        Marks
      </h2>
      <span className="text-xs text-ink-muted">{plural(count, "mark")}</span>
    </div>
  );
}

export function MarksPanel({ id, front, marks, images, focus, lost, onRetype, onTickRow, onReach, children, ...row }: MarksPanelProps) {
  const { listRef, headingRef, ...refocus } = useFocusAfterChange(marks);
  const chosen = marks.find((mark) => mark.id === focus.selected);
  const folded = useFolded(chosen?.type);
  const groups = groupByType(itemsOf(marks), ([mark]) => mark.type);
  // Each shown row's place among the rows shown, where focus goes once it is removed.
  const rowAt = new Map(groups.filter((group) => folded.isOpen(group.type)).flatMap((group) => group.rows).map((item, at) => [item, at]));
  const hidden = marks.filter((mark) => !focus.visibleIds.has(mark.id));
  const context: RowContext = { focus, images, lost, onRetype, onTickRow, onReach, hidden, row, chosen, folded, refocus };

  return (
    <aside id={id} aria-label="Marks" data-tour="marks" hidden={front === "findings"} className="flex min-h-0 flex-1 flex-col">
      <Heading headingRef={headingRef} tabbed={front !== undefined} count={hidden.length} />
      {children}
      {groups.length === 0 ? (
        <p className="px-4 text-ink-muted">{emptyText}</p>
      ) : (
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto border-t border-rule">
          <TypeGroups groups={groups} folded={folded} heading="h3">
            {(items) => (
              <ul>
                {items.map((item) => (
                  <ItemRow key={itemKey(item[0])} {...itemRowProps(item, rowAt.get(item) ?? 0, context)} />
                ))}
              </ul>
            )}
          </TypeGroups>
        </div>
      )}
    </aside>
  );
}
