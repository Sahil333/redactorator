// Moving an edge of a row's place (docs/designs/phased-workbench.md, section 5). The row's other
// places follow where they can read as the new text too; one that can't keeps what it hid, and is
// a row of its own. Where the new text has a row, the places join it. Pure, over the document's
// places and its page texts, so a move lands whole.
import { edgePage, endReading, startReading, trimmedRange, type EdgePage, type PageChars } from "./edges";
import { overlaps, type Edge, type FindingPlace, type TickedPlace } from "./findings";
import { isPageIndex } from "./geometry";
import { itemKey, markKey, type Edged, type Mark, type MarkSource, type TextTarget } from "./marks";
import { cutAt, cutOf, keptSpan, plainKey, type KeyPlaces } from "./match";
import type { MarkType } from "./markTypes";
import { keptText, type Merge, type MergedAs, type MergePart, type Rows } from "./merges";
import { isOnePlace, nextPlaceId, reachesHere, reaching, rowSource, sectionOf, type RowReach } from "./places";
import { selectedTarget, textTarget, type Texts } from "./selection";

type TextMark = Mark & { readonly target: TextTarget };

const isText = (mark: Mark | undefined): mark is TextMark => mark?.target.kind === "text";

/** What a move is worked out on: the document's page texts, where a text stands in them, its lost places, and the rows an open review has. */
export interface EdgesOn {
  readonly pages: Texts;
  readonly chars: PageChars;
  readonly others: KeyPlaces;
  readonly lost: ReadonlySet<Mark["id"]>;
  /** What found each value with an open finding, its type, and how far its row reaches. */
  readonly found: ReadonlyMap<string, FoundRow>;
}

/** What the row of an open finding gives a place that joins it. */
export interface FoundRow {
  readonly source: MarkSource;
  readonly type: MarkType;
  readonly reach: RowReach;
  /** Where it stands, and which of those places are ticked. */
  readonly places: readonly Pick<TickedPlace, "span" | "ticked">[];
}

const pageOf = ({ chars }: Pick<EdgesOn, "chars">, page: FindingPlace["page"]): EdgePage | undefined => {
  const found = chars.get(page);
  return found && edgePage(found);
};

/** The range `piece` covers once its edges are at `start` and `end` of its page, spaces at its ends left out; undefined when it can't. */
function movedPiece(on: EdgesOn, { page, start: from, end: to }: FindingPlace, start: number, end: number): FindingPlace | undefined {
  const text = pageOf(on, page);
  const range = text && trimmedRange(text, start, end);
  // An edge taken past the other one leaves nothing of the place.
  return range === undefined || range.start >= to || range.end <= from ? undefined : { page, ...range };
}

/** A target over `ranges`, as a mark made by hand has one, an end inside a word kept as such, or as what Auto found has. */
function targetOver({ pages }: EdgesOn, ranges: readonly FindingPlace[], byHand: boolean): TextTarget | undefined {
  const made = (byHand ? selectedTarget : textTarget)(pages, ranges);
  return typeof made === "string" ? undefined : made;
}

/** A target over `range` that reads as `key`, its ends inside a word where the key says so. */
function targetAs({ pages }: EdgesOn, range: FindingPlace, key: string): TextTarget | undefined {
  const made = textTarget(pages, [range]);
  const cut = cutOf(key);
  return typeof made === "string" ? undefined : { ...made, ...(cut && { cut }) };
}

const isByHand = ({ source }: Mark): boolean => sectionOf(source) === "manual";

/** The target of `mark` with `edge` at `at`, on its first page or its last; undefined when that fits no page, changes nothing, or leaves nothing. */
function movedTarget(on: EdgesOn, mark: TextMark, edge: Edge, at: number): TextTarget | undefined {
  const { pieces } = mark.target;
  const moving = edge === "start" ? 0 : pieces.length - 1;
  const ranges = pieces.map((piece, index) => (index === moving ? movedPiece(on, piece, edge === "start" ? at : piece.start, edge === "end" ? at : piece.end) : piece));
  const moved = ranges.flatMap((range) => (range === undefined ? [] : [{ page: range.page, start: range.start, end: range.end }]));
  const was = pieces[moving];
  const now = moved[moving];
  if (moved.length !== pieces.length || (was?.start === now?.start && was?.end === now?.end)) return undefined;
  return targetOver(on, moved, isByHand(mark));
}

