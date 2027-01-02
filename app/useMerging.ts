import { useMemo, useState } from "react";
import type { Kept, MergedStandIns, Session } from "../engine/api/facade";
import type { RowPlaceRef, SessionState } from "../engine/api/state";
import type { OtherValue, Spelled } from "../engine/model/acrossFiles";
import type { PageText } from "../engine/model/document";
import type { FindingPlace } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { inOrder, mergeWays, stretchOf, stretchText, type MergeHow, type MergeKind, type MergeWays, type Picked } from "../engine/model/merges";
import { mergedText } from "../engine/model/marks";
import { REDACTED, type MarkType } from "../engine/model/markTypes";
import { joined, type DocumentId } from "../engine/model/project";
import { allAlike } from "../engine/model/spellings";
import { useSaid } from "./useSaid";
import { useWindowKeyDown } from "./useWindowKeyDown";
import { mergeNames } from "./marks";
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

/** A way to merge what is picked: the places picked, with the text between or alone, or the rows they are in, as one value. */
export type MergeWay = MergeHow | "one";

/** What a one value merge left apart: the row it made, and the stand-ins other files keep. */
export interface LeftApart {
  readonly row: string;
  readonly keeps: readonly Kept[];
}

export interface Merging {
  /** Whether a value is picked: a plain click then picks another, or takes one out. */
  readonly isOn: boolean;
  /** The way the user pointed at last in the card, which stays chosen as the picks move and the ways fold away; undefined, the likeliest. */
  readonly chosen: MergeWay | undefined;
  /** `kind`: what the card calls it. Said to a screen reader, with how many places it takes. */
  readonly choose: (way: MergeWay | undefined, kind?: MergeKind) => void;
  /** Whether the merge would take every place of the rows picked: a one value merge, chosen or the likeliest. */
  readonly takesAll: boolean;
  /** Whether the rows picked read alike, so that they are likely one value. */
  readonly isAlike: boolean;
  /** The places the merge would take, by their ids. */
  readonly picked: ReadonlySet<PlaceId>;
  /** The places picked, in the order they stand. */
  readonly places: readonly PickedPlace[];
  /** The rows picked, in the order they were. */
  readonly rows: readonly ValueRow[];
  /** The values of other files that can be picked; undefined with no other file, or with a Redacted value picked (docs/designs/merge-across-files.md, section 1). */
  readonly elsewhere: readonly OtherValue[] | undefined;
  /** Those of them picked, in the order they were. */
  readonly others: readonly OtherValue[];
  /** Picks a value of other files, or takes it out. */
  readonly toggleOther: (value: OtherValue) => void;
  /** Every spelling of the values picked. */
  readonly spelled: readonly Spelled[];
  /** Where the stand-in of the values picked as one comes from; undefined while fewer than two are. */
  readonly standIns: MergedStandIns | undefined;
  /** Whether the card says the stand-in: in Pseudonymise, where one is written. */
  readonly showsStandIn: boolean;
  /** The files the last merge left with another stand-in, which a new version takes up, while that merge stands; a new object for each. */
  readonly left: LeftApart | undefined;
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
  /** `isPlain`: nothing stands between the values, so that either way gives the same. */
  readonly merge: (how: MergeHow, isPlain: boolean) => void;
  /** Makes the rows picked one value, named by the spelling `main`, a row's key, and of type `type`. */
  readonly mergeAsOne: (main: { readonly key: string; readonly text: string }, type: MarkType) => void;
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
  readonly state: Pick<SessionState, "project" | "detection" | "mode" | "standIns">;
  /** Selects a mark, whose first edge handle takes the focus; or nothing. */
  readonly select: (mark: number | undefined, focus?: "start") => void;
  /** Tells the user why a merge was refused. */
  readonly refuse: (text: string) => void;
}

/** Whether a row is taken whole: one of several values, or of several spellings. */
const isMerged = ({ merge }: ValueRow): boolean => merge === "values" || merge === "one";

/** The places picked in a document, in the order they were, and the way chosen to merge them. */
interface Picks {
  readonly document: DocumentId | undefined;
  readonly ids: readonly PlaceId[];
  readonly others: readonly OtherValue[];
  readonly chosen: MergeWay | undefined;
}

const nothing: readonly OtherValue[] = [];

/** "2 picked, in 2 files": how many values of this file and of others, counted together. */
export const acrossText = (rows: number, others: readonly OtherValue[]): string => `${rows + others.length} picked, in ${new Set(others.map(({ files: [file] }) => file)).size + 1} files`;

