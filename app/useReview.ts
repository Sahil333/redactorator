import { useEffect, useRef } from "react";
import type { RowPlaceRef, Session } from "../engine/api/facade";
import type { Edge, Finding } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { byPlace, firstPage, itemKey, markName, type Mark } from "../engine/model/marks";
import type { MarkType } from "../engine/model/markTypes";
import { mergeOfRow, namesText, rowKeyOf, valuesOfRow, type Merge, type MergeHow } from "../engine/model/merges";
import { sectionOf, type RowReach, type RowSection } from "../engine/model/places";
import { coveredPlaces } from "../engine/model/rows";
import { stageSources } from "../engine/model/settle";
import type { ProjectDocument } from "../engine/model/project";
import type { TextPieceRange } from "../engine/model/selection";
import { foundPlaceId, markPlaceId, numberedPlaces, type NumberedPlace } from "./foundPlaces";
import { showFindingPlace, showMark } from "./pageGeometry";
import type { Findings, OpenReview } from "./useFindings";
import type { MarkFocus, Marks } from "./useMarks";
import type { Merging } from "./useMerging";

// The list of the open document's values (docs/designs/phased-workbench.md, section 3): one row for
// each, whichever way it was found or marked, made of its marks, the places left visible and what an
// open findings review has of it.

/** One place of a row: a mark or a place left visible, or a place of its finding. */
export interface RowPlace {
  readonly id: string;
  readonly page: PageIndex;
  /** Its letters, for a mark; a finding's are read on its page. */
  readonly text: string | undefined;
  /** Where it stands in the text; undefined for a box, and for a lost place, whose offsets point at other letters. */
  readonly pieces: readonly [TextPieceRange, ...TextPieceRange[]] | undefined;
  readonly ticked: boolean;
  readonly lost: boolean;
  readonly of: { readonly mark: Mark } | { readonly found: NumberedPlace; readonly key: Finding["key"] };
}

export interface ValueRow {
  /** The value's key, or its merge's, which names the row to the engine. */
  readonly key: string;
  /** What it hides: its text, or each value's of a merge, in order. */
  readonly names: readonly [string, ...string[]];
  /** The names in one line. */
  readonly name: string;
  /** How its values were merged, if they were: "between" by one mark over the text between them too. */
  readonly merged: MergeHow | undefined;
  readonly type: MarkType;
  readonly section: RowSection;
  /** A run found it since the last version. */
  readonly isNew: boolean;
  /** Its marks and places left visible, in the order they were made. */
  readonly marks: readonly Mark[];
  /** What an open findings review has of it; for a merged row, whose places settled, nothing. */
  readonly finding: Finding | undefined;
  /** In page order, those Auto did not find among them. */
  readonly places: readonly [RowPlace, ...RowPlace[]];
  /** How many of its finding's places are "more places", which have a line and a tick of their own. */
  readonly more: number;
  readonly reach: RowReach;
}

const placeOfMark = (mark: Mark, visible: ReadonlySet<Mark["id"]>, lost: ReadonlySet<Mark["id"]>): RowPlace => ({
  id: markPlaceId(mark.id),
  page: firstPage(mark.target),
  text: markName(mark),
  pieces: mark.target.kind === "text" && !lost.has(mark.id) ? mark.target.pieces : undefined,
  ticked: !visible.has(mark.id),
  lost: lost.has(mark.id),
  of: { mark },
});

const placeFound = (key: Finding["key"], found: NumberedPlace): RowPlace => ({
  id: foundPlaceId(found.place),
  page: found.span.page,
  text: undefined,
  pieces: [found.span],
  ticked: found.ticked,
  lost: false,
  of: { found, key },
});

/** How the engine is told of a place. */
export const refOf = ({ of }: RowPlace): RowPlaceRef => ("mark" in of ? { mark: of.mark.id } : { key: of.key, place: of.found.place });

const keyOfPlace = ({ of }: RowPlace): string => ("mark" in of ? itemKey(of.mark) : of.key);