/** Whether the end of `target` that `edge` names lies inside a word. */
function isCutAt(on: EdgesOn, [first, ...rest]: readonly FindingPlace[], edge: Edge): boolean {
  const last = rest.at(-1) ?? first;
  if (first === undefined || last === undefined) return false;
  const cut = cutAt(on.chars.get(first.page) ?? [], first.start, on.chars.get(last.page) ?? [], last.end);
  return cut === "both" || cut === edge;
}

/** How far `chars` go on from `at` as `run` does, in the direction `step`; `at` itself unless all of `run` is there. */
function along(chars: readonly string[], at: number, run: readonly string[], step: 1 | -1): number {
  const reads = run.every((c, index) => chars[step === 1 ? at + index : at - 1 - index] === c);
  return reads ? at + step * run.length : at;
}

/** A move of one edge as the row's other places follow it: the text to read as, and the characters at the edge that no key keeps. */
interface Followed {
  readonly edge: Edge;
  readonly key: string;
  readonly fringe: readonly string[];
  readonly isCut: boolean;
}

/**
 * Where the place `mark` stands once it reads as the moved one does: its other edge stays, and the
 * new text runs from there. Undefined where it does not, or where it would end inside a word that
 * the moved place leaves whole. One over a page's end follows nothing.
 */
function followedTarget(on: EdgesOn, { target: { pieces } }: TextMark, moving: Followed): TextTarget | undefined {
  const [piece, ...more] = pieces;
  const page = more.length === 0 ? pageOf(on, piece.page) : undefined;
  if (page === undefined) return undefined;
  const range = stillAts(page, piece, moving.edge).flatMap((at) => followedRange(page, piece, at, moving) ?? [])[0];
  if (range === undefined || (!moving.isCut && isCutAt(on, [range], moving.edge))) return undefined;
  const made = targetAs(on, range, moving.key);
  return made !== undefined && markKey({ target: made }) === moving.key ? made : undefined;
}

/** Where the text of `piece` can start from its still edge: a bracket there is no part of a text that lacks its partner, and is once the text has it. */
function stillAts(page: EdgePage, piece: FindingPlace, edge: Edge): number[] {
  const own = keptSpan(page.chars.slice(piece.start, piece.end));
  if (edge === "end") return Array.from({ length: own.start + 1 }, (_, at) => piece.start + at);
  return Array.from({ length: piece.end - piece.start - own.end + 1 }, (_, at) => piece.end - at);
}

/** The range of `piece` once its text runs from the still edge `at` over the new key and what follows it; undefined where the page reads otherwise. */
function followedRange(page: EdgePage, piece: FindingPlace, at: number, { edge, key, fringe }: Followed): FindingPlace | undefined {
  const plain = plainKey(key);
  const reached = edge === "end" ? endReading(page, at, plain) : startReading(page, at, plain);
  if (reached === undefined) return undefined;
  const to = along(page.chars, reached, fringe, edge === "end" ? 1 : -1);
  return edge === "end" ? { page: piece.page, start: piece.start, end: to } : { page: piece.page, start: to, end: piece.end };
}

/** The characters of `target` at `edge` that its key drops, from the text outwards. */
function fringeOf({ chars }: EdgesOn, { pieces }: TextTarget, edge: Edge): string[] {
  const piece = edge === "end" ? (pieces.at(-1) ?? pieces[0]) : pieces[0];
  const text = (chars.get(piece.page) ?? []).slice(piece.start, piece.end);
  const { start, end } = keptSpan(text);
  return edge === "end" ? text.slice(end) : text.slice(0, start).toReversed();
}

/** The row the text `key` has already, marked or found; undefined where it has none. */
export const rowJoined = (rows: Rows, key: string, found: EdgesOn["found"]): MergedAs | undefined => rowOf(rows, key, () => false, found);

/** The row a new text joins: what it gives the places, or nothing where the text has no row yet. */
function rowOf({ marks, visible }: Rows, key: string, isMoving: (mark: Mark) => boolean, found: EdgesOn["found"]): MergedAs | undefined {
  const there = { marks: marks.filter((mark) => !isMoving(mark)), visible: visible.filter((mark) => !isMoving(mark)) };
  const [one] = [...there.marks, ...there.visible].filter((mark) => itemKey(mark) === key);
  if (one === undefined) return found.get(key);
  return { source: rowSource(there, key), type: one.type, reach: reachesHere(there, key) ? "here" : "every" };
}

