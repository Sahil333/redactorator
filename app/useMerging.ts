import { useState } from "react";
import type { RowPlaceRef, Session } from "../engine/api/facade";
import type { PageText } from "../engine/model/document";
import type { FindingPlace } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { inOrder, mergeWays, stretchOf, stretchText, type MergeHow, type MergeWays, type Picked } from "../engine/model/merges";
import { mergedText } from "../engine/model/marks";
import type { DocumentId } from "../engine/model/project";
import { useSaid } from "./useSaid";
import { useWindowKeyDown } from "./useWindowKeyDown";
import { placeNamed, refOf, type PlaceId, type Review, type RowPlace, type ValueRow } from "./useReview";

// Picking values to merge (docs/designs/phased-workbench.md, section 5): the first by "Merge
// with…" in its row's menu, or by a click with Cmd or Ctrl; the others by plain clicks.

/** A place picked: its row, where it stands, and its text. */
export interface PickedPlace extends Picked {
  readonly id: PlaceId;
  readonly ref: RowPlaceRef;
  /** Every place it takes: itself, or those of its row where that is merged. */
  readonly takes: readonly PlaceId[];
  readonly text: string;
}

export interface Merging {
  /** Whether a value is picked: a plain click then picks another, or takes one out. */
  readonly isOn: boolean;
  /** The places the merge would take, by their ids. */
  readonly picked: ReadonlySet<PlaceId>;
  /** The places picked, in the order they stand. */
  readonly places: readonly PickedPlace[];
  /** Whether a place of the row is picked. */
  readonly has: (row: ValueRow) => boolean;
  /** Which places of the row are picked, by their order in it, the one picked last at the end; none for a merged row, which is taken whole. */
  readonly pickedIn: (row: ValueRow) => readonly number[];
  /** Shows the row's place `to`, and moves its pick there, the last one of several, if that can be picked and is not yet. */
  readonly movePick: (row: ValueRow, to: number) => void;
  /** Moves the row's pick by a step of its arrows to `to`, past places that can't be picked or are. */
  readonly stepPick: (row: ValueRow, to: number) => void;
  /** Picks the row at the place gone to last in it, else its first, and shows that place; or takes out what is picked of it. */
  readonly toggle: (row: ValueRow) => void;
  /** Picks a place on its page, that place alone, or its whole row where that is merged already; or takes it out. */
  readonly toggleAt: (place: PlaceId) => void;
  readonly cancel: () => void;
  readonly merge: (how: MergeHow) => void;
  /** What a screen reader was last told of the picks, or of the merge. */
  readonly said: string;
}

const boxText = "A drawn box can't be merged.";
const mergeFailed = "These values could not be merged. Pick them again.";

const isPickable = ({ pieces }: RowPlace): boolean => pieces !== undefined;

/** Whether a row has a place that can be picked: not a drawn box, nor one whose places no longer match their page. */
export const canMerge = ({ places }: ValueRow): boolean => places.some(isPickable);

const charsIn = (texts: ReadonlyMap<PageIndex, PageText>) => (page: PageIndex) => texts.get(page)?.chars.map(({ c }) => c);

/** What the picks allow, as far as the pages they stand on are read. */
export const waysOf = (places: readonly PickedPlace[], texts: ReadonlyMap<PageIndex, PageText>): MergeWays => mergeWays(places, charsIn(texts));

/** What the picks are called as one value. */
export const wholeText = (places: readonly PickedPlace[]): string => mergedText(places.map(({ row, text }) => ({ key: row, text })));

/** The stretch a merge with the text between hides, and its text. */
export function stretchIn(places: readonly PickedPlace[], texts: ReadonlyMap<PageIndex, PageText>): (FindingPlace & { readonly text: string }) | undefined {
  const stretch = stretchOf(places);
  const chars = stretch && charsIn(texts)(stretch.page);
  return stretch && chars && { ...stretch, text: stretchText(chars, stretch.start, stretch.end) };
}

interface MergingOn {
  readonly session: Session;
  readonly document: DocumentId | undefined;
  readonly review: Review;
  /** Selects a mark, whose first edge handle takes the focus; or nothing. */
  readonly select: (mark: number | undefined, focus?: "start") => void;
  /** Tells the user why a merge was refused. */
  readonly refuse: (text: string) => void;
}