const startOf = ({ pieces }: RowPlace): number => pieces?.[0].start ?? 0;

interface PlacedRow {
  readonly row: ValueRow;
  /** The place the list orders it by. */
  readonly from: RowPlace;
  readonly family?: Family;
}

/** Where the list puts rows that were one before an edge moved: together, where the first of them stands, the one with the place first moved on top. */
interface Family {
  readonly by: Mark["id"];
  readonly isFirst: boolean;
}

function familyOf(marks: readonly Mark[], findings: readonly Finding[]): Family | undefined {
  const [first] = marks;
  const by = first?.edged?.by;
  if (by === undefined || findings.length > 0 || marks.some(({ edged }) => edged?.by !== by)) return undefined;
  return { by, isFirst: marks.some(({ id }) => id === by) };
}

interface RowParts extends Pick<ValueRow, "key" | "marks" | "section" | "isNew"> {
  readonly findings: readonly Finding[];
  readonly merge: Merge | undefined;
}

/** The names of a row: the text of its first place, or each merged value's that stands here, in the merge's order. */
function namesOf(merge: Merge | undefined, places: readonly [RowPlace, ...RowPlace[]], findings: readonly Finding[]): readonly [string, ...string[]] {
  const nameOf = (place: RowPlace) => place.text ?? findings.find(({ key }) => key === keyOfPlace(place))?.text ?? "";
  const [first, ...rest] = (merge?.parts ?? []).flatMap(({ key }) => places.find((place) => keyOfPlace(place) === key) ?? []).map(nameOf);
  return first === undefined ? [nameOf(places[0])] : [first, ...rest];
}

/** The row of a value, or of merged values, by its marks and places left visible, and what a run found of it; undefined for one with no place at all. */
function rowOf({ key, marks, findings, merge, section, isNew }: RowParts, visible: ReadonlySet<Mark["id"]>, lost: ReadonlySet<Mark["id"]>): PlacedRow | undefined {
  const found = findings.flatMap((finding) => numberedPlaces(finding).map((place) => placeFound(finding.key, place)));
  const marked = marks.toSorted(byPlace).map((mark) => placeOfMark(mark, visible, lost));
  const [first, ...rest] = [...marked, ...found].sort((a, b) => a.page - b.page || startOf(a) - startOf(b));
  if (first === undefined) return undefined;
  const isHere = [...marks, ...findings].every(({ reach }) => reach === "here");
  const [finding] = merge === undefined ? findings : [];
  const places: ValueRow["places"] = [first, ...rest];
  const names = namesOf(merge, places, findings);
  const family = familyOf(marks, findings);
  return {
    row: {
      key,
      section,
      isNew,
      marks,
      finding,
      names,
      name: namesText(names),
      merged: names.length > 1 ? "values" : marks.some(({ merged }) => merged === true) ? "between" : undefined,
      type: marks[0]?.type ?? findings[0]?.type ?? "other",
      places,
      more: finding?.places.length === 0 ? 0 : (finding?.more.length ?? 0),
      reach: isHere ? "here" : "every",
    },
    // A value found on a page stays there in the list, though it also stands on an earlier one.
    from: marked.length > 0 || found[0] === undefined ? first : found[0],
    ...(family && { family }),
  };
}

interface RowsInput {
  readonly document: Pick<ProjectDocument, "draft" | "merges">;
  /** The marks and places left visible that the list has, in the order they were made. */
  readonly places: readonly Mark[];
  readonly visible: ReadonlySet<Mark["id"]>;
  readonly lost: ReadonlySet<Mark["id"]>;
  readonly review: Pick<OpenReview, "findings" | "stageOf"> | undefined;
}

const byFrom = (a: PlacedRow, b: PlacedRow): number => a.from.page - b.from.page || startOf(a.from) - startOf(b.from);