/** `merges` once places of the value `from` read as `to`: the new text in its place, or before it while some still read as it. A new text that has a row of its own leaves the merge. */
function mergesMoved(merges: readonly Merge[], from: string, to: Pick<MergePart, "key" | "text">, { remains, isRow }: { readonly remains: boolean; readonly isRow: boolean }): Merge[] {
  return merges.flatMap((merge) => {
    if (!merge.parts.some(({ key }) => key === from)) return [merge];
    const isIn = isRow || merge.parts.some(({ key }) => key === to.key);
    const parts = merge.parts.flatMap((part) => (part.key === from ? [...(isIn ? [] : [{ ...part, ...to }]), ...(remains ? [part] : [])] : [part]));
    return parts.length < 2 ? [] : [{ parts }];
  });
}

/** A move of one edge of the place `mark`, worked out as far as where each place that moves with it comes to stand. */
interface Move {
  readonly mark: TextMark;
  /** The text it read as, and the one it reads as now. */
  readonly was: string;
  readonly key: string;
  /** Names the rows that were one before their edges moved. */
  readonly by: Mark["id"];
  /** The places of its row, those an earlier move left behind or brought in, and itself. */
  readonly mates: ReadonlySet<Mark["id"]>;
  /** Where it and each that follows it stand now. */
  readonly targets: ReadonlyMap<Mark["id"], TextTarget>;
}

const isKinOf = ({ edged }: Mark, by: Mark["id"]): boolean => edged !== undefined && edged.by === by && edged.role !== "moved" && edged.own !== true;

/** The move that puts `edge` of the place `id` at `at`; undefined when it can't be there. */
function moveOf(rows: Rows, id: Mark["id"], edge: Edge, at: number, on: EdgesOn): Move | undefined {
  const every = [...rows.marks, ...rows.visible];
  const mark = every.find((each) => each.id === id);
  if (!isText(mark) || on.lost.has(id)) return undefined;
  const target = movedTarget(on, mark, edge, at);
  const key = target && markKey({ target });
  if (target === undefined || key === undefined) return undefined;
  const was = itemKey(mark);
  const by = mark.edged?.role === "moved" ? mark.edged.by : mark.id;
  const moving: Followed = { edge, key, fringe: fringeOf(on, target, edge), isCut: isCutAt(on, target.pieces, edge) };
  const mates = every.filter(isText).filter((each) => each !== mark && !on.lost.has(each.id) && (itemKey(each) === was || isKinOf(each, by)));
  const followed = mates.flatMap((mate): [Mark["id"], TextTarget][] => {
    const to = followedTarget(on, mate, moving);
    return to === undefined ? [] : [[mate.id, to]];
  });
  return { mark, was, key, by, mates: new Set([id, ...mates.map((mate) => mate.id)]), targets: new Map([[id, target], ...followed]) };
}

/** Where the places of a move come to stand, once no two of the new text stand on one. */
interface Stands {
  readonly targets: ReadonlyMap<Mark["id"], TextTarget>;
  /** The places another stands in for now. */
  readonly gone: ReadonlySet<Mark["id"]>;
  /** Whether the text was hidden where the moved place stands now. */
  readonly isHidden: boolean;
  /** The places of a merge that took the stand of a value of its own, and so are one: Split leaves them. */
  readonly own: ReadonlySet<Mark["id"]>;
}

/** The moved place takes its stand, hidden if either was, and one that follows gives way to what stands. */
function standsOf(rows: Rows, { mark, key, mates, targets }: Move, found: FoundRow | undefined): Stands {
  const left = new Set(rows.visible.map(({ id }) => id));
  const merged = new Set([...rows.marks, ...rows.visible].filter((each) => each.merged).map(({ id }) => id));
  const isFound = ({ pieces }: TextTarget, isTicked: boolean) => found?.places.some(({ span, ticked }) => ticked === isTicked && pieces.some((piece) => overlaps(piece, span))) === true;
  const target = targets.get(mark.id) ?? mark.target;
  const standing = [...rows.marks, ...rows.visible].filter((each) => itemKey(each) === key && !mates.has(each.id));
  const under = standing.filter((each) => isOnePlace(each.target, target)).map(({ id }) => id);
  const stands = [...standing.filter(({ id }) => !under.includes(id)), { ...mark, target }];
  const kept = new Map([[mark.id, target]]);
  /** The places that gave way, each with those that stand there. */
  const gaveWay: [Mark["id"], readonly Mark["id"][]][] = under.map((id) => [id, [mark.id]]);
  for (const [id, to] of [...targets].filter(([follower]) => follower !== mark.id)) {
    const held = stands.filter((each) => isOnePlace(each.target, to)).map((each) => each.id);
    const isLeftThere = !held.includes(mark.id) && (isFound(to, false) || held.some((each) => left.has(each)));
    // Hidden, it doesn't follow onto a place the user left visible: it stays, and hides what it hid.
    if (isLeftThere && !left.has(id)) continue;
    kept.set(id, to);
    if (held.length > 0 || (left.has(id) && isFound(to, true))) gaveWay.push([id, held]);
    else stands.push({ ...mark, id, target: to });
  }
  const isHidden = isFound(target, true) || gaveWay.some(([id, held]) => held.includes(mark.id) && !left.has(id));
  return { targets: kept, gone: new Set(gaveWay.map(([id]) => id)), isHidden, own: new Set(gaveWay.flatMap(([id, held]) => (merged.has(id) ? [] : held))) };
}