/** Whether a merge of the rows `rows` would take every place they have, with `chosen` the way chosen: a one value merge, chosen or the likeliest. */
const takesEvery = (rows: readonly ValueRow[], chosen: MergeWay | undefined): boolean => (chosen === undefined ? allAlike(rows.map(({ name }) => name)) : chosen === "one");

/** How many places a merge takes: "2 picked", or every place of the rows, "all 5 places". */
const takenCount = (rows: readonly ValueRow[], picked: number, all: boolean): string => (all ? `all ${rows.reduce((sum, row) => sum + row.places.length, 0)} places` : `${picked} picked`);

/** What the other files hide, to merge with the rows `picked`; undefined where it can't be: with no other file, or no value picked, or a Redacted one. */
function useElsewhere(session: Session, document: DocumentId | undefined, { project, detection, standIns }: MergingOn["state"], picked: readonly ValueRow[]) {
  const canLook = picked.length > 0 && joined(project).length > 1 && standIns !== "unreadable" && !picked.some(({ types }) => types.includes(REDACTED));
  // It changes with the project and with what a run there finds, and is read while values are picked alone.
  return useMemo(() => {
    const read = canLook && document !== undefined ? session.review.elsewhere(document) : undefined;
    return read?.ok === true ? read.value : undefined;
  }, [session, document, canLook, project, detection]);
}

/** Where the stand-in of `spelled`, every spelling of the rows `rows` and of values of other files, comes from as one value; undefined for fewer than two. */
function standInsFor(session: Session, document: DocumentId | undefined, rows: readonly ValueRow[], spelled: readonly Spelled[]): MergedStandIns | undefined {
  if (document === undefined || spelled.length < 2) return undefined;
  // One of a merge can have gone out typed as the merge, or as it was before.
  const asTyped = rows.flatMap(({ type, merge, spellings }) => (merge === "one" ? spellings.map((each) => ({ ...each, type })) : []));
  const read = session.review.standInsOf(document, [...asTyped, ...spelled]);
  return read.ok ? read.value : undefined;
}

