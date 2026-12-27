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
import { coveredBox, itemKey, markedText, markKey, markName, mergedKey, rowKey, type Mark, type MarkSource, type MarkTarget, type TextTarget } from "./marks";
import { joinUnticked, nextPlaceId, reachesHere, type Places } from "./places";
import { everyDocument, joined, type DocumentId, type HiddenMerge, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { listedMarks } from "./rows";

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
 * The rows of merged values that hide one of `spreads` and have every place their values stand at in the document, each as
 * another document is asked about it: once, for all. Of a value merged at some of its places alone, one says nothing
 * of the others, and it is asked about by itself (docs/designs/phased-workbench.md, section 5).
 */
function wholeMerges({ marks, visible }: Places, id: DocumentId, spreads: ReadonlyMap<string, HiddenValue>): HiddenMerge[] {
  const all = [...marks, ...visible];
  const rows = Map.groupBy(marks.filter(({ merge }) => merge !== undefined), rowKey);
  return [...rows].flatMap(([row, [one]]): HiddenMerge[] => {
    const parts = one?.merge?.parts ?? [];
    const isWhole = !all.some((mark) => rowKey(mark) !== row && parts.some(({ key }) => key === itemKey(mark)));
    return one !== undefined && isWhole && parts.some(({ key }) => spreads.has(key)) ? [{ values: parts, type: one.type, hiddenBy: [id] }] : [];
  });
}

/**
 * The project's merged values once document `id` is approved with the merges `own`: it joins each of them, those
 * approved last at the end, and leaves every other, by the rules of the hidden values.
 */
function mergedAfter(merged: readonly HiddenMerge[], id: DocumentId, own: readonly HiddenMerge[]): HiddenMerge[] {
  const nameOf = ({ values }: HiddenMerge) => mergedKey(values.map(({ key }) => key));
  const joining = new Set(own.map(nameOf));
  const others = merged.flatMap((merge): HiddenMerge[] => {
    if (joining.has(nameOf(merge))) return [];
    const hiddenBy = merge.hiddenBy.filter((each) => each !== id);
    return hiddenBy.length > 0 || !merge.hiddenBy.includes(id) ? [hiddenBy.length === merge.hiddenBy.length ? merge : { ...merge, hiddenBy }] : [];
  });
  const known = new Map(merged.map((merge) => [nameOf(merge), merge.hiddenBy.filter((each) => each !== id)]));
  return [...others, ...own.map((merge) => ({ ...merge, hiddenBy: [...(known.get(nameOf(merge)) ?? []), id] }))];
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
 * mark. Each listed value (`rows.ts`) whose row reaches every place, and the parts of images its boxes lie mostly on,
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
  const reaching = listedMarks({ marks, lost }).filter((mark) => !reachesHere({ marks, visible: found.visible }, rowKey(mark)));
  const spreads = ownValues({ id, marks: reaching });
  // A merge has the places picked for it alone, so in the document only a value's own row goes on to its other places.
  const here = ownValues({ id, marks: reaching.filter(({ merge }) => merge === undefined) });
  const places: Place[] = [...textPlaces.filter((place) => place.document === id), ...imagePlaces(here.values(), new Map(reading && [[id, reading]]))];
  const unticked = joinUnticked({ marks, visible: found.visible }, lost);
  const completed = withPlaces({ marks, visible: found.visible }, here, reading?.texts ?? [], places, unticked);
  const spread = completed.marks.map((mark) => (mark.isNew ? { ...mark, isNew: false } : mark));
  const seen = new Set(found.removedSeen);
  const documents = everyDocument(project).map((each): ProjectDocument => (each.id === id ? { ...each, marks: spread, visible: completed.visible, removedSeen: removed } : each));
  return {
    project: { ...project, hidden: hiddenAfter(project.hidden, id, spreads), merged: mergedAfter(project.merged, id, wholeMerges(completed, id, spreads)), documents },
    hidden: spread.length - marks.length,
    removed: removed.filter((kind) => !seen.has(kind)),
  };
}

/** The text keys of new marks, by their targets: what their spread within their document looks for. */
export const keysOfTargets = (targets: readonly MarkTarget[]): string[] => [...new Set(targets.flatMap((target) => (target.kind === "text" ? (markKey({ target }) ?? []) : [])))];

/** What spreads new marks within their document: the marks' targets, the document's reading, and where the marks' keys were found in it. */
export interface SpreadHere {
  readonly document: DocumentId;
  readonly made: readonly MarkTarget[];
  readonly reading: Reading;
  readonly places: readonly TextPlace[];
  /** The first place's mark id; each place has its own after it, the same in every step of undo. */
  readonly firstId: Mark["id"];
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
export function spreadHere<T extends Places>(places: T, { document, made, reading, places: textPlaces, firstId }: SpreadHere): T | undefined {
  const own = [...places.marks, ...places.visible].filter((mark) => mark.merge === undefined && made.includes(mark.target));
  const sources = new Map(anchored(own, reading).map((mark) => [mark.id, mark]));
  const values = ownValues({ id: document, marks: [...sources.values()] });
  const found: Place[] = [...textPlaces, ...imagePlaces(values.values(), new Map([[document, reading]]))];
  const marks = places.marks.map((mark) => sources.get(mark.id) ?? mark);
  const visible = places.visible.map((mark) => sources.get(mark.id) ?? mark);
  const madeBy = sourcesByKey([...sources.values()]);
  let added = 0;
  for (const [at, place] of found.entries()) {
    const value = values.get(place.key);
    const mark = value && placeMark(marks, visible, value, reading.texts, place, madeBy.get(place.key));
    if (mark === undefined) continue;
    added += 1;
    // By the row's reach as the spread lands, which the user may have changed since the mark was made.
    if (reachesHere({ marks, visible }, place.key)) visible.push({ ...mark, id: firstId + at, reach: "here" });
    else marks.push({ ...mark, id: firstId + at });
  }
  return added > 0 || own.some((mark) => sources.get(mark.id) !== mark) ? { ...places, marks, visible } : undefined;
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
