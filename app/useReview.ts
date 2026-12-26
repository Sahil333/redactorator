import { useEffect, useRef } from "react";
import type { Session } from "../engine/api/facade";
import type { Finding, FindingPlace } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { byPlace, firstPage, itemKey, markName, type Mark } from "../engine/model/marks";
import type { MarkType } from "../engine/model/markTypes";
import type { RowReach } from "../engine/model/places";
import type { ProjectDocument } from "../engine/model/project";
import type { TextPieceRange } from "../engine/model/selection";
import { numberedPlaces, type NumberedPlace } from "./foundPlaces";
import { showFindingPlace, showMark } from "./pageGeometry";
import type { Findings, OpenReview } from "./useFindings";
import type { MarkFocus, Marks } from "./useMarks";

// The list of the open document's values (docs/designs/phased-workbench.md, section 3): one row for
// each, whichever way it was found or marked, made of its marks, the places left visible and what an
// open findings review has of it.

export const rowSections = ["pattern", "model", "manual"] as const;
/** The section of the list a row stands in: what found its value first. */
export type RowSection = (typeof rowSections)[number];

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
  readonly of: { readonly mark: Mark } | { readonly found: NumberedPlace };
}

export interface ValueRow {
  /** The value's key, which names the row to the engine. */
  readonly key: string;
  readonly name: string;
  readonly type: MarkType;
  readonly section: RowSection;
  /** A run found it since the last version. */
  readonly isNew: boolean;
  /** Its marks and places left visible, in the order they were made. */
  readonly marks: readonly Mark[];
  /** What an open findings review has of it. */
  readonly finding: Finding | undefined;
  /** In page order, those of "9 more places" among them. */
  readonly places: readonly [RowPlace, ...RowPlace[]];
  /** How many of its finding's places are "more places", which have a line and a tick of their own. */
  readonly more: number;
  readonly reach: RowReach;
}

const placeOfMark = (mark: Mark, visible: ReadonlySet<Mark["id"]>, lost: ReadonlySet<Mark["id"]>): RowPlace => ({
  id: `mark-${mark.id}`,
  page: firstPage(mark.target),
  text: markName(mark),
  pieces: mark.target.kind === "text" && !lost.has(mark.id) ? mark.target.pieces : undefined,
  ticked: !visible.has(mark.id),
  lost: lost.has(mark.id),
  of: { mark },
});

const placeFound = (found: NumberedPlace): RowPlace => ({
  id: `${found.place.page}-${found.place.start}-${found.place.end}`,
  page: found.span.page,
  text: undefined,
  pieces: [found.span],
  ticked: found.ticked,
  lost: false,
  of: { found },
});

const startOf = ({ pieces }: RowPlace): number => pieces?.[0].start ?? 0;

/** The section of a row by its marks: what made the first of them. A value from the gate, or from a build that recorded none, stands with those marked by hand. */
function sectionOf([first]: readonly Mark[]): RowSection {
  const source = first?.source;
  return source === "pattern" || source === "model" ? source : "manual";
}

interface PlacedRow {
  readonly row: ValueRow;
  /** The place the list orders it by. */
  readonly from: RowPlace;
}

/** The row of a value, by its marks and places left visible, and what a run found of it; undefined for one with no place at all. */
function rowOf({ marks, finding, ...row }: Pick<ValueRow, "key" | "marks" | "finding" | "section" | "isNew">, visible: ReadonlySet<Mark["id"]>, lost: ReadonlySet<Mark["id"]>): PlacedRow | undefined {
  const found = finding === undefined ? [] : numberedPlaces(finding).map(placeFound);
  const marked = marks.toSorted(byPlace).map((mark) => placeOfMark(mark, visible, lost));
  const [first, ...rest] = [...marked, ...found].sort((a, b) => a.page - b.page || startOf(a) - startOf(b));
  if (first === undefined) return undefined;
  const isHere = marks.every(({ reach }) => reach === "here") && (finding === undefined || finding.reach === "here");
  return {
    row: {
      ...row,
      marks,
      finding,
      name: finding?.text ?? first.text ?? "",
      type: marks[0]?.type ?? finding?.type ?? "other",
      places: [first, ...rest],
      more: finding?.places.length === 0 ? 0 : (finding?.more.length ?? 0),
      reach: isHere ? "here" : "every",
    },
    // A value found on a page stays there in the list, though it also stands on an earlier one.
    from: marked.length > 0 || found[0] === undefined ? first : found[0],
  };
}

interface RowsInput {
  readonly document: Pick<ProjectDocument, "draft">;
  /** Every mark and place left visible, in the order they were made. */
  readonly places: readonly Mark[];
  readonly visible: ReadonlySet<Mark["id"]>;
  readonly lost: ReadonlySet<Mark["id"]>;
  readonly review: Pick<OpenReview, "findings" | "stageOf"> | undefined;
}

/**
 * The rows of the list. In each, what a run found since the last version comes first, then they
 * follow the document, by the first place Auto found or that was marked: so no tick, no approval
 * and no second run moves a row, and a page read later adds its rows after those of the pages before it.
 */
