import { useState } from "react";
import type { RowPlaceRef, Session } from "../engine/api/facade";
import type { PageText } from "../engine/model/document";
import type { FindingPlace } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { inOrder, mergeWays, stretchOf, stretchText, type MergeHow, type MergeWays, type Picked } from "../engine/model/merges";
import type { DocumentId } from "../engine/model/project";
import { findingPlaceId, markElementId } from "./pageGeometry";
import { useSaid } from "./useSaid";
import { useWindowKeyDown } from "./useWindowKeyDown";
import { placeNamed, refOf, type PlaceId, type Review, type RowPlace, type ValueRow } from "./useReview";

// Picking values to merge (docs/designs/phased-workbench.md, section 5): the first by "Merge
// with…" in its row's menu, or by a click with Cmd or Ctrl; the others by plain clicks.

/** A place picked: its row, where it stands, and its text. */
export interface PickedPlace extends Picked {
  readonly id: PlaceId;
  readonly ref: RowPlaceRef;
  readonly text: string;
  /** The DOM id of the place on its page, while that is drawn. */
  readonly drawnAs: string;
}

export interface Merging {
  /** Whether a value is picked: a plain click then picks another, or takes one out. */
  readonly isOn: boolean;
  /** The places picked, by their ids. */
  readonly picked: ReadonlySet<PlaceId>;
  /** The places picked, in the order they stand. */
  readonly places: readonly PickedPlace[];
  /** The one picked last, by which the card opens. */
  readonly last: PlaceId | undefined;
  /** Whether a place of the row is picked. */
  readonly has: (row: ValueRow) => boolean;
  /** Picks the row at the place gone to last in it, else its first, or takes it out. */
  readonly toggle: (row: ValueRow) => void;
  /** Picks a place on its page, or takes it out. */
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
      const { of } = place;
      return [{ id, row: row.key, pieces: named.place.pieces, ref: refOf(place), text: place.text ?? row.name, drawnAs: "mark" in of ? markElementId(of.mark.id) : findingPlaceId(of.key, of.found.number) }];
    }),
  );
  const picked = new Set(places.map(({ id }) => id));
  const isOn = places.length > 0;
  const cancel = () => setPicks({ document, ids: [] });

  function toggleAt(id: PlaceId) {
    const named = placeNamed(review.rows, id);
    if (named === undefined) return;
    if (!isPickable(named.place)) {
      say(boxText);
      return;
    }
    const isOut = picked.has(id);
    const ids = isOut ? picks.ids.filter((each) => each !== id && picked.has(each)) : [...picks.ids.filter((each) => picked.has(each)), id];
    setPicks({ document, ids });
    select(undefined);
    say(`${named.row.name} ${isOut ? "taken out" : "picked"}, ${ids.length} picked`);
  }

  useWindowKeyDown((event) => {
    if (event.key === "Escape" && isOn && !event.defaultPrevented) cancel();
  });

  return {
    isOn,
    picked,
    places,
    last: picks.ids.findLast((id) => picked.has(id)),
    has: ({ places: own }) => own.some(({ id }) => picked.has(id)),
    toggle(row) {
      const own = row.places.find(({ id }) => picked.has(id));
      const gone = review.selectedIn(row);
      const at = own ?? [...(gone === undefined ? [] : row.places.slice(gone, gone + 1)), ...row.places].find(isPickable);
      if (at === undefined) say(boxText);
      else toggleAt(at.id);
    },
    toggleAt,
    cancel,
    merge(how) {
      if (document === undefined) return;
      const names = [...new Set(places.map(({ text }) => text))];
      cancel();
      void session.review.merge(document, places.map(({ ref }) => ref), how).then((merged) => {
        if (!merged.ok) refuse(mergeFailed);
        else {
          select(merged.value.markId, "start");
          say(`Merged ${names.join(", ")}`);
        }
      });
    },
    said,
  };
}
