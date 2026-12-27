// Removing a value from a document's list (docs/designs/phased-workbench.md, section 3, "A removed
// value"): its places are left visible and say so, `Mark.removed`, which takes them out of every row.
// Bringing one back, and what a run, a mark by hand or a new row of its text does to it. Pure
// functions over a document's places.
import type { FindingPlace } from "./findings";
import { overlaps } from "./findings";
import { byPlace, itemKey, ownRowKey, rowKey, type Mark, type Removed } from "./marks";
import { isOnePlace, reachesHere, reaching, withoutAsking, type Places } from "./places";

type RemovedMark = Mark & { readonly removed: Removed };

export const isRemoved = (mark: Mark): mark is RemovedMark => mark.removed !== undefined;

/** The text of the row a place was removed with; undefined for one removed alone, or with a merge that covered it. */
const headKey = (mark: Mark): string | undefined => (mark.removed === undefined || mark.removed.as !== undefined ? undefined : ownRowKey(mark));

/** The names of the rows removed whole among `visible`: a run going finds none of them again. */
export const removedRows = (visible: readonly Mark[]): ReadonlySet<string> => new Set(visible.flatMap((mark) => headKey(mark) ?? []));

/**
 * Whether a removed place answers, for its document, the question about a value hidden in another one, as Keep visible does
 * (docs/designs/phased-workbench.md, section 3). The one place that decides it: with `false` the gate asks again.
 */
const answersGate = true;

/** The places left visible that answer a question at the gate, and the values removed, which are answered wherever they stand. */
export const gateAnswers = (visible: readonly Mark[]): { readonly places: readonly Mark[]; readonly values: ReadonlySet<string> } => ({
  places: visible.filter((mark) => mark.asks !== true && (answersGate || !isRemoved(mark))),
  values: answersGate ? removedRows(visible) : new Set(),
});

/** One removal: its places, in page order. */
interface Removal {
  readonly by: Removed["by"];
  /** The names of the rows it took: several of a one value merge, none for a place removed alone. */
  readonly rows: readonly string[];
  readonly places: readonly [Mark, ...Mark[]];
}

/** The number of the removal made last among `visible`; 0 when there is none. */
export const lastRemoval = (visible: readonly Mark[]): Removed["by"] => Math.max(0, ...visible.map(({ removed }) => removed?.by ?? 0));

/** The removals among `visible`, the latest last. A place's own come first in each, those that stood under it after. */
export function removalsIn(visible: readonly Mark[]): Removal[] {
  return [...Map.groupBy(visible.filter(isRemoved), ({ removed }) => removed.by)].flatMap(([by, marks]) => {
    const under = (mark: RemovedMark) => Number(mark.removed.as === "under");
    const [first, ...rest] = marks.toSorted((a, b) => under(a) - under(b) || byPlace(a, b));
    return first === undefined ? [] : [{ by, rows: [...new Set(marks.flatMap((mark) => headKey(mark) ?? []))], places: [first, ...rest] }];
  });
}

/** `rows` with the places that `how` tells of removed, in one removal; those it gives nothing for stay. */
export function withRemoved({ marks, visible }: Places, how: (mark: Mark) => { readonly as?: Removed["as"] } | undefined): Places {
  const taken = (list: readonly Mark[], ticked: boolean) =>
    list.flatMap((mark) => {
      const at = isRemoved(mark) ? undefined : how(mark);
      return at === undefined ? [] : [{ mark, ticked, ...at }];
    });
  const removing = [...taken(marks, true), ...taken(visible, false)];
  const by = lastRemoval(visible) + 1;
  const ids = new Set(removing.map(({ mark }) => mark.id));
  const gone = removing.map(({ mark, ticked, as }): Mark => {
    const { edged: _edged, ...own } = withoutAsking(mark);
    return { ...own, removed: { by, ...(ticked && { ticked }), ...(as !== undefined && { as }) } };
  });
  return { marks: marks.filter(({ id }) => !ids.has(id)), visible: [...visible.filter(({ id }) => !ids.has(id)), ...gone] };
}

/** `mark` as it was before its removal. */
function restored(mark: Mark): Mark {
  const { removed: _removed, ...own } = mark;
  return own;
}

/**
 * `rows` with the removed places that `isBack` tells of in the list again, hidden where `isTicked` says. Each joins the row its text
 * has by then, in its type and reach; one whose place that row has already goes.
 */