/** The values picked to merge in the open document. The picks are the app's own: the engine hears of the merge alone. */
export function useMerging({ session, document, state, review, select, refuse }: MergingOn): Merging {
  const [picks, setPicks] = useState<Picks>({ document, ids: [], others: [], chosen: undefined });
  const [left, setLeft] = useState<Merging["left"]>(undefined);
  const { said, say } = useSaid();
  // Picks belong to their document, and to the places it still has.
  const pickedIds = picks.document === document ? picks.ids : [];
  const places = inOrder(
    pickedIds.flatMap((id): PickedPlace[] => {
      const named = placeNamed(review.rows, id);
      if (named?.place.pieces === undefined) return [];
      const { row, place } = named;
      return [{ id, row: row.key, pieces: named.place.pieces, ref: refOf(place), takes: isMerged(row) ? row.places.filter(isPickable).map((each) => each.id) : [id], text: isMerged(row) ? row.name : (place.text ?? row.name) }];
    }),
  );
  const rowsOf = (ids: readonly PlaceId[]) => [...new Set(ids.flatMap((id) => placeNamed(review.rows, id)?.row ?? []))];
  const pickedRows = rowsOf(pickedIds);
  const isAlike = allAlike(pickedRows.map(({ name }) => name));
  const isOn = places.length > 0;
  const elsewhere = useElsewhere(session, document, state, pickedRows);
  const others = picks.document === document && elsewhere !== undefined ? picks.others : nothing;
  const spelled: readonly Spelled[] = [...pickedRows.flatMap(({ spellings }) => spellings), ...others.flatMap(({ spellings }) => spellings)];
  const chosen = picks.document === document && pickedRows.length + others.length > 1 ? picks.chosen : undefined;
  const takesAll = others.length > 0 || takesEvery(pickedRows, chosen);
  const picked = new Set(takesAll ? pickedRows.flatMap((row) => row.places.filter(isPickable).map(({ id }) => id)) : places.flatMap(({ takes }) => takes));
  const cancel = () => setPicks({ document, ids: [], others: [], chosen: undefined });

  const merged = standInsFor(session, document, pickedRows, spelled);

  /** Picks the place `pick` after those picked that `stays` keeps; or with none takes out the rest. Another value lets go of the way chosen. */
  function change(name: string, stays: (place: PickedPlace) => boolean, pick?: PlaceId) {
    const kept = new Set(places.filter(stays).map(({ id }) => id));
    const ids = [...picks.ids.filter((id) => kept.has(id)), ...(pick === undefined ? [] : [pick])];
    const isSameRow = pick !== undefined && pickedRows.some((row) => row.places.some(({ id }) => id === pick));
    const next = isSameRow ? chosen : undefined;
    const rows = rowsOf(ids);
    setPicks({ document, ids, others: ids.length === 0 ? [] : others, chosen: next });
    select(undefined);
    say(`${name} ${pick === undefined ? "taken out" : "picked"}, ${others.length > 0 && ids.length > 0 ? acrossText(rows.length, others) : takenCount(rows, ids.length, takesEvery(rows, next))}`);
  }

  function toggleAt(id: PlaceId) {
    const named = placeNamed(review.rows, id);
    if (named === undefined) return;
    if (!isPickable(named.place)) say(boxText);
    // Every place of the row is taken, so a press on one takes the value out.
    else if (takesAll && places.some(({ row }) => row === named.row.key)) change(named.row.name, ({ row }) => row !== named.row.key);
    else if (picked.has(id)) change(named.row.name, ({ takes }) => !takes.includes(id));
    else change(named.row.name, () => true, id);
  }

  const own = new Set(places.map(({ id }) => id));
  const pickedIn = (row: ValueRow) => (isMerged(row) ? [] : picks.ids.flatMap((id) => (own.has(id) ? row.places.flatMap((place, at) => (place.id === id ? [at] : [])) : [])));

  const isFree = (place: RowPlace | undefined) => place !== undefined && isPickable(place) && !own.has(place.id);

  function movePick(row: ValueRow, to: number) {
    const [was, next] = [row.places[pickedIn(row).at(-1) ?? -1], row.places[to]];
    if (was === undefined || next === undefined) return;
    if (isFree(next)) setPicks({ document, ids: picks.ids.map((id) => (id === was.id ? next.id : id)), others, chosen });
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

  /** What a merge came to: its row selected and said, or why it was refused. */
  function landed(merged: Awaited<ReturnType<Session["review"]["merge"]>>, words: string) {
    if (!merged.ok) refuse(mergeFailed);
    else {
      select(merged.value.markId, "start");
      say(words);
    }
  }

  useWindowKeyDown((event) => {
    if (event.key === "Escape" && isOn && !event.defaultPrevented) cancel();
  });

  return {
    isOn,
    chosen,
    choose(way, kind = way) {
      if (way === chosen) return;
      setPicks((was) => ({ ...was, chosen: way }));
      if (kind !== undefined) say(`${mergeNames[kind]}, ${takenCount(pickedRows, places.length, way === "one")}`);
    },
    takesAll,
    isAlike,
    picked,
    places,
    rows: pickedRows,
    elsewhere,
    others,
    toggleOther(value) {
      const isOut = others.some(({ key, type }) => key === value.key && type === value.type);
      // A merge has one row for a text, so the same text of another type makes way.
      const rest = others.filter((each) => each.key !== value.key);
      const next = isOut ? rest : [...rest, value];
      setPicks({ document, ids: picks.ids, others: next, chosen: undefined });
      say(`${value.text} ${isOut ? "taken out" : "picked"}, ${next.length === 0 ? takenCount(pickedRows, places.length, false) : acrossText(pickedRows.length, next)}`);
    },
    spelled,
    standIns: merged,
    showsStandIn: state.mode === "pseudonymise",
    left: review.rows.some(({ key, merge }) => merge === "one" && key === left?.row) ? left : undefined,
    has: (row) => places.some((place) => place.row === row.key),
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
    merge(how, isPlain) {
      if (document === undefined) return;
      const names = wholeText(places);
      cancel();
      void session.review.merge(document, places.map(({ ref }) => ref), how).then((merged) => landed(merged, isPlain ? `Merged ${names}` : `${mergeNames[how]}: ${names}`));
    },
    mergeAsOne(main, type) {
      if (document === undefined) return;
      const refs = pickedRows.flatMap((row) => places.find((place) => place.row === row.key)?.ref ?? []);
      cancel();
      void session.review.mergeAsOne(document, refs, { main: main.key, type, others: others.flatMap(({ spellings }) => spellings) }).then((done) => {
        landed(done, `${mergeNames.one}: ${main.text}, ${spelled.length} spellings`);
        if (done.ok) setLeft(merged !== undefined && merged.keeps.length > 0 ? { row: main.key, keeps: merged.keeps } : undefined);
      });
    },
    said,
  };
}
