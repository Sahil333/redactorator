// A document's places of each value: the hidden ones, `marks`, and those the user left readable,
// `visible`, which together make a row of the list (docs/designs/phased-workbench.md, section 3).
// A row reaches every place of its value, or only here: a place found later joins it ticked or
// unticked by that, and only a row that reaches every place is hidden across the project. Pure
// functions; no place is ever in both lists.
import { coveredBox, itemKey, markedText, markKey, nextId, rowKey, type Mark, type MarkSource, type MarkTarget } from "./marks";

/** A document's hidden places and the places it left visible. */
export interface Places {
  readonly marks: readonly Mark[];
  readonly visible: readonly Mark[];
}

/** How far a row reaches: every place of its value, or only the places it has here. */
export type RowReach = "every" | "here";

/** The next free id: marks and visible places share one run of ids, so a place keeps its id as it is ticked and unticked. */
export const nextPlaceId = ({ marks, visible }: Places): Mark["id"] => nextId([...marks, ...visible]);

/**
 * Whether the row `key` (`rowKey`) reaches only here: every place of it says so. A row whose
 * places differ, as when a settled finding joins a row that reached only here, reaches every place.
 */
export function reachesHere({ marks, visible }: Places, key: string): boolean {
  const row = [...marks, ...visible].filter((mark) => rowKey(mark) === key);
  return row.length > 0 && row.every((mark) => mark.reach === "here");
}

/** The item keys of the rows that reach every place: of each, some place does not say it reaches only here. */
export const reachingEvery = ({ marks, visible }: Places): ReadonlySet<string> => new Set([...marks, ...visible].flatMap((mark) => (mark.reach === "here" ? [] : [rowKey(mark)])));

/**
 * The item keys of the values a place joins unticked when it turns up later, in a run or at an
 * approval, so that nothing the user left visible is hidden again by itself (docs/designs/
 * phased-workbench.md, section 3, rule 10). In a row that reaches every place: no place of it is
 * ticked; one it left visible is among `lost`; or its more places were unticked in a review that settled,
 * which says so by `reach: "here"` on each (`settle.ts`). A row that reaches only here decides nothing. A place removed
 * alone that was unticked, or is lost, counts as one left visible.
 */
export function joinUnticked({ marks, visible }: Places, lost: ReadonlySet<Mark["id"]>): ReadonlySet<string> {
  const ticked = new Set(marks.map(rowKey));
  const every = reachingEvery({ marks, visible });
  const isLeft = (place: Mark) => !ticked.has(rowKey(place)) || lost.has(place.id) || place.reach === "here";
  const isOut = (place: Mark) => place.removed?.as !== undefined && (lost.has(place.id) || (place.removed.as === "place" && place.removed.ticked !== true && !ticked.has(itemKey(place))));
  return new Set(visible.flatMap((place) => (isOut(place) ? [itemKey(place)] : every.has(rowKey(place)) && isLeft(place) ? [rowKey(place)] : [])));
}

/** Whether there is a row `key` (`rowKey`): a place hidden or left visible. */
export const listed = ({ marks, visible }: Places, key: string): boolean => [...marks, ...visible].some((mark) => rowKey(mark) === key);

/** The sections of the list, in its order: what was marked by hand, what the pattern stage found, and what the model found. */
export const rowSections = ["manual", "pattern", "model"] as const;
export type RowSection = (typeof rowSections)[number];

/** The section of a row by what made its first place. A value from the gate, or from a build that recorded none, stands with those marked by hand. */
export const sectionOf = (source: MarkSource | undefined): RowSection => (source === "pattern" || source === "model" ? source : "manual");

/**
 * What found or made the row of `key`, an item key: the source of its place made first, so a row
 * keeps its section of the list whatever joins it later. Undefined with no such row, or none recorded.
 */
export const rowSource = ({ marks, visible }: Places, key: string): MarkSource | undefined =>
  [...marks, ...visible].filter((mark) => rowKey(mark) === key).toSorted((a, b) => a.id - b.id)[0]?.source;

/** `mark` reaching only here, or every place. */
export function reaching(mark: Mark, reach: RowReach): Mark {
  if (reach === "here") return mark.reach === "here" ? mark : { ...mark, reach: "here" };
  const { reach: _here, ...every } = mark;
  return mark.reach === undefined ? mark : every;
}

/** `mark` once its value is answered at the gate, by a tick of it or by Keep visible. */
export function withoutAsking(mark: Mark): Mark {
  const { asks: _asks, ...answered } = mark;
  return mark.asks === undefined ? mark : answered;
}

/** Whether a place of `list` holds the whole of `target`: for text, a place of the same value over each of its pieces; for a box, one that covers it. */
export function holds(list: readonly Mark[], target: MarkTarget): boolean {
  if (target.kind === "box") return coveredBox(list, target.page, target.box);
  const key = markKey({ target });
  return key !== undefined && target.pieces.every((piece) => markedText(list, { key, ...piece }));
}

const isWithin = (inner: MarkTarget, outer: MarkTarget): boolean =>
  inner.kind === "text" && outer.kind === "text" && inner.pieces.every((one) => outer.pieces.some((piece) => piece.page === one.page && piece.start <= one.start && one.end <= piece.end));

/** Whether one of two places of one text holds the other. */
export const isOnePlace = (a: MarkTarget, b: MarkTarget): boolean => isWithin(a, b) || isWithin(b, a);