function back({ marks, visible }: Places, isBack: (mark: RemovedMark) => boolean, isTicked: (mark: RemovedMark) => boolean): Places {
  const coming = visible.filter(isRemoved).filter(isBack);
  if (coming.length === 0) return { marks, visible };
  const ids = new Set(coming.map(({ id }) => id));
  const rest: Places = { marks, visible: visible.filter(({ id }) => !ids.has(id)) };
  const listed = [...rest.marks, ...rest.visible].filter((mark) => !isRemoved(mark));
  // Of several removals of one row, each made with the type it had then, the last says its type.
  const latest = new Map(coming.toSorted((a, b) => a.removed.by - b.removed.by).map((mark) => [ownRowKey(mark), mark.type]));
  const joined = coming.flatMap((mark): { readonly mark: Mark; readonly ticked: boolean }[] => {
    if (listed.some((each) => itemKey(each) === itemKey(mark) && isOnePlace(each.target, mark.target))) return [];
    const key = ownRowKey(mark);
    const row = listed.find((each) => rowKey(each) === key);
    const own = { ...restored(mark), type: latest.get(key) ?? mark.type };
    return [{ mark: row === undefined ? own : { ...reaching(own, reachesHere(rest, key) ? "here" : "every"), type: row.type }, ticked: isTicked(mark) }];
  });
  const those = (ticked: boolean) => joined.filter((each) => each.ticked === ticked).map(({ mark }) => mark);
  return { marks: [...rest.marks, ...those(true)], visible: [...rest.visible, ...those(false)] };
}

/** `rows` with the removal `by` taken back, its places as they were; undefined when there is none. */
export const withBroughtBack = (rows: Places, by: Removed["by"]): Places | undefined =>
  rows.visible.some(({ removed }) => removed?.by === by) ? back(rows, ({ removed }) => removed.by === by, ({ removed }) => removed.ticked === true) : undefined;

/**
 * `rows` with nothing both removed and listed: a removal of a row whose text has a row again, by a mark, a merge or a moved
 * edge, is taken back, its places unticked, so the row lists every place of its text. A place removed alone stays out.
 */
export function withListedBack(rows: Places): Places {
  if (!rows.visible.some(isRemoved)) return rows;
  const listed = new Set([...rows.marks, ...rows.visible].filter((mark) => !isRemoved(mark)).map(rowKey));
  const again = removalsIn(rows.visible).filter((removal) => removal.rows.some((row) => listed.has(row)));
  // One of several spellings lists each of them again, which other removals may have too.
  return again.length === 0 ? rows : withListedBack(withOfferedAgain(rows, new Set(again.map(({ by }) => by))));
}

/**
 * `rows` as a mark by hand of the texts `keys` finds them: every removal of a row that reads as one of them is taken back, and
 * so is every other removed place that reads as one, out of the merge it was removed with, whose other values stay removed. As
 * they were, or for a mark of one place, unticked.
 */
export function withMarkedAgain<T extends Places>(rows: T, keys: ReadonlySet<string>, reach: "every" | "here"): T {
  const whole = new Set(rows.visible.filter(isRemoved).filter((mark) => keys.has(headKey(mark) ?? "")).map(({ removed }) => removed.by));
  const isAlone = (mark: Mark) => isRemoved(mark) && !whole.has(mark.removed.by) && keys.has(itemKey(mark));
  const visible = rows.visible.map((mark) => {
    const { merge: _merge, ...alone } = mark;
    return isAlone(mark) ? alone : mark;
  });
  return { ...rows, ...back({ marks: rows.marks, visible }, (mark) => whole.has(mark.removed.by) || isAlone(mark), ({ removed }) => reach === "every" && removed.ticked === true) };
}

/** What a run found on a page or in a document: the key of a value, and where. */
interface FoundAt {
  readonly key: string;
  readonly place: FindingPlace;
}

/** The removals of `visible`, among those `before`, that a run found again: a value removed whole wherever it finds it, any other where it stood. */
export function foundAgain(visible: readonly Mark[], before: ReadonlySet<Removed["by"]>, hits: readonly FoundAt[]): ReadonlySet<Removed["by"]> {
  const byKey = Map.groupBy(hits, ({ key }) => key);
  const isFound = (mark: RemovedMark) => {
    const key = itemKey(mark);
    const found = byKey.get(key) ?? [];
    if (headKey(mark) === key) return found.length > 0;
    const { target } = mark;
    return target.kind === "text" && target.pieces.some((piece) => found.some(({ place }) => overlaps(piece, place)));
  };
  return new Set(visible.filter(isRemoved).filter((mark) => before.has(mark.removed.by) && isFound(mark)).map(({ removed }) => removed.by));
}

/** `rows` with the removals `again` offered again: listed, every place unticked. */
export const withOfferedAgain = <T extends Places>(rows: T, again: ReadonlySet<Removed["by"]>): T => ({ ...rows, ...back(rows, ({ removed }) => again.has(removed.by), () => false) });
