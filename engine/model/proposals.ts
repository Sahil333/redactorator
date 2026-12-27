// Proposals: a value hidden in another document of the project and readable in this one, which
// the user answers here (docs/designs/phased-workbench.md, section 9). Pure functions over the
// project, a document, and where each hidden value stands in that document's text and images.
import type { PageText, Reading } from "./document";
import type { Box, PageIndex } from "./geometry";
import type { ImageAnchor } from "./images";
import { kept } from "./match";
import { byPlace, coveredBox, firstPage, markedText, markKey, mergedKey, rowKey, type Mark, type MarkTarget } from "./marks";
import type { MarkType } from "./markTypes";
import { hiddenElsewhere, type DocumentId, type HiddenMerge, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { nextPlaceId, reachesHere, type Places } from "./places";
import { imagePlaces, textTargetAt, type TextPlace } from "./spread";

/** One place of a value in a document: its target, and for text the letters and digits in it, each with its page offset and box. */
interface StandingPlace {
  readonly target: MarkTarget;
  readonly letters: readonly { readonly at: number; readonly box: Box }[];
}

/** Where each hidden value stands in one document, by key; a key not found has no entry. */
export type Standing = ReadonlyMap<string, readonly StandingPlace[]>;

/** The answers to a proposal: hide the value at every place here, or keep it visible here. */
export type ProposalAnswer = "hide" | "keep";

/** A value hidden in another document that this document has not answered; or several merged into one there, asked about once. */
export interface Proposal {
  /** The value's key; of a merged one, the name of its row. */
  readonly key: string;
  /** The values it asks about, in order: one, or each of a merge, also one that stands nowhere here. */
  readonly values: readonly [HiddenText, ...HiddenText[]];
  readonly type: MarkType;
  readonly image?: ImageAnchor;
  /** Its readable places here, in page order. */
  readonly places: readonly MarkTarget[];
  /**
   * The document already marks the value at some place, as a record from before slice 4 can, so
   * approving it does not wait for an answer: it hides the other places itself, as the row reaches
   * every place (docs/designs/phased-workbench.md, section 9).
   */
  readonly hideOnly: boolean;
  /**
   * The type the document marks the value with, when it is not the one it is hidden with: Hide
   * marks the other places in it, so the value keeps one type here, and its stand-in here differs.
   */
  readonly typeHere?: MarkType;
}

type HiddenText = HiddenMerge["values"][number];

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

const proposalOrder = (a: Proposal, b: Proposal) => {
  const [first, second] = [a.places[0], b.places[0]];
  return first === undefined || second === undefined ? 0 : byPlace({ target: first }, { target: second });
};

/**
 * `document`'s proposals: each value of `project.hidden` that another document hides, or whose
 * list is empty, and that stands here at a readable place that is not answered: its key is not in
 * `shown`, and the place is not one the user left visible (`visible`). In the
 * order of their first places.
 */
export function proposalsOf(project: Project, document: ProjectDocument, standing: Standing): Proposal[] {
  const shown = new Set(document.shown);
  const marked = typesHere(document.marks);
  const proposals: Proposal[] = [];
  for (const value of project.hidden) {
    if (shown.has(value.key) || !hiddenElsewhere(value, document.id)) continue;
    // An unticked place holds back only its own value, and not where the untick left the gate asking.
    const own = document.visible.filter((mark) => markKey(mark) === value.key && mark.asks !== true);
    const places = (standing.get(value.key) ?? []).filter((place) => readable(document.marks, place) && !heldBy(own, value.key, place.target));
    if (places.length === 0) continue;
    const { key, text, type, image } = value;
    const targets = places.map(({ target }) => target).toSorted((a, b) => byPlace({ target: a }, { target: b }));
    const here = marked.get(key);
    // A row that reaches only here completes nothing at approval, so its value must still be answered.
    // An approval hides the other places only of a value with a row of its own (`spread.ts:approve`).
    const hideOnly = document.marks.some((mark) => rowKey(mark) === key) && !reachesHere(document, key);
    proposals.push({ key, values: [{ key, text }], type, ...(image && { image }), places: targets, hideOnly, ...(here !== undefined && here !== type && { typeHere: here }) });
  }
  return askedOnce(project, document.id, proposals).toSorted(proposalOrder);
}

/** `proposals` with those of values that another document merged as one, which names every value of the merge. The merge approved last comes first; each proposal is in one. */
function askedOnce({ merged }: Project, id: DocumentId, proposals: readonly Proposal[]): Proposal[] {
  let left = [...proposals];
  const once: Proposal[] = [];
  for (const { values, type, hiddenBy } of merged.toReversed()) {
    const [first, ...rest] = values;
    const own = left.filter(({ key }) => values.some((value) => value.key === key));
    if (first === undefined || own.length === 0 || !hiddenElsewhere({ hiddenBy }, id)) continue;
    left = left.filter((each) => !own.includes(each));
    const typeHere = own.flatMap((each) => each.typeHere ?? [])[0];
    const places = own.flatMap((each) => each.places).toSorted((a, b) => byPlace({ target: a }, { target: b }));
    once.push({ key: mergedKey(values.map(({ key }) => key)), values: [first, ...rest], type, places, hideOnly: own.every((each) => each.hideOnly), ...(typeHere !== undefined && { typeHere }) });
  }
  return [...left, ...once];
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

/** `proposal` without the merged values that are `hidden` in the document already and that it has no place of. */
export function withoutHidden(proposal: Proposal, hidden: ReadonlySet<string | undefined>): Proposal {
  const asked = new Set(proposal.places.map((target) => markKey({ target })));
  const [first, ...rest] = proposal.values.filter(({ key }) => asked.has(key) || !hidden.has(key));
  return first === undefined ? proposal : { ...proposal, values: [first, ...rest] };
}

/**
 * The marks Hide makes for `proposals`: one at every place of each value it asks about in `standing`
 * that no mark of that value holds whole, those left visible included, its ids following on from the document's
 * places. A value the document marks already keeps its type here; any other takes the type it is
 * hidden with.
 */
export function hideMarks(places: Places, standing: Standing, proposals: readonly Proposal[]): Mark[] {
  const made: Mark[] = [];
  let id = nextPlaceId(places);
  for (const { values, type, typeHere, places: asked } of proposals) {
    for (const { key } of values) {
      // Of a merged value, one with no place asked about here is answered already, and stays as it is.
      const isAsked = asked.some((target) => markKey({ target }) === key);
      for (const { target } of isAsked ? (standing.get(key) ?? []) : []) if (!heldBy(places.marks, key, target)) made.push({ id: id++, type: typeHere ?? type, linkId: "", isNew: false, target });
    }
  }
  return made;
}

/**
 * The visible places Keep visible makes for `proposals`, whose values have a row here: one at each
 * of their places, unticked in that row (docs/designs/phased-workbench.md, section 9). Each
 * takes the value's type here, and reaches only here when its row here already does. Ids follow
 * on from the document's places.
 */
export function keepPlaces(places: Places, proposals: readonly Proposal[]): Mark[] {
  let id = nextPlaceId(places);
  return proposals.flatMap(({ type: typeThere, typeHere: type = typeThere, places: targets }) =>
    targets.flatMap((target): Mark[] => {
      const key = markKey({ target });
      // One listed unticked already is answered as it stands.
      if (key === undefined || heldBy(places.visible, key, target)) return [];
      return [{ id: id++, type, linkId: "", isNew: false, target, ...(reachesHere(places, key) && { reach: "here" as const }) }];
    }),
  );
}

/** Whether a mark of the value `key` already covers the whole of `target`. */
function heldBy(marks: readonly Mark[], key: string, target: MarkTarget): boolean {
  if (target.kind === "box") return coveredBox(marks, target.page, target.box);
  const [piece] = target.pieces;
  return markedText(marks, { key, ...piece });
}
