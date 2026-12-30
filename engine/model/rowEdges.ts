// Moving an edge of a row's place (docs/designs/phased-workbench.md, section 5). The row's other
// places follow where they can read as the new text too; one that can't keeps what it hid, and is
// a row of its own. Where the new text has a row, the places join it. Pure, over the document's
// places and its page texts, so a move lands whole.
import { edgePage, endReading, startReading, trimmedRange, type EdgePage, type PageChars } from "./edges";
import { overlaps, type Edge, type FindingPlace, type TickedPlace } from "./findings";
import { isPageIndex } from "./geometry";
import { itemKey, markKey, rowKey, type Edged, type Mark, type MarkSource, type MergePart, type TextTarget } from "./marks";
import { cutAt, cutOf, keptSpan, plainKey, type KeyPlaces } from "./match";
import type { MarkType } from "./markTypes";
import { apart, keptText, withWholes, type MergedAs } from "./merges";
import { isRemoved } from "./removals";
import { isOnePlace, nextPlaceId, reachesHere, reaching, rowSource, sectionOf, type Places, type RowReach } from "./places";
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
export function targetAs({ pages }: Pick<EdgesOn, "pages">, range: FindingPlace, key: string): TextTarget | undefined {
  const made = textTarget(pages, [{ ...range, key }]);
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
export const rowJoined = (rows: Places, key: string, found: EdgesOn["found"]): MergedAs | undefined => rowOf(rows, key, () => false, found);

/** The row a new text joins: what it gives the places, or nothing where the text has no row yet. */
function rowOf({ marks, visible }: Places, key: string, isMoving: (mark: Mark) => boolean, found: EdgesOn["found"]): MergedAs | undefined {
  const there = { marks: marks.filter((mark) => !isMoving(mark)), visible: visible.filter((mark) => !isMoving(mark)) };
  const [one] = [...there.marks, ...there.visible].filter((mark) => rowKey(mark) === key);
  if (one === undefined) return found.get(key);
  return { source: rowSource(there, key), type: one.type, reach: reachesHere(there, key) ? "here" : "every" };
}

/** The merged row a place is in; undefined for one in its value's own row. */
const mergedRowOf = (mark: Mark): string | undefined => (mark.merge === undefined ? undefined : rowKey(mark));

/**
 * `lists` with the values of the merged row `row` named as they read once places of the value `from` read as `to`: the new text in its
 * place, or before it while some still read as it. A row left with one value is no merge any more.
 */
function renamed(lists: Lists, row: string, from: string, to: MergePart): Lists {
  const own = [...lists.marks, ...lists.visible].filter((each) => mergedRowOf(each) === row);
  const remains = own.some((each) => itemKey(each) === from);
  const before = own[0]?.merge?.parts ?? [];
  const isIn = before.some(({ key }) => key === to.key);
  const parts = before.flatMap((part) => (part.key === from ? [...(isIn ? [] : [to]), ...(remains ? [part] : [])] : [part]));
  const named = (list: readonly Mark[]) =>
    list.map((mark): Mark => {
      const { merge } = mark;
      if (merge === undefined || mergedRowOf(mark) !== row) return mark;
      return parts.length < 2 ? apart(lists, mark) : { ...mark, merge: { ...merge, parts } };
    });
  return { marks: named(lists.marks), visible: named(lists.visible) };
}

/**
 * `lists` once no merged place reads as the row `row` any more: the places where that whole text stands are a value of
 * their own, still hidden, but those that an earlier move brought in, which go again.
 */
function withoutWholes(lists: Lists, row: string): Lists {
  const isIn = (mark: Mark) => rowKey(mark) === row;
  if ([...lists.marks, ...lists.visible].some((mark) => isIn(mark) && mark.merge !== undefined)) return lists;
  const isWhole = (mark: Mark) => isIn(mark) && mark.merged === true;
  const kept = (list: readonly Mark[]) => list.filter((mark) => !isWhole(mark) || mark.edged?.role !== "joined").map((mark): Mark => {
    const { merged: _merged, ...own } = mark;
    return isWhole(mark) ? own : mark;
  });
  return { marks: kept(lists.marks), visible: kept(lists.visible) };
}

/** A document's places as a move is making them. */
interface Lists {
  marks: Mark[];
  visible: Mark[];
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
function moveOf(rows: Places, id: Mark["id"], edge: Edge, at: number, on: EdgesOn): Move | undefined {
  const every = [...rows.marks, ...rows.visible];
  const mark = every.find((each) => each.id === id);
  if (!isText(mark) || on.lost.has(id)) return undefined;
  const target = movedTarget(on, mark, edge, at);
  const key = target && markKey({ target });
  if (target === undefined || key === undefined) return undefined;
  const was = itemKey(mark);
  const by = mark.edged?.role === "moved" ? mark.edged.by : mark.id;
  const moving: Followed = { edge, key, fringe: fringeOf(on, target, edge), isCut: isCutAt(on, target.pieces, edge) };
  const mates = every.filter(isText).filter((each) => each !== mark && !isRemoved(each) && !on.lost.has(each.id) && mergedRowOf(each) === mergedRowOf(mark) && (itemKey(each) === was || isKinOf(each, by)));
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
function standsOf(rows: Places, { mark, key, mates, targets }: Move, found: FoundRow | undefined): Stands {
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
function withoutJoined(lists: Places, { key, by, mates }: Move, targets: Stands["targets"]): Lists {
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
function joinedPlaces(on: EdgesOn, lists: Places, { mark, was, key, by }: Move, next: number): Mark[] {
  const now = [...lists.marks, ...lists.visible].filter((each) => itemKey(each) === key);
  const { id: _id, target: _target, ...like } = now.find(({ id }) => id === mark.id) ?? mark;
  return placesElse(on, key, now, { ...like, linkId: "", edged: { by, role: "joined", was: historyOf(mark, was) } }, next);
}

/**
 * The places of the texts `keys` that no row lists though each has a row, left visible in it, or an approval would hide them.
 * `by`: the place whose move left them behind.
 */
function unlisted(on: EdgesOn, lists: Places, keys: ReadonlySet<string>, next: number, by?: Mark["id"]): Mark[] {
  const made: Mark[] = [];
  for (const key of keys) {
    const own = [...lists.marks, ...lists.visible].filter((each) => itemKey(each) === key);
    // Only a row goes on to the other places of its text, so without one nothing hides them again.
    const one = [...lists.marks, ...lists.visible].find((each) => rowKey(each) === key);
    if (one === undefined) continue;
    const { id: _id, target: _target, merged: _merged, merge: _merge, asks: _asks, edged: _edged, ...like } = one;
    made.push(...placesElse(on, key, own, { ...like, linkId: "", isNew: false, ...(by !== undefined && { edged: { by, role: "left" as const, was: [] } }) }, next + made.length));
  }
  return made;
}

/** `rows` with every place of the texts `keys` in the rows they have now, those no row had left visible: a place taken out of a merge is in a row that goes on to all of them. */
export function withRowsWhole(rows: Places, keys: ReadonlySet<string>, on: EdgesOn): Places {
  return { marks: rows.marks, visible: [...rows.visible, ...unlisted(on, rows, keys, nextPlaceId(rows))] };
}

/** The row that the new text of a move joins, if it has one, and what the places that move are like in the row they are in then. */
function joinedBy(rows: Places, { mark, key, mates }: Move, found: EdgesOn["found"]): { readonly joining: MergedAs | undefined; readonly as: MergedAs } {
  const own: MergedAs = { type: mark.type, source: mark.source, reach: reachesHere(rows, rowKey(mark)) ? "here" : "every" };
  // A place merged with others stays with them, whatever row its new text has.
  if (mark.merge !== undefined) return { joining: undefined, as: own };
  const joining = rowOf(rows, key, (each) => mates.has(each.id), found);
  // Else the places that read so again have their row's type and reach, and the others follow the moved one's.
  return { joining, as: joining ?? rowOf(rows, key, (each) => each.id === mark.id, new Map()) ?? own };
}

/** `rows` with `edge` of the place `id` at `at`; undefined when it can't be moved there. */
function withMovedEdge(rows: Places, id: Mark["id"], edge: Edge, at: number, on: EdgesOn): Places | undefined {
  const move = moveOf(rows, id, edge, at, on);
  if (move === undefined) return undefined;
  const { mark, was, key, mates } = move;
  if (key === was) return withSameText(rows, move);

  const row = mergedRowOf(mark);
  const { joining, as } = joinedBy(rows, move, on.found);
  const stands = standsOf(rows, move, on.found.get(key));
  const wasLeft = rows.visible.some((each) => each.id === id);
  let [marks, visible] = [movedList(rows.marks, move, stands, as), movedList(rows.visible, move, stands, as)];
  if (stands.isHidden && wasLeft) [marks, visible] = [[...marks, ...visible.filter((each) => each.id === id)], visible.filter((each) => each.id !== id)];
  ({ marks, visible } = withoutJoined({ marks, visible }, move, stands.targets));

  const next = () => nextPlaceId({ marks: [...rows.marks, ...marks], visible: [...rows.visible, ...visible] });
  if (joining === undefined && row === undefined) {
    // One where the user removed the old text joins unticked, or the removal would be undone unseen.
    const gone = rows.visible.filter((each) => isRemoved(each) && itemKey(each) === was);
    const isGone = ({ target }: Mark) => target.kind === "text" && target.pieces.some((piece) => gone.some((each) => each.target.kind === "text" && each.target.pieces.some((other) => overlaps(piece, other))));
    for (const joined of joinedPlaces(on, { marks, visible }, move, next())) (as.reach === "every" && !wasLeft && !isGone(joined) ? marks : visible).push(joined);
  }
  const texts = new Set([...rows.marks, ...rows.visible].filter((each) => mates.has(each.id)).map(itemKey));
  texts.delete(key);
  // Once its row has the name it reads as now.
  const listedToo = (made: Places): Places => ({ marks: made.marks, visible: [...made.visible, ...unlisted(on, made, texts, nextPlaceId(made), move.by)] });
  if (row === undefined) return listedToo({ marks, visible });
  const named = renamed({ marks, visible }, row, was, { key, text: keptText(stands.targets.get(id)?.text ?? "") });
  const now = [...named.marks, ...named.visible].find((each) => each.id === id);
  if (now?.merge === undefined) return listedToo(withRowsWhole(named, new Set([key]), on));
  // The old whole text stands where the row was, and may have a row of its own.
  texts.add(row);
  return listedToo(withRowRead(named, now, { rows, row, as, on }));
}

/**
 * `lists` once the merged place `now` moved out of the row `row`, which `rows` had: where the text its row reads as now has a
 * row, the merged places join it, as a merge does; and that text is hidden wherever it stands.
 */
function withRowRead(lists: Lists, now: Mark, { rows, row, as, on }: { readonly rows: Places; readonly row: string; readonly as: MergedAs; readonly on: EdgesOn }): Places {
  const whole = rowKey(now);
  const like = whole === row ? as : (rowJoined(rows, whole, on.found) ?? as);
  const inRow = (list: readonly Mark[]) => list.map((each) => (mergedRowOf(each) === whole ? { ...reaching(each, like.reach), type: like.type } : each));
  const alone = withoutWholes(lists, row);
  const apart = { marks: inRow(alone.marks), visible: inRow(alone.visible) };
  const known = new Set([...apart.marks, ...apart.visible].map((each) => each.id));
  const wholes = withWholes(apart, whole, like, on.pages, on.others);
  const joined = (list: readonly Mark[]) => list.map((each) => (known.has(each.id) ? each : { ...each, edged: { by: now.id, role: "joined" as const, was: [row] } }));
  return { marks: joined(wholes.marks), visible: joined(wholes.visible) };
}

/** `rows` after a move over signs that no text keeps: its row's places alone move, and stay one row. */
function withSameText(rows: Places, { was, targets }: Move): Places {
  const moved = (list: readonly Mark[]) => list.map((each) => ({ ...each, target: (itemKey(each) === was ? targets.get(each.id) : undefined) ?? each.target }));
  return { marks: moved(rows.marks), visible: moved(rows.visible) };
}

/**
 * `rows` with the edges of the place `id`, hidden or left visible, at `start` on its first page and
 * `end` on its last. Undefined for a box, a lost place, and a range that changes or leaves nothing.
 */
export function withMovedEdges(rows: Places, id: Mark["id"], start: number, end: number, on: EdgesOn): Places | undefined {
  const mark = [...rows.marks, ...rows.visible].find((each) => each.id === id);
  if (!isText(mark)) return undefined;
  const { pieces } = mark.target;
  const first = start === pieces[0].start ? undefined : withMovedEdge(rows, id, "start", start, on);
  const last = end === (pieces.at(-1) ?? pieces[0]).end ? undefined : withMovedEdge(first ?? rows, id, "end", end, on);
  return last ?? first;
}

/** `rows` with the places `isOne` tells of following no more moves: their row was ticked, typed or spread since. */
export function onItsOwn<T extends Places>(rows: T, isOne: (mark: Mark) => boolean): T {
  const own = (list: readonly Mark[]) => list.map((mark) => (mark.edged !== undefined && mark.edged.own !== true && isOne(mark) ? { ...mark, edged: { ...mark.edged, own: true as const } } : mark));
  return { ...rows, marks: own(rows.marks), visible: own(rows.visible) };
}

/** The place of `rows` that stands where `place` does, reading as `key`: the one a found place became. Another that only runs into it, as in "and and and", is not. */
export const placeAt = ({ marks, visible }: Places, key: string, place: FindingPlace): Mark | undefined =>
  [...marks, ...visible].find((mark) => mark.target.kind === "text" && itemKey(mark) === key && mark.target.pieces.some((piece) => piece.page === place.page && ((piece.start <= place.start && place.end <= piece.end) || (place.start <= piece.start && piece.end <= place.end))));