/** `rows` in the order of the document, those of one family together where the first of them stands. */
function inOrder(rows: readonly PlacedRow[]): PlacedRow[] {
  const heads = new Map<number, PlacedRow>();
  for (const row of rows) {
    const head = row.family && heads.get(row.family.by);
    if (row.family !== undefined && (head === undefined || byFrom(row, head) < 0)) heads.set(row.family.by, row);
  }
  const headOf = (row: PlacedRow) => (row.family && heads.get(row.family.by)) ?? row;
  return rows.toSorted((a, b) => Number(b.row.isNew) - Number(a.row.isNew) || byFrom(headOf(a), headOf(b)) || Number(b.family?.isFirst === true) - Number(a.family?.isFirst === true) || byFrom(a, b));
}

/**
 * The rows of the list. In each, what a run found since the last version comes first, then they
 * follow the document, by the first place Auto found or that was marked: so no tick, no approval
 * and no second run moves a row, and a page read later adds its rows after those of the pages before it.
 */
function rowsOf({ document: { draft, merges }, places, visible, lost, review }: RowsInput): ValueRow[] {
  const began = draft?.from === undefined ? undefined : [...draft.start.marks, ...draft.start.visible];
  const before = began && { keys: new Set(began.map(itemKey)), ids: new Set(began.map(({ id }) => id)) };
  const marksOf = Map.groupBy(places, (mark) => rowKeyOf(merges, itemKey(mark)));
  const findingsOf = Map.groupBy(review?.findings ?? [], ({ key }) => rowKeyOf(merges, key));
  const rows = [...new Set([...marksOf.keys(), ...findingsOf.keys()])].flatMap((key): PlacedRow[] => {
    const marks = marksOf.get(key) ?? [];
    // A stage that found a value another found leaves it to that one, so of two only the first has a row.
    const findings = [...new Map((findingsOf.get(key) ?? []).toReversed().map((finding) => [finding.key, finding])).values()].toReversed();
    const merge = mergeOfRow(merges, key);
    const [first = ""] = valuesOfRow(merges, key);
    const own = marks.find((mark) => itemKey(mark) === first) ?? marks[0];
    const section = own === undefined ? stageSources[review?.stageOf(findings[0]?.key ?? key) ?? "patterns"] : sectionOf(own.source);
    // A value whose edges the user moved, or that a merge made, was not found anew.
    const isNew = before !== undefined && section !== "manual" && ![...marks.map(itemKey), ...findings.map((finding) => finding.key)].some((each) => before.keys.has(each)) && !marks.some(({ id }) => before.ids.has(id));
    const placed = rowOf({ key, marks, findings, merge, section, isNew }, visible, lost);
    return placed === undefined ? [] : [placed];
  });
  return inOrder(rows).map(({ row }) => row);
}

/** A place of the row selected, whose edges can be moved. */
export interface EdgePlaceOfRow {
  readonly place: RowPlace;
  readonly pieces: NonNullable<RowPlace["pieces"]>;
  /** Which it is among the row's places, and how many there are. */
  readonly at: number;
  readonly of: number;
  /** The edge whose handle takes the focus once it is there. */
  readonly focus: Edge | undefined;
}

/** The open document's list: its rows, the one selected, and what the panel and the pages do to them. */
export interface Review {
  readonly rows: readonly ValueRow[];
  /** The marks and visible places that a longer value has, in no row now and not drawn. */
  readonly covered: ReadonlySet<Mark["id"]>;
  /** The key of the row that has the finding `key`: its own, or of the values merged with it. */
  readonly rowOf: (key: string) => string;
  /** The place of `row` selected, by its order among its places; undefined while none is. */
  readonly selectedIn: (row: ValueRow) => number | undefined;
  /** Selects the row, as a click on its name does. */
  readonly select: (row: ValueRow) => void;
  /** Selects the row at its `index`th place, and brings that place into view. */
  readonly go: (row: ValueRow, index: number) => void;
  readonly tick: (row: ValueRow, ticked: boolean) => void;
  readonly tickAll: (ticked: boolean) => void;
  readonly tickPlace: (place: RowPlace) => void;
  /** Ticks, or unticks, its "more places". */
  readonly tickMore: (row: ValueRow, ticked: boolean) => void;
  /**
   * What the cross or the tick of a place on its page does. On a hidden place it unticks every place
   * of the value. The tick of a visible one takes them all back while none is hidden, in a row that
   * reaches every place; else that place alone.
   */
  readonly toggle: (at: PlaceId) => void;
  /** The row selected, with its places of text that still match their page: each has edge handles. */
  readonly edges: { readonly row: ValueRow; readonly places: readonly EdgePlaceOfRow[] } | undefined;
  /** Moves the edges of a place to `start` on its first page and `end` on its last; `nudged`, from the keyboard. `focus`: the handle that keeps the focus. */
  readonly moveEdges: (place: RowPlace, start: number, end: number, nudged: boolean, focus: Edge | undefined) => void;
  /** The handle that was to take the focus has. */
  readonly focused: () => void;
  readonly setReach: (row: ValueRow, reach: RowReach) => void;
  readonly retype: (row: ValueRow, type: MarkType) => void;
  readonly remove: (row: ValueRow) => void;
  /** Takes a merged row apart. */
  readonly split: (row: ValueRow) => void;
  readonly link: Marks["link"];
}

