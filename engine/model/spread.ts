// Spreading: how a mark hides its value, or its part of an image, at every other place of it in
// its own document as it is made, and how approving a document hides its values across the
// project. Pure functions over the project, the documents' stored readings and where the engine
// found each value in their text. Approving changes no other document: its values are proposed
// there (docs/designs/phased-workbench.md, sections 1 and 9).
import type { PageText, Reading, RemovalKind } from "./document";
import type { Box, PageIndex } from "./geometry";
import { rangeBoxes, rangeText } from "./pageText";
import { anchorOf, placesOnCopies, type ImageAnchor } from "./images";
import { markKey, markName, nextId, type Mark, type MarkSource, type MarkTarget, type TextTarget } from "./marks";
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

/**
 * Whether a text mark of the same value already holds the whole of `place`. A mark of another
 * value, however wide, does not: the value needs a mark of its own, or approving the document
 * would find it unmarked and take the document off the value's list. Nor does a mark of the same
 * value over only part of the place, which would leave the rest of it visible.
 */
export const markedText = (marks: readonly Mark[], { key, page, start, end }: Pick<TextPlace, "key" | "page" | "start" | "end">) =>
  marks.some(
    (mark) =>
      mark.target.kind === "text" &&
      mark.target.pieces.some((piece) => piece.page === page && piece.start <= start && piece.end >= end) &&
      markKey(mark) === key,
  );

// Boxes are kept to a ten-thousandth of their image, so a copy laid over its own image can land a little off.
const BOX_TOLERANCE = 0.5;

/** Whether a box mark already covers `box` on `page`. */
export const coveredBox = (marks: readonly Mark[], page: PageIndex, box: Box) =>
  marks.some(
    ({ target }) =>
      target.kind === "box" &&
      target.page === page &&
      target.box.x0 <= box.x0 + BOX_TOLERANCE &&
      target.box.y0 <= box.y0 + BOX_TOLERANCE &&
      target.box.x1 >= box.x1 - BOX_TOLERANCE &&
      target.box.y1 >= box.y1 - BOX_TOLERANCE,
  );

/** The target of a text place: its range of the page, with the boxes and letters there; undefined when that range has no boxes. */
export function textTargetAt(text: PageText, { page, start, end }: Pick<TextPlace, "page" | "start" | "end">): TextTarget | undefined {
  const [first, ...rest] = rangeBoxes(text, start, end);
  if (first === undefined) return undefined;
  const letters = rangeText(text, start, end);
  return { kind: "text", text: letters, pieces: [{ page, start, end, boxes: [first, ...rest], text: letters }] };
}

/** The target of a place: of a text place, its range on its page; of a part of an image, its box there. */
function targetAt(texts: readonly PageText[], place: Place, image: ImageAnchor | undefined): MarkTarget | undefined {
  if ("box" in place) return { kind: "box", page: place.page, box: place.box, ...(image && { image }) };
  const text = texts[place.page];
  return text && textTargetAt(text, place);
}

/** A mark of `value` at `place`, with the source of the mark it spreads, unless a mark there already holds it. */
function placeMark(marks: readonly Mark[], value: HiddenValue, texts: readonly PageText[], place: Place, source: MarkSource | undefined): Mark | undefined {
  const held = "box" in place ? coveredBox(marks, place.page, place.box) : markedText(marks, place);
  const target = held ? undefined : targetAt(texts, place, value.image);
  return target && { id: nextId(marks), type: value.type, linkId: "", isNew: false, target, ...(source && { source }) };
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

/** `marks` with a mark at each of `places` of a value of `values` that no mark there holds yet. */
function withPlaces(marks: readonly Mark[], values: ReadonlyMap<string, HiddenValue>, texts: readonly PageText[], places: readonly Place[]): Mark[] {
  const spread = [...marks];
  const sources = sourcesByKey(marks);
  for (const place of places) {
    const value = values.get(place.key);
    const mark = value && placeMark(spread, value, texts, place, sources.get(place.key));
    if (mark !== undefined) spread.push(mark);
  }
  return spread;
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
 * Approves document `id`, changing it and the project's hidden values only. It hides its own
 * values, and the parts of images its boxes lie mostly on, at every place of them in it, and
 * never removes a mark. Those values spread: the document joins each one's entry in
 * `project.hidden`, and leaves every other. The other documents are asked about them as
 * proposals. `textPlaces` are where the engine found the document's own text values in its text;
 * `readings` hold its reading. `removed` is what preparing it removed, which its approval lists
 * from then on as seen.
 */
export function approve(
  project: Project,
  id: DocumentId,
  readings: ReadonlyMap<DocumentId, Reading>,
  textPlaces: readonly TextPlace[],
  removed: readonly RemovalKind[],
): Approval | undefined {
  const found = joined(project).find((document) => document.id === id);
  if (found === undefined) return undefined;
  const reading = readings.get(id);
  const marks = anchored(found.marks, reading);
  // Two lists: the values it hides, whose marks it never removes, and those that spread to the
  // project. They are the same until a row can reach only its own document
  // (docs/designs/phased-workbench.md, slice 3), whose values hide here and spread nowhere.
  const hides = ownValues({ id, marks });
  const spreads = ownValues({ id, marks: marks.filter((mark) => mark.reach !== "here") });
  const places: Place[] = [...textPlaces.filter((place) => place.document === id), ...imagePlaces(hides.values(), new Map(reading && [[id, reading]]))];
  const spread = withPlaces(marks, hides, reading?.texts ?? [], places).map((mark) => (mark.isNew ? { ...mark, isNew: false } : mark));
  const seen = new Set(found.removedSeen);
  const documents = everyDocument(project).map((each): ProjectDocument => (each.id === id ? { ...each, marks: spread, removedSeen: removed } : each));
  return {
    project: { ...project, hidden: hiddenAfter(project.hidden, id, spreads), documents },
    hidden: spread.length - marks.length,
    removed: removed.filter((kind) => !seen.has(kind)),
  };
}

/** The text keys of new marks: what their spread within their document looks for. */
export const keysOfMarks = (marks: readonly Mark[]): string[] => [...new Set(marks.flatMap((mark) => (mark.target.kind === "text" ? (markKey(mark) ?? []) : [])))];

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
 * A document's `marks` with every other place of the values of its new marks marked, as soon as
 * they are made (docs/designs/spread-in-document.md): each place in the text, and for a box lying
 * mostly on an image, the same part of every copy of that image in the document, the box itself
 * anchored to it. The new marks are known by their targets, since an undone mark's id is given
 * again. Undefined when nothing changes, as when none of them is among `marks`. The other
 * documents get the values only when this one is approved.
 */
export function spreadHere(marks: readonly Mark[], { document, made, reading, places: textPlaces, firstId }: SpreadHere): Mark[] | undefined {
  const own = marks.filter((mark) => made.includes(mark.target));
  const sources = new Map(anchored(own, reading).map((mark) => [mark.id, mark]));
  const values = ownValues({ id: document, marks: [...sources.values()] });
  const places: Place[] = [...textPlaces, ...imagePlaces(values.values(), new Map([[document, reading]]))];
  const spread = marks.map((mark) => sources.get(mark.id) ?? mark);
  const madeBy = sourcesByKey([...sources.values()]);
  for (const [at, place] of places.entries()) {
    const value = values.get(place.key);
    const mark = value && placeMark(spread, value, reading.texts, place, madeBy.get(place.key));
    if (mark !== undefined) spread.push({ ...mark, id: firstId + at });
  }
  return spread.length > marks.length || own.some((mark) => sources.get(mark.id) !== mark) ? spread : undefined;
}