function rowsOf({ document, places, visible, lost, review }: RowsInput): ValueRow[] {
  const { draft } = document;
  const before = draft?.from === undefined ? undefined : new Set([...draft.start.marks, ...draft.start.visible].map(itemKey));
  const marksOf = Map.groupBy(places, itemKey);
  const findingOf = new Map<string, Finding>();
  for (const finding of review?.findings ?? []) if (!findingOf.has(finding.key)) findingOf.set(finding.key, finding);
  const rows = [...new Set([...marksOf.keys(), ...findingOf.keys()])].flatMap((key): PlacedRow[] => {
    const marks = marksOf.get(key) ?? [];
    const section = marks.length > 0 ? sectionOf(marks) : review?.stageOf(key) === "model" ? "model" : "pattern";
    const isNew = before !== undefined && section !== "manual" && !before.has(key);
    const placed = rowOf({ key, marks, finding: findingOf.get(key), section, isNew }, visible, lost);
    return placed === undefined ? [] : [placed];
  });
  return rows.sort((a, b) => Number(b.row.isNew) - Number(a.row.isNew) || a.from.page - b.from.page || startOf(a.from) - startOf(b.from)).map(({ row }) => row);
}

/** The open document's list: its rows, the one selected, and what the panel and the pages do to them. */
export interface Review {
  readonly rows: readonly ValueRow[];
  /** The place of `row` selected, by its order among its places; undefined while none is. */
  readonly selectedIn: (row: ValueRow) => number | undefined;
  /** Selects the row, as a click on its name does. */
  readonly select: (row: ValueRow) => void;
  /** Selects the row at its `index`th place, and brings that place into view. */
  readonly go: (row: ValueRow, index: number) => void;
  readonly tick: (row: ValueRow, ticked: boolean) => void;
  readonly tickAll: (ticked: boolean) => void;
  readonly tickPlace: (row: ValueRow, place: RowPlace) => void;
  /** Ticks, or unticks, its "more places". */
  readonly tickMore: (row: ValueRow, ticked: boolean) => void;
  /**
   * What the cross or the tick of a place on its page does. On a hidden place it unticks every place
   * of the value. The tick of a visible one takes them all back while none is hidden, in a row that
   * reaches every place; else that place alone.
   */
  readonly toggle: (key: string, place: { readonly mark: Mark["id"] } | { readonly found: FindingPlace }) => void;
  readonly setReach: (row: ValueRow, reach: RowReach) => void;
  readonly retype: (row: ValueRow, type: MarkType) => void;
  readonly remove: (row: ValueRow) => void;
  readonly link: Marks["link"];
}

/** What the pages show of the marks and do to them: which is highlighted or selected, and the press of a place's cross, or its tick. */
export type PageFocus = MarkFocus & Pick<Review, "toggle">;

/** What the list and the pages know of its values together: the rows, and the marks and findings they are made of. */
export interface OpenValues {
  readonly review: Review;
  readonly marking: Marks;
  readonly findings: Findings;
}

const isAt = (place: RowPlace, at: { readonly mark: Mark["id"] } | { readonly found: FindingPlace }): boolean => {
  if ("mark" in at) return "mark" in place.of && place.of.mark.id === at.mark;
  if (!("found" in place.of)) return false;
  const { place: each } = place.of.found;
  return each.page === at.found.page && each.start === at.found.start && each.end === at.found.end;
};

/** The list of `document`, from its marks and its open findings review. */
export function reviewOf(session: Session, document: ProjectDocument | undefined, lost: ReadonlySet<Mark["id"]>, marking: Marks, { review: found }: Pick<Findings, "review">): Review {
  const rows = document === undefined ? [] : rowsOf({ document, places: marking.places, visible: marking.visibleIds, lost, review: found });
  const id = document?.id;

  function tickPlace(row: ValueRow, { of, ticked }: RowPlace) {
    if (id === undefined) return;
    if ("mark" in of) session.marks.setHidden(id, [of.mark.id], !ticked);
    else found?.setPlaces(row.key, [of.found.place], !ticked);
  }
  function tick(key: string, ticked: boolean) {
    if (id !== undefined) session.review.setTicked(id, [key], ticked);
  }
  return {
    rows,
    selectedIn({ places, finding }) {
      const isSelected = ({ of }: RowPlace) => ("mark" in of ? of.mark.id === marking.selected : finding !== undefined && found?.selected?.key === finding.key && of.found.number === found.selectedPlace);
      const at = places.findIndex(isSelected);
      return at === -1 ? undefined : at;
    },
    select({ finding, places: [first] }) {
      if (finding !== undefined) found?.select(finding.key);
      else if ("mark" in first.of) {
        marking.select(first.of.mark.id);
        marking.highlight(first.of.mark.id);
      }
    },
    go({ key, places }, index) {
      const to = places[index];
      if (to === undefined) return;
      if ("mark" in to.of) {
        marking.select(to.of.mark.id);
        marking.highlight(to.of.mark.id);
        showMark(to.of.mark.id);
        return;
      }
      found?.show(key, to.of.found.number);
      showFindingPlace(key, to.of.found.number, to.page);
    },
    tick: ({ key }, ticked) => tick(key, ticked),
    tickAll(ticked) {
      if (id !== undefined) session.review.setTicked(id, "all", ticked);
    },
    tickPlace,
    tickMore: ({ key }, ticked) => found?.setPlaces(key, "more", ticked),
    toggle(key, at) {
      const row = rows.find((each) => each.key === key);
      const place = row?.places.find((each) => isAt(each, at));
      if (row === undefined || place === undefined) return;
      if (place.ticked) tick(key, false);
      else if (row.reach === "here" || row.places.some(({ ticked }) => ticked)) tickPlace(row, place);
      else tick(key, true);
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