/** Names a place of the list: a mark's or a found place's (`RowPlace.id`). */
export type PlaceId = RowPlace["id"];

/** What the pages show of the marks and do to them: which is highlighted, selected or picked, and the press of a place's cross, or its tick. */
export type PageFocus = MarkFocus &
  Pick<Review, "toggle" | "edges" | "moveEdges" | "focused" | "rowOf"> & {
    /** Whether hidden places are outlined, as in a document in review, and not filled, as in an approved one. */
    readonly outlined: boolean;
    readonly merging: Pick<Merging, "isOn" | "picked" | "toggleAt">;
  };

/** What the list and the pages know of its values together: the rows, the marks and findings they are made of, and those picked to merge. */
export interface OpenValues {
  readonly review: Review;
  readonly marking: Marks;
  readonly findings: Findings;
  readonly merging: Merging;
}

/** The row and the place that `id` names. */
export function placeNamed(rows: readonly ValueRow[], id: PlaceId): { readonly row: ValueRow; readonly place: RowPlace } | undefined {
  for (const row of rows) {
    const place = row.places.find((each) => each.id === id);
    if (place !== undefined) return { row, place };
  }
  return undefined;
}

/** The list of `document`, from its marks and its open findings review. */
export function reviewOf(session: Session, document: ProjectDocument | undefined, lost: ReadonlySet<Mark["id"]>, marking: Marks, { review: found }: Pick<Findings, "review">): Review {
  const covered = document === undefined ? new Set<Mark["id"]>() : coveredPlaces({ marks: marking.marks, visible: marking.visible, lost, findings: found?.findings ?? [] });
  const rows = document === undefined ? [] : rowsOf({ document, places: marking.places.filter(({ id }) => !covered.has(id)), visible: marking.visibleIds, lost, review: found });
  const id = document?.id;

  function tickPlace({ of, ticked }: RowPlace) {
    if (id === undefined) return;
    if ("mark" in of) session.marks.setHidden(id, [of.mark.id], !ticked);
    else found?.setPlaces(of.key, [of.found.place], !ticked);
  }
  function tick(key: string, ticked: boolean) {
    if (id !== undefined) session.review.setTicked(id, [key], ticked);
  }
  const isSelected = ({ of }: RowPlace) => ("mark" in of ? of.mark.id === marking.selected : found?.selected?.key === of.key && of.found.number === found.selectedPlace);
  const selectedRow = rows.find(({ places }) => places.some(isSelected));
  function go(to: RowPlace | undefined) {
    if (to === undefined) return;
    if ("mark" in to.of) {
      marking.select(to.of.mark.id);
      marking.highlight(to.of.mark.id);
      showMark(to.of.mark.id);
      return;
    }
    found?.show(to.of.key, to.of.found.number);
    showFindingPlace(to.of.key, to.of.found.number, to.page);
  }
  const focusOf = (place: RowPlace): Edge | undefined => {
    if (!isSelected(place)) return undefined;
    return "mark" in place.of ? marking.focus : found?.takesFocus === true ? "start" : undefined;
  };
  return {
    rows,
    covered,
    rowOf: (key) => rows.find(({ places }) => places.some(({ of }) => "found" in of && of.key === key))?.key ?? key,
    edges: selectedRow && {
      row: selectedRow,
      places: selectedRow.places.flatMap((place, at) => (place.pieces === undefined ? [] : [{ place, pieces: place.pieces, at, of: selectedRow.places.length, focus: focusOf(place) }])),
    },
    moveEdges(place, start, end, nudged, focus) {
      if (id === undefined) return;
      // A place Auto found is a mark from here on, and the selection goes with it.
      void session.review.setEdges(id, refOf(place), start, end, nudged).then((moved) => {
        if (moved.ok) marking.select(moved.value.markId, focus, keyOfPlace(place));
      });
    },
    focused() {
      marking.focused();
      found?.focused();
    },
    selectedIn({ places }) {
      const at = places.findIndex(isSelected);
      return at === -1 ? undefined : at;
    },
    select({ finding, places: [first] }) {
      if (finding !== undefined) found?.select(finding.key);
      else if ("mark" in first.of) {
        marking.select(first.of.mark.id);
        marking.highlight(first.of.mark.id);
      } else go(first);
    },
    go: ({ places }, index) => go(places[index]),
    tick: ({ key }, ticked) => tick(key, ticked),
    tickAll(ticked) {
      if (id !== undefined) session.review.setTicked(id, "all", ticked);
    },
    tickPlace,
    tickMore: ({ finding }, ticked) => {
      if (finding !== undefined) found?.setPlaces(finding.key, "more", ticked);
    },
    toggle(at) {
      const named = placeNamed(rows, at);
      if (named === undefined) return;
      const { row, place } = named;
      if (place.ticked) tick(row.key, false);
      else if (row.reach === "here" || row.places.some(({ ticked }) => ticked)) tickPlace(place);
      else tick(row.key, true);
    },
    setReach({ key }, reach) {
      if (id !== undefined) session.review.setReach(id, key, reach);
    },
    retype({ key, marks }, type) {
      if (marks.length > 0) marking.onRetyped(type);
      if (id !== undefined) session.review.retype(id, key, type);
    },
    remove({ key }) {
      if (id !== undefined) session.review.remove(id, key);
    },
    split({ key }) {
      if (id !== undefined) void session.review.split(id, key);
    },
    link: marking.link,
  };
}

