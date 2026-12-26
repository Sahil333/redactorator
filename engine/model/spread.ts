// Spreading: how a mark hides its value, or its part of an image, at every other place of it in
// its own document as it is made, and how approving a document hides its values across the
// project. Pure functions over the project, the documents' stored readings and where the engine
// found each value in their text. Approving changes no other document: its values are proposed
// there (docs/designs/phased-workbench.md, sections 1 and 9).
import { cutOf } from "./match";
import type { PageText, Reading, RemovalKind } from "./document";
import type { Box, PageIndex } from "./geometry";
import { rangeBoxes, rangeText } from "./pageText";
import { anchorOf, placesOnCopies, type ImageAnchor } from "./images";
import { coveredBox, itemKey, markedText, markKey, markName, type Mark, type MarkSource, type MarkTarget, type TextTarget } from "./marks";
import { joinUnticked, nextPlaceId, reachesHere, type Places } from "./places";
import { everyDocument, joined, type DocumentId, type HiddenValue, type Project, type ProjectDocument } from "./project";

/** How far a stand-in reaches in the project: the places it is written, and the documents they are in. */
export interface Reach {
  readonly places: number;
  readonly documents: number;
}


/** Where a key was found in one document's stored text. */
export interface TextPlace {
  readonly document: DocumentId;
  readonly key: string;
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
}

/** Where a hidden part of an image falls on a copy of that image. */
interface ImagePlace {
  readonly document: DocumentId;
  readonly key: string;
  readonly page: PageIndex;
  readonly box: Box;
}

type Place = TextPlace | ImagePlace;

/** The target of a text place: its range of the page, with the boxes and letters there, cut as its key says; undefined when that range has no boxes. */
export function textTargetAt(text: PageText, { page, start, end, key }: Pick<TextPlace, "page" | "start" | "end" | "key">): TextTarget | undefined {
  const [first, ...rest] = rangeBoxes(text, start, end);
  if (first === undefined) return undefined;
  const letters = rangeText(text, start, end);
  const cut = cutOf(key);
  return { kind: "text", text: letters, pieces: [{ page, start, end, boxes: [first, ...rest], text: letters }], ...(cut && { cut }) };
}

/** The target of a place: of a text place, its range on its page; of a part of an image, its box there. */
function targetAt(texts: readonly PageText[], place: Place, image: ImageAnchor | undefined): MarkTarget | undefined {
  if ("box" in place) return { kind: "box", page: place.page, box: place.box, ...(image && { image }) };
  const text = texts[place.page];
  return text && textTargetAt(text, place);
}

/** Whether a place of `list` already holds the whole of `place`: a text place of its value, or a box over it. */
const heldAt = (list: readonly Mark[], place: Place) => ("box" in place ? coveredBox(list, place.page, place.box) : markedText(list, place));

/** Whether the user left `place` visible: a visible place of its own value holds it, as an unticked place holds back only its own value. */
const leftVisible = (visible: readonly Mark[], place: Place) => heldAt(visible.filter((mark) => markKey(mark) === place.key), place);

/**
 * A mark of `value` at `place`, with the source of the mark it spreads, unless a mark there already
 * holds it or the user left it visible (`visible`). Its id follows on from both lists.
 */
function placeMark(marks: readonly Mark[], visible: readonly Mark[], value: HiddenValue, texts: readonly PageText[], place: Place, source: MarkSource | undefined): Mark | undefined {
  const target = heldAt(marks, place) || leftVisible(visible, place) ? undefined : targetAt(texts, place, value.image);
  return target && { id: nextPlaceId({ marks, visible }), type: value.type, linkId: "", isNew: false, target, ...(source && { source }) };
}

/** The source of each of `marks`' values, by key: a place a value spreads to is marked as the mark it spreads was. */
function sourcesByKey(marks: readonly Mark[]): Map<string, MarkSource | undefined> {
  const sources = new Map<string, MarkSource | undefined>();
  for (const mark of marks) {
    const key = markKey(mark);
    if (key !== undefined && !sources.has(key)) sources.set(key, mark.source);
  }
  return sources;
}

/** The keys of text values hidden in the project. */
export const hiddenTextKeys = (project: Project): string[] => project.hidden.flatMap((value) => (value.image === undefined ? [value.key] : []));

