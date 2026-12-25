// Proposals: a value hidden in another document of the project and readable in this one, which
// the user answers here (docs/designs/phased-workbench.md, section 9). Pure functions over the
// project, a document, and where each hidden value stands in that document's text and images.
import type { PageText, Reading } from "./document";
import type { Box, PageIndex } from "./geometry";
import type { ImageAnchor } from "./images";
import { kept } from "./match";
import { byPlace, firstPage, markKey, nextId, type Mark, type MarkTarget } from "./marks";
import type { MarkType } from "./markTypes";
import { everyDocument, type DocumentId, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { coveredBox, imagePlaces, markedText, textTargetAt, type TextPlace } from "./spread";

/** One place of a value in a document: its target, and for text the letters and digits in it, each with its page offset and box. */
interface StandingPlace {
  readonly target: MarkTarget;
  readonly letters: readonly { readonly at: number; readonly box: Box }[];
}

/** Where each hidden value stands in one document, by key; a key not found has no entry. */
export type Standing = ReadonlyMap<string, readonly StandingPlace[]>;

/** The answers to a proposal: hide the value at every place here, or keep it visible here. */
export type ProposalAnswer = "hide" | "keep";

/** A value hidden in another document that this document has not answered. */
export interface Proposal {
  readonly key: string;
  readonly text: string;
  readonly type: MarkType;
  readonly image?: ImageAnchor;
  /** Its readable places here, in page order. */
  readonly places: readonly MarkTarget[];
  /** The project's other documents that hide it. */
  readonly hiddenIn: readonly DocumentId[];
  /** Whether a removed document hides it, or its list is empty, as an earlier build can leave it. */
  readonly removed: boolean;
  /**
   * The document already marks the value at some place, so only Hide is offered, and approving it
   * does not wait for an answer: it hides the other places itself. Until a row holds every place
   * of its value (docs/designs/phased-workbench.md, section 9, before slice 3).
   */
  readonly hideOnly: boolean;
  /**
   * The type the document marks the value with, when it is not the one it is hidden with: Hide
   * marks the other places in it, so the value keeps one type here, and its stand-in here differs.
   */
  readonly typeHere?: MarkType;
}

/** Where a hidden value stands in `document`: in its text at `textPlaces`, and on the copies of its image in `reading`. */
export function standingOf(document: DocumentId, reading: Reading, hidden: readonly HiddenValue[], textPlaces: readonly TextPlace[]): Standing {
  const places = new Map<string, StandingPlace[]>();
  const add = (key: string, place: StandingPlace) => places.set(key, [...(places.get(key) ?? []), place]);
  for (const place of textPlaces) {
    const text = reading.texts[place.page];
    const target = text && textTargetAt(text, place);
    if (text !== undefined && target !== undefined && place.document === document) add(place.key, { target, letters: lettersOf(text, place) });
  }
  const images = hidden.filter(({ image }) => image !== undefined);
  for (const place of imagePlaces(images, new Map([[document, reading]]))) {
    const image = images.find(({ key }) => key === place.key)?.image;
    add(place.key, { target: { kind: "box", page: place.page, box: place.box, ...(image && { image }) }, letters: [] });
  }
  return places;
}

/** The letters and digits in a place of text, each with its offset on the page and its box. */
function lettersOf(text: PageText, { start, end }: TextPlace): StandingPlace["letters"] {
  return text.chars.slice(start, end).flatMap(({ c, box }, at) => (box !== undefined && kept(c) ? [{ at: start + at, box }] : []));
}

const inside = (box: Box, x: number, y: number) => box.x0 <= x && x <= box.x1 && box.y0 <= y && y <= box.y1;

/** Whether a letter at offset `at` on `page`, drawn in `box`, lies under a mark: a text mark over it, or a box over its middle. */
function underMark(marks: readonly Mark[], page: PageIndex, { at, box }: StandingPlace["letters"][number]): boolean {
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  return marks.some(({ target }) =>
    target.kind === "box" ? target.page === page && inside(target.box, x, y) : target.pieces.some((piece) => piece.page === page && piece.start <= at && at < piece.end),
  );
}

/**
 * Whether a place can be read in a file written from `marks`: for text, a letter of it lies under
 * no mark, whatever the mark's value; for a part of an image, no box covers it.
 */
function readable(marks: readonly Mark[], { target, letters }: StandingPlace): boolean {
  if (target.kind === "box") return !coveredBox(marks, target.page, target.box);
  const page = firstPage(target);
  return letters.some((letter) => !underMark(marks, page, letter));
}

/**
 * The documents a value's list names, beside `document`: those in the project, and whether any is
 * not; undefined when `document` alone hides it, so it is not proposed there.
 */
export function hiders(project: Project, value: HiddenValue, document: DocumentId): Pick<Proposal, "hiddenIn" | "removed"> | undefined {
  const others = value.hiddenBy.filter((id) => id !== document);
  if (value.hiddenBy.length > 0 && others.length === 0) return undefined;
  const present = new Set(everyDocument(project).map(({ id }) => id));
  const hiddenIn = others.filter((id) => present.has(id));
  return { hiddenIn, removed: others.length === 0 || hiddenIn.length < others.length };
}

const proposalOrder = (a: Proposal, b: Proposal) => {
  const [first, second] = [a.places[0], b.places[0]];
  return first === undefined || second === undefined ? 0 : byPlace({ target: first }, { target: second });
};

/**
 * `document`'s proposals: each value of `project.hidden` that another document hides, or whose
 * list is empty, and that stands here at a readable place that is not answered: its key is not in
 * `shown`. In the order of their first places.
 */
export function proposalsOf(project: Project, document: ProjectDocument, standing: Standing): Proposal[] {
  const shown = new Set(document.shown);
  const marked = typesHere(document.marks);
  const proposals: Proposal[] = [];
  for (const value of project.hidden) {
    const from = shown.has(value.key) ? undefined : hiders(project, value, document.id);
    const places = from && (standing.get(value.key) ?? []).filter((place) => readable(document.marks, place));
    if (from === undefined || places === undefined || places.length === 0) continue;
    const { key, text, type, image } = value;
    const targets = places.map(({ target }) => target).toSorted((a, b) => byPlace({ target: a }, { target: b }));
    const here = marked.get(key);
    proposals.push({ key, text, type, ...(image && { image }), places: targets, ...from, hideOnly: here !== undefined, ...(here !== undefined && here !== type && { typeHere: here }) });
  }
  return proposals.toSorted(proposalOrder);
}

/** The type each value is marked with in `marks`, by key: its first mark's, since a value has one type. */
function typesHere(marks: readonly Mark[]): Map<string, MarkType> {
  const types = new Map<string, MarkType>();
  for (const mark of marks) {
    const key = markKey(mark);
    if (key !== undefined && !types.has(key)) types.set(key, mark.type);
  }
  return types;
}

/** Whether `document` has a proposal it must answer before it is approved: one whose value it does not mark yet. */
export const holdsApproval = (proposals: readonly Proposal[]): boolean => proposals.some(({ hideOnly }) => !hideOnly);

/**
 * The marks Hide makes for `keys`: one at every place of each value in `standing` that no mark of
 * that value holds whole, its ids following on from `marks`. A value the document marks already
 * keeps its type here; any other takes the type it is hidden with.
 */
export function hideMarks(project: Project, marks: readonly Mark[], standing: Standing, keys: readonly string[]): Mark[] {
  const made: Mark[] = [];
  const here = typesHere(marks);
  let id = nextId(marks);
  for (const key of keys) {
    const type = here.get(key) ?? project.hidden.find((each) => each.key === key)?.type;
    if (type === undefined) continue;
    for (const { target } of standing.get(key) ?? []) {
      if (!heldBy(marks, key, target)) made.push({ id: id++, type, linkId: "", isNew: false, target });
    }
  }
  return made;
}

/** Whether a mark of the value `key` already covers the whole of `target`. */
function heldBy(marks: readonly Mark[], key: string, target: MarkTarget): boolean {
  if (target.kind === "box") return coveredBox(marks, target.page, target.box);
  const [piece] = target.pieces;
  return markedText(marks, { key, ...piece });
}