/** Whether the user is typing: a text field, a list to pick from or the type picker has focus. */
const isTyping = () => document.activeElement?.matches('input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]') === true;

/** Whether the pointer's button is down now, on anything. */
function usePointerDown(): { readonly current: boolean } {
  const isDown = useRef(false);
  useEffect(() => {
    const down = () => void (isDown.current = true);
    const up = () => void (isDown.current = false);
    addEventListener("pointerdown", down, { capture: true });
    addEventListener("pointerup", up, { capture: true });
    addEventListener("pointercancel", up, { capture: true });
    return () => {
      removeEventListener("pointerdown", down, { capture: true });
      removeEventListener("pointerup", up, { capture: true });
      removeEventListener("pointercancel", up, { capture: true });
    };
  }, []);
  return isDown;
}

/**
 * Brings the top of the list, where the gate is, into view as the gate appears at the end of a run,
 * unless the user is typing or dragging just then. It never takes the focus.
 */
export function useGateInView(list: { readonly current: HTMLElement | null }, isShown: boolean, isRunning: boolean) {
  const was = useRef({ isShown, isRunning });
  const isDragging = usePointerDown();
  useEffect(() => {
    const { isShown: wasShown, isRunning: wasRunning } = was.current;
    was.current = { isShown, isRunning };
    if (isShown && !wasShown && wasRunning && !isRunning && !isTyping() && !isDragging.current) list.current?.scrollTo({ top: 0 });
  }, [list, isShown, isRunning, isDragging]);
}