/** What a move makes of the places of one list: those that move, those left behind, and none that another stands in for. */
function movedList(list: readonly Mark[], { mark, was, by, mates }: Move, { targets, gone, own }: Stands, as: MergedAs): Mark[] {
  const history = historyOf(mark, was);
  const edgedAs = (each: Mark): Edged => {
    const isJoined = each.edged?.role === "joined" && each.id !== mark.id;
    return { by, was: each.edged?.role === "joined" ? each.edged.was : history, role: isJoined ? "joined" : targets.has(each.id) ? "moved" : "left" };
  };
  return list.flatMap((each) => {
    const to = targets.get(each.id);
    if (gone.has(each.id)) return [];
    const { merged: _merged, ...rest } = each;
    const now = own.has(each.id) ? rest : each;
    if (to === undefined) return [mates.has(each.id) && itemKey(each) === was ? { ...now, edged: edgedAs(each) } : now];
    return [{ ...movedAs(now, to, as), edged: edgedAs(each) }];
  });
}

/** The texts the row of `mark` had, the one it reads as, `was`, the last. */
const historyOf = ({ edged }: Mark, was: string): string[] => [...new Set([...(edged?.role === "moved" ? edged.was : []), was])];

/** `mark` at `target`, in the row that `as` tells of. */
function movedAs({ source: _source, ...mark }: Mark, target: TextTarget, { source, type, reach }: MergedAs): Mark {
  return { ...reaching(mark, reach), type, target, ...(source !== undefined && { source }) };
}

/** What a move brought in goes again once the row reads as it did before. */
function withoutJoined(lists: Pick<Rows, "marks" | "visible">, { key, by, mates }: Move, targets: Stands["targets"]): { marks: Mark[]; visible: Mark[] } {
  const isBack = (each: Mark) => isKinOf(each, by) && each.edged?.role === "joined" && each.edged.was.includes(key) && !targets.has(each.id);
  const reads = new Set([...lists.marks, ...lists.visible].filter((each) => mates.has(each.id) && !isBack(each)).map(itemKey));
  const stays = (each: Mark) => !isBack(each) || reads.has(itemKey(each));
  return { marks: lists.marks.filter(stays), visible: lists.visible.filter(stays) };
}

/** A mark as `like` is, at every place where `key` stands and no place of `there` does; ids from `next` on. */
function placesElse(on: EdgesOn, key: string, there: readonly Mark[], like: Omit<Mark, "id" | "target">, next: number): Mark[] {
  const targets = on.others(key).flatMap(({ page, start, end }) => (isPageIndex(page) ? (targetAs(on, { page, start, end }, key) ?? []) : []));
  return targets.filter((target) => !there.some((each) => isOnePlace(each.target, target))).map((target, index) => ({ ...like, id: next + index, target }));
}

/** The places a new text has besides those that moved, which join its row as the moved one is there. */
function joinedPlaces(on: EdgesOn, lists: Pick<Rows, "marks" | "visible">, { mark, was, key, by }: Move, next: number): Mark[] {
  const now = [...lists.marks, ...lists.visible].filter((each) => itemKey(each) === key);
  const { id: _id, target: _target, ...like } = now.find(({ id }) => id === mark.id) ?? mark;
  return placesElse(on, key, now, { ...like, linkId: "", edged: { by, role: "joined", was: historyOf(mark, was) } }, next);
}

/**
 * The places of the texts `keys` that no row lists once some of theirs moved on: those inside what
 * moved, left visible, and so readable once that is unticked.
 */
function leftBehind(on: EdgesOn, lists: Pick<Rows, "marks" | "visible">, keys: ReadonlySet<string>, by: Mark["id"], next: number): Mark[] {
  const made: Mark[] = [];
  for (const key of keys) {
    const own = [...lists.marks, ...lists.visible].filter((each) => itemKey(each) === key);
    const [one] = own;
    if (one === undefined) continue;
    const { id: _id, target: _target, merged: _merged, asks: _asks, ...like } = one;
    made.push(...placesElse(on, key, own, { ...like, linkId: "", isNew: false, edged: { by, role: "left", was: [] } }, next + made.length));
  }
  return made;
}