/** The text keys to look for when approving document `id`: the project's hidden values and the document's own. */
export function keysToFind(project: Project, id: DocumentId): string[] {
  const own = joined(project).find((document) => document.id === id)?.marks.flatMap((mark) => (mark.target.kind === "text" ? (markKey(mark) ?? []) : [])) ?? [];
  return [...new Set([...hiddenTextKeys(project), ...own])];
}

/** Where each hidden part of an image falls on every copy of its image in the documents read. */
export function imagePlaces(values: Iterable<HiddenValue>, readings: ReadonlyMap<DocumentId, Reading>): ImagePlace[] {
  const places: ImagePlace[] = [];
  for (const { key, image } of values) {
    if (image === undefined) continue;
    for (const [document, { images }] of readings) {
      for (const { page, box } of placesOnCopies(image, images)) places.push({ document, key, page, box });
    }
  }
  return places;
}

/** A document's `marks`, with each box that lies mostly on an image anchored to that image's part. */
const anchored = (marks: readonly Mark[], reading: Reading | undefined): Mark[] =>
  marks.map((mark) => {
    const { target } = mark;
    if (target.kind !== "box" || target.image !== undefined) return mark;
    const image = anchorOf(target.page, target.box, reading?.images ?? []);
    return image === undefined ? mark : { ...mark, target: { ...target, image } };
  });

/** A document's own values and image parts, by key, as approving it would hide them. */
function ownValues(document: Pick<ProjectDocument, "id" | "marks">): Map<string, HiddenValue> {
  const own = new Map<string, HiddenValue>();
  for (const mark of document.marks) {
    const key = markKey(mark);
    if (key === undefined) continue;
    const image = mark.target.kind === "box" ? mark.target.image : undefined;
    own.set(key, { key, text: markName(mark), type: mark.type, hiddenBy: [document.id], ...(image && { image }) });
  }
  return own;
}

/**
 * The places with one at each of `places` of a value of `values` that no mark there holds yet and
 * that is not left visible: hidden, or left visible for a value of `unticked`.
 */
function withPlaces(
  { marks, visible }: Places,
  values: ReadonlyMap<string, HiddenValue>,
  texts: readonly PageText[],
  places: readonly Place[],
  unticked: ReadonlySet<string>,
): Places {
  const spread = [...marks];
  const left = [...visible];
  const sources = sourcesByKey(marks);
  for (const place of places) {
    const value = values.get(place.key);
    const mark = value && placeMark(spread, left, value, texts, place, sources.get(place.key));
    if (mark !== undefined) (unticked.has(place.key) ? left : spread).push(mark);
  }
  return { marks: spread, visible: left };
}

/**
 * The project's hidden values once document `id` is approved hiding `spreads`: it joins each of
 * them, in the type it marks it with, and leaves every other. An entry goes only when this
 * approval takes the last document off it, never because its list was already empty.
 */
function hiddenAfter(hidden: readonly HiddenValue[], id: DocumentId, spreads: ReadonlyMap<string, HiddenValue>): HiddenValue[] {
  const after: HiddenValue[] = [];
  for (const value of hidden) {
    const own = spreads.get(value.key);
    const hiddenBy = value.hiddenBy.filter((each) => each !== id);
    if (own !== undefined) after.push({ ...own, hiddenBy: [...hiddenBy, id] });
    else if (hiddenBy.length > 0 || !value.hiddenBy.includes(id)) after.push(hiddenBy.length === value.hiddenBy.length ? value : { ...value, hiddenBy });
  }
  const known = new Set(hidden.map(({ key }) => key));
  return [...after, ...[...spreads.values()].filter(({ key }) => !known.has(key))];
}

export interface Approval {
  readonly project: Project;
  /** More places of its own values that it hides in the approved document. */
  readonly hidden: number;
  /** The kinds preparing the approved document removed that its approval dialog has not listed before. */
  readonly removed: readonly RemovalKind[];
}

/**
 * Approves document `id`, changing it and the project's hidden values only. It never removes a
 * mark. Each value whose row reaches every place, and the parts of images its boxes lie mostly on,
 * is hidden at every place of it in the document that the user did not leave visible, and spreads:
 * the document joins each one's entry in `project.hidden`, and leaves every other. A value that
 * reaches only here keeps its marks and nothing more (docs/designs/phased-workbench.md, section 1).
 * The other documents are asked about the values that spread, as proposals. `textPlaces` are where
 * the engine found the document's own text values in its text; `readings` hold its reading.
 * `removed` is what preparing it removed, which its approval lists from then on as seen. `lost`:
 * the document's places that no longer match the page; the places a value gains join left visible
 * where one it left visible was lost, or its more places were unticked in a review that settled (`joinUnticked`).
 */