const isMerged = ({ marks }: ValueRow): boolean => marks.some(({ merge }) => merge !== undefined);

/** The values picked to merge in the open document. The picks are the app's own: the engine hears of the merge alone. */
export function useMerging({ session, document, review, select, refuse }: MergingOn): Merging {
  const [picks, setPicks] = useState<{ readonly document: DocumentId | undefined; readonly ids: readonly PlaceId[] }>({ document, ids: [] });
  const { said, say } = useSaid();
  // Picks belong to their document, and to the places it still has.
  const places = inOrder(
    (picks.document === document ? picks.ids : []).flatMap((id): PickedPlace[] => {
      const named = placeNamed(review.rows, id);
      if (named?.place.pieces === undefined) return [];
      const { row, place } = named;
      return [{ id, row: row.key, pieces: named.place.pieces, ref: refOf(place), takes: isMerged(row) ? row.places.filter(isPickable).map((each) => each.id) : [id], text: isMerged(row) ? row.name : (place.text ?? row.name) }];
    }),
  );
  const picked = new Set(places.flatMap(({ takes }) => takes));
  const isOn = places.length > 0;
  const cancel = () => setPicks({ document, ids: [] });

  /** Picks the place `pick` after those picked that `stays` keeps; or with none takes out the rest. */
  function change(name: string, stays: (place: PickedPlace) => boolean, pick?: PlaceId) {
    const kept = new Set(places.filter(stays).map(({ id }) => id));
    const ids = [...picks.ids.filter((id) => kept.has(id)), ...(pick === undefined ? [] : [pick])];
    setPicks({ document, ids });
    select(undefined);
    say(`${name} ${pick === undefined ? "taken out" : "picked"}, ${ids.length} picked`);
  }

  function toggleAt(id: PlaceId) {
    const named = placeNamed(review.rows, id);
    if (named === undefined) return;
    if (!isPickable(named.place)) say(boxText);
    else if (picked.has(id)) change(named.row.name, ({ takes }) => !takes.includes(id));
    else change(named.row.name, () => true, id);
  }

  const pickedIn = (row: ValueRow) => (isMerged(row) ? [] : picks.ids.flatMap((id) => (picked.has(id) ? row.places.flatMap((place, at) => (place.id === id ? [at] : [])) : [])));

  const isFree = (place: RowPlace | undefined) => place !== undefined && isPickable(place) && !picked.has(place.id);

  function movePick(row: ValueRow, to: number) {
    const [was, next] = [row.places[pickedIn(row).at(-1) ?? -1], row.places[to]];
    if (was === undefined || next === undefined) return;
    if (isFree(next)) setPicks({ document, ids: picks.ids.map((id) => (id === was.id ? next.id : id)) });
    review.show(next);
  }

  function stepPick(row: ValueRow, to: number) {
    const from = pickedIn(row).at(-1);
    const count = row.places.length;
    if (from === undefined) return;
    const by = to === (from + 1) % count ? 1 : -1;
    const free = row.places.map((_, step) => (to + by * step + count) % count).find((at) => isFree(row.places[at]));
    if (free !== undefined) movePick(row, free);
  }

  useWindowKeyDown((event) => {
    if (event.key === "Escape" && isOn && !event.defaultPrevented) cancel();
  });

  return {
    isOn,
    picked,
    places,
    has: ({ places: own }) => own.some(({ id }) => picked.has(id)),
    toggle(row) {
      const gone = review.selectedIn(row);
      const at = [...(gone === undefined ? [] : row.places.slice(gone, gone + 1)), ...row.places].find(isPickable);
      if (places.some((place) => place.row === row.key)) change(row.name, (place) => place.row !== row.key);
      else if (at === undefined) say(boxText);
      else {
        change(row.name, () => true, at.id);
        review.show(at);
      }
    },
    pickedIn,
    movePick,
    stepPick,
    toggleAt,
    cancel,
    merge(how) {
      if (document === undefined) return;
      const names = wholeText(places);
      cancel();
      void session.review.merge(document, places.map(({ ref }) => ref), how).then((merged) => {
        if (!merged.ok) refuse(mergeFailed);
        else {
          select(merged.value.markId, "start");
          say(`Merged ${names}`);
        }
      });
    },
    said,
  };
}