/** `rows` with `edge` of the place `id` at `at`; undefined when it can't be moved there. */
function withMovedEdge(rows: Rows, id: Mark["id"], edge: Edge, at: number, on: EdgesOn): Rows | undefined {
  const move = moveOf(rows, id, edge, at, on);
  if (move === undefined) return undefined;
  const { mark, was, key, mates } = move;
  if (key === was) return withSameText(rows, move);

  const joining = rowOf(rows, key, (each) => mates.has(each.id), on.found);
  // Else the places that read so again have their row's type and reach, and the others follow the moved one's.
  const as: MergedAs = joining ?? rowOf(rows, key, (each) => each.id === id, new Map()) ?? { type: mark.type, source: mark.source, reach: reachesHere(rows, was) ? "here" : "every" };
  const stands = standsOf(rows, move, on.found.get(key));
  const wasLeft = rows.visible.some((each) => each.id === id);
  let [marks, visible] = [movedList(rows.marks, move, stands, as), movedList(rows.visible, move, stands, as)];
  if (stands.isHidden && wasLeft) [marks, visible] = [[...marks, ...visible.filter((each) => each.id === id)], visible.filter((each) => each.id !== id)];
  ({ marks, visible } = withoutJoined({ marks, visible }, move, stands.targets));

  const next = () => nextPlaceId({ marks: [...rows.marks, ...marks], visible: [...rows.visible, ...visible] });
  if (joining === undefined) (as.reach === "every" && !wasLeft ? marks : visible).push(...joinedPlaces(on, { marks, visible }, move, next()));
  const texts = new Set([...rows.marks, ...rows.visible].filter((each) => mates.has(each.id)).map(itemKey));
  texts.delete(key);
  visible.push(...leftBehind(on, { marks, visible }, texts, move.by, next()));
  const remains = [...marks, ...visible].some((each) => itemKey(each) === was);
  const text = stands.targets.get(id)?.text ?? "";
  return { marks, visible, merges: mergesMoved(rows.merges, was, { key, text: keptText(text) }, { remains, isRow: joining !== undefined }) };
}

/** `rows` after a move over signs that no text keeps: its row's places alone move, and stay one row. */
function withSameText(rows: Rows, { was, targets }: Move): Rows {
  const moved = (list: readonly Mark[]) => list.map((each) => ({ ...each, target: (itemKey(each) === was ? targets.get(each.id) : undefined) ?? each.target }));
  return { marks: moved(rows.marks), visible: moved(rows.visible), merges: rows.merges };
}

/**
 * `rows` with the edges of the place `id`, hidden or left visible, at `start` on its first page and
 * `end` on its last. Undefined for a box, a lost place, and a range that changes or leaves nothing.
 */
export function withMovedEdges(rows: Rows, id: Mark["id"], start: number, end: number, on: EdgesOn): Rows | undefined {
  const mark = [...rows.marks, ...rows.visible].find((each) => each.id === id);
  if (!isText(mark)) return undefined;
  const { pieces } = mark.target;
  const first = start === pieces[0].start ? undefined : withMovedEdge(rows, id, "start", start, on);
  const last = end === (pieces.at(-1) ?? pieces[0]).end ? undefined : withMovedEdge(first ?? rows, id, "end", end, on);
  return last ?? first;
}

/** `rows` with the places `isOne` tells of following no more moves: their row was ticked, typed or spread since. */
export function onItsOwn<T extends Pick<Rows, "marks" | "visible">>(rows: T, isOne: (mark: Mark) => boolean): T {
  const own = (list: readonly Mark[]) => list.map((mark) => (mark.edged !== undefined && mark.edged.own !== true && isOne(mark) ? { ...mark, edged: { ...mark.edged, own: true as const } } : mark));
  return { ...rows, marks: own(rows.marks), visible: own(rows.visible) };
}

/** The place of `rows` that stands where `place` does, reading as `key`: the one a found place became. Another that only runs into it, as in "and and and", is not. */
export const placeAt = ({ marks, visible }: Pick<Rows, "marks" | "visible">, key: string, place: FindingPlace): Mark | undefined =>
  [...marks, ...visible].find((mark) => mark.target.kind === "text" && itemKey(mark) === key && mark.target.pieces.some((piece) => piece.page === place.page && ((piece.start <= place.start && place.end <= piece.end) || (place.start <= piece.start && piece.end <= place.end))));