export function approve(
  project: Project,
  id: DocumentId,
  readings: ReadonlyMap<DocumentId, Reading>,
  textPlaces: readonly TextPlace[],
  removed: readonly RemovalKind[],
  lost: ReadonlySet<Mark["id"]> = new Set(),
): Approval | undefined {
  const found = joined(project).find((document) => document.id === id);
  if (found === undefined) return undefined;
  const reading = readings.get(id);
  const marks = anchored(found.marks, reading);
  const spreads = ownValues({ id, marks: marks.filter((mark) => !reachesHere({ marks, visible: found.visible }, itemKey(mark))) });
  const places: Place[] = [...textPlaces.filter((place) => place.document === id), ...imagePlaces(spreads.values(), new Map(reading && [[id, reading]]))];
  const unticked = joinUnticked({ marks, visible: found.visible }, lost);
  const completed = withPlaces({ marks, visible: found.visible }, spreads, reading?.texts ?? [], places, unticked);
  const spread = completed.marks.map((mark) => (mark.isNew ? { ...mark, isNew: false } : mark));
  const seen = new Set(found.removedSeen);
  const documents = everyDocument(project).map((each): ProjectDocument => (each.id === id ? { ...each, marks: spread, visible: completed.visible, removedSeen: removed } : each));
  return {
    project: { ...project, hidden: hiddenAfter(project.hidden, id, spreads), documents },
    hidden: spread.length - marks.length,
    removed: removed.filter((kind) => !seen.has(kind)),
  };
}

/** The text keys of new marks, by their targets: what their spread within their document looks for. */
export const keysOfTargets = (targets: readonly MarkTarget[]): string[] => [...new Set(targets.flatMap((target) => (target.kind === "text" ? (markKey({ target }) ?? []) : [])))];

/**
 * What a mark was before its edges moved (`markEdges.ts`): the place of its row that can read as
 * its new value moves too. `pending`: a spread of it that had not landed as it moved, which this
 * one does first.
 */
export interface MovedFrom {
  readonly target: MarkTarget;
  readonly key: string;
  readonly pending?: Pick<SpreadHere, "made" | "moved">;
}

/** What spreads new marks within their document: the marks' targets, the document's reading, and where the marks' keys were found in it. */
export interface SpreadHere {
  readonly document: DocumentId;
  readonly made: readonly MarkTarget[];
  readonly reading: Reading;
  readonly places: readonly TextPlace[];
  /** The first place's mark id; each place has its own after it, the same in every step of undo. */
  readonly firstId: Mark["id"];
  /** For one mark whose edges moved. */
  readonly moved?: MovedFrom;
}

const isWithin = (inner: Pick<TextPlace, "start" | "end">, outer: Pick<TextPlace, "start" | "end">) => outer.start <= inner.start && inner.end <= outer.end;

/** The places of a row whose value moved, while its new value's places are gone through. */
interface Following {
  readonly from: string;
  readonly made: readonly MarkTarget[];
  readonly texts: readonly PageText[];
}

/** Whether `mark` is another place of the row that moved, on one page, and holds `place` or lies inside it. */
function isFollower({ target }: Mark, place: TextPlace, { from, made }: Following): boolean {
  if (target.kind !== "text" || target.pieces.length > 1 || made.includes(target) || markKey({ target }) !== from) return false;
  const [piece] = target.pieces;
  return piece.page === place.page && (isWithin(piece, place) || isWithin(place, piece));
}

/**
 * Moves the place of the row that lies at `place`, where its new value `value` stands, to it, in
 * its own list; or, where a mark hides the new value there already, drops the one it takes in. Where
 * the user left the new value visible, the row's place stays as it is. Whether anything changed.
 */
function follow(marks: Mark[], visible: Mark[], place: Place, value: HiddenValue, following: Following): boolean {
  if ("box" in place) return false;
  const at = (list: readonly Mark[]) => list.findIndex((mark) => isFollower(mark, place, following));
  if (leftVisible(visible, place)) return false;
  if (heldAt(marks, place)) {
    const taken = marks[at(marks)]?.target;
    if (taken?.kind !== "text" || !isWithin(taken.pieces[0], place)) return false;
    marks.splice(at(marks), 1);
    return true;
  }
  const list = at(marks) === -1 ? visible : marks;
  const was = list[at(list)];
  const target = targetAt(following.texts, place, undefined);
  if (was === undefined || target === undefined) return false;
  list[at(list)] = { ...was, type: value.type, target };
  return true;
}