/**
 * Whether a place picked for a merge stands at `at`. There the whole text of a merge is no place of it: in a table, "Tomas" and
 * the last name under the person beside him read as one name too. Nor is it once that merge is removed: its places stay readable.
 */
export const isPickedAt = (list: readonly Mark[], { page, start, end }: { readonly page: number; readonly start: number; readonly end: number }): boolean =>
  list.some(({ merge, target }) => merge !== undefined && target.kind === "text" && target.pieces.some((piece) => piece.page === page && piece.start < end && start < piece.end));

/** The mark of `marks` that already hides the whole of `target`, if one does. */
export const hiddenAt = (marks: readonly Mark[], target: MarkTarget): Mark | undefined => marks.find((mark) => holds([mark], target));

/**
 * Rule 6: the places `ids` hidden, or left visible, each keeping its id and reach. Undefined when
 * one of them is no place of the document's list.
 */
export function withHidden({ marks, visible }: Places, ids: readonly Mark["id"][], hidden: boolean): Places | undefined {
  const moving = new Set(ids);
  if (ids.length === 0 || ids.some((id) => ![...marks, ...visible].some((mark) => mark.id === id && mark.removed === undefined))) return undefined;
  const from = hidden ? visible : marks;
  const moved = from.filter(({ id }) => moving.has(id)).map((mark) => (hidden ? withoutAsking(mark) : mark));
  const stays = from.filter(({ id }) => !moving.has(id));
  return hidden ? { marks: [...marks, ...moved], visible: stays } : { marks: stays, visible: [...visible, ...moved] };
}

/**
 * Rules 3 and 5: the row of `key` reaching every place, every place of it ticked, those left
 * visible before too; or reaching only here, with no tick changed. Undefined when there is no such row.
 */
export function withReach<T extends Places>(rows: T, key: string, reach: RowReach): T | undefined {
  const { marks, visible } = rows;
  const isOne = (mark: Mark) => rowKey(mark) === key;
  if (!listed({ marks, visible }, key)) return undefined;
  const reached = (list: readonly Mark[]) => list.map((mark) => (isOne(mark) ? reaching(mark, reach) : mark));
  if (reach === "here") return { ...rows, marks: reached(marks), visible: reached(visible) };
  return { ...rows, marks: [...reached(marks), ...visible.filter(isOne).map((mark) => withoutAsking(reaching(mark, "every")))], visible: visible.filter((mark) => !isOne(mark)) };
}

/** Every place of the value `key`, an item key, ticked, those merged with others too, and its own row reaching every place. */
export function withValueTicked<T extends Places>(rows: T, key: string): T {
  const isLeft = (mark: Mark) => itemKey(mark) === key;
  const ticked = { ...rows, marks: [...rows.marks, ...rows.visible.filter(isLeft).map(withoutAsking)], visible: rows.visible.filter((mark) => !isLeft(mark)) };
  return withReach(ticked, key, "every") ?? ticked;
}

/**
 * New marks by hand. By a type's name (`every`), rules 1 and 3: every place of their values is
 * ticked and the rows reach every place; a place of theirs that a new mark holds goes, as the mark takes
 * its stand, in the merge it was in. By "Only here", rule 4: each ticks its one place and unticks nothing, and reaches only
 * here unless its value is listed reaching every place, which stays so. The other places of a value
 * not listed before join as its spread finds them.
 */
export function withMarked<T extends Places>(places: T, made: readonly Mark[], reach: RowReach): T {
  const keys = new Set(made.map(itemKey));
  const takes = (each: Mark, mark: Mark) => holds([each], mark.target) || (each.target.kind === "text" && itemKey(each) === itemKey(mark) && holds([mark], each.target));
  const takenOver = (mark: Mark) => keys.has(itemKey(mark)) && made.some((each) => takes(each, mark));
  const merged = [...places.marks, ...places.visible].filter((mark) => mark.merge !== undefined && takenOver(mark));
  const own = made.map((each): Mark => {
    const merge = merged.find((mark) => takes(each, mark))?.merge;
    return merge === undefined ? each : { ...each, merge };
  });
  const before = { ...places, marks: places.marks.filter((mark) => !takenOver(mark)), visible: places.visible.filter((mark) => !takenOver(mark)) };
  if (reach === "every") {
    let every: T = before;
    for (const key of keys) every = withValueTicked(every, key);
    return { ...every, marks: [...every.marks, ...own] };
  }
  const here = (mark: Mark) => !listed(places, rowKey(mark)) || reachesHere(places, rowKey(mark));
  return { ...before, marks: [...before.marks, ...own.map((mark) => reaching(mark, here(mark) ? "here" : "every"))] };
}

/**
 * Rule 8: the value of a ticked mark of another value that covers part of the visible place
 * `place`, where hiding wins; undefined when none does.
 */
export function partlyHiddenBy(marks: readonly Mark[], place: Mark): Mark | undefined {
  const { target } = place;
  if (target.kind !== "text") return undefined;
  const key = itemKey(place);
  return marks.find(
    (mark) =>
      mark.target.kind === "text" &&
      itemKey(mark) !== key &&
      mark.target.pieces.some((piece) => target.pieces.some((own) => own.page === piece.page && piece.start < own.end && own.start < piece.end)),
  );
}