/** `places` as if the spread of a mark that had not landed as its edges moved had: spread as it was, then moved again. */
function withPending(places: Places, spread: SpreadHere): Places {
  const { made, moved } = spread;
  const [target] = made;
  // A step of undo from before the move holds the mark as it was, and gets the pending spread itself.
  if (moved?.pending === undefined || target === undefined || ![...places.marks, ...places.visible].some((mark) => mark.target === target)) return places;
  const { moved: _now, ...plain } = spread;
  const swapped = ({ marks, visible }: Places, from: MarkTarget, to: MarkTarget): Places => {
    const swap = (list: readonly Mark[]) => list.map((mark) => (mark.target === from ? { ...mark, target: to } : mark));
    return { marks: swap(marks), visible: swap(visible) };
  };
  const before = swapped(places, target, moved.target);
  return swapped(spreadHere(before, { ...plain, ...moved.pending }) ?? before, moved.target, target);
}

/**
 * A document's places with every other place of the values of its new marks added, as soon as
 * they are made (docs/designs/spread-in-document.md): each place in the text, and for a box lying
 * mostly on an image, the same part of every copy of that image in the document, the box itself
 * anchored to it. They join hidden, or left visible where the value's row reaches only here as the
 * spread lands (docs/designs/phased-workbench.md, section 3, rule 4); a place already hidden or left visible
 * stays as it is. The new marks are known by their targets, since an undone mark's id is given
 * again; one the user unticked meanwhile still spreads. Undefined when nothing changes, as when
 * none of them is among the places. The other documents get the values only when this one is approved.
 */
export function spreadHere(before: Places, spread: SpreadHere): Places | undefined {
  const { document, made, reading, places: textPlaces, firstId, moved } = spread;
  const places = withPending(before, spread);
  const own = [...places.marks, ...places.visible].filter((mark) => made.includes(mark.target));
  const sources = new Map(anchored(own, reading).map((mark) => [mark.id, mark]));
  const values = ownValues({ id: document, marks: [...sources.values()] });
  const found: Place[] = [...textPlaces, ...imagePlaces(values.values(), new Map([[document, reading]]))];
  const marks = places.marks.map((mark) => sources.get(mark.id) ?? mark);
  const visible = places.visible.map((mark) => sources.get(mark.id) ?? mark);
  const madeBy = sourcesByKey([...sources.values()]);
  let added = 0;
  for (const [at, place] of found.entries()) {
    const value = values.get(place.key);
    if (moved !== undefined && moved.key !== place.key && value !== undefined && follow(marks, visible, place, value, { from: moved.key, made, texts: reading.texts })) {
      added += 1;
      continue;
    }
    const mark = value && placeMark(marks, visible, value, reading.texts, place, madeBy.get(place.key));
    if (mark === undefined) continue;
    added += 1;
    // By the row's reach as the spread lands, which the user may have changed since the mark was made.
    if (reachesHere({ marks, visible }, place.key)) visible.push({ ...mark, id: firstId + at, reach: "here" });
    else marks.push({ ...mark, id: firstId + at });
  }
  return added > 0 || places !== before || own.some((mark) => sources.get(mark.id) !== mark) ? { marks, visible } : undefined;
}

/**
 * How many other places of the value at `target` a document has, by the rules its spread follows:
 * the places of its text in `textPlaces` that do not overlap it, or for a box lying mostly on an
 * image, the other copies of that part of the image in `reading`.
 */
export function otherPlaces(target: MarkTarget, reading: Reading, textPlaces: readonly TextPlace[]): number {
  if (target.kind === "box") {
    const image = anchorOf(target.page, target.box, reading.images);
    return image === undefined ? 0 : Math.max(0, placesOnCopies(image, reading.images).length - 1);
  }
  const key = markKey({ target });
  const overlaps = ({ page, start, end }: TextPlace) => target.pieces.some((piece) => piece.page === page && piece.start < end && start < piece.end);
  return textPlaces.filter((place) => place.key === key && !overlaps(place)).length;
}
