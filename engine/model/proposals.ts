// Proposals: a value hidden in another document of the project and readable in this one, which
// the user answers here (docs/designs/phased-workbench.md, section 9). Pure functions over the
// project, a document, and where each hidden value stands in that document's text and images.
import type { PageText, Reading } from "./document";
import type { Box, PageIndex } from "./geometry";
import type { ImageAnchor } from "./images";
import { kept } from "./match";
import { byPlace, coveredBox, firstPage, markedText, markKey, rowKey, type Mark, type MarkTarget } from "./marks";
import type { MarkType } from "./markTypes";
import { everyDocument, hiddenElsewhere, type DocumentId, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { isPickedAt, nextPlaceId, reachesHere, type Places } from "./places";
import { mainText, type OneValue } from "./oneValues";
import { gateAnswers } from "./removals";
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

/** A value hidden in another document that this document has not answered: a text, of merged values the whole of it, or a part of an image. */
export interface Proposal {
  readonly key: string;
  readonly text: string;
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
  /**
   * Set where another document holds the value spelled in several ways, a one value merge: that merge, which Hide makes here too;
   * the question for each spelling that stands here; and the texts of those but the main one.
   */
  readonly spelled?: OneValue;
  readonly each?: readonly Proposal[];
  readonly also?: readonly string[];
}

/** The hidden values `proposals` ask about, each by itself: every spelling of one value. */
export const valuesAsked = (proposals: readonly Proposal[]): readonly Proposal[] => proposals.flatMap((proposal) => proposal.each ?? [proposal]);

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

/** Where the value `key` stands. Not where a value of this document's own merge of that text does: the text is no place of it there. */
function placesOf({ marks, visible }: Places, standing: Standing, key: string): readonly StandingPlace[] {
  const picked = [...marks, ...visible].filter((mark) => mark.merge !== undefined && rowKey(mark) === key);
  return (standing.get(key) ?? []).filter(({ target }) => target.kind === "box" || !target.pieces.some((piece) => isPickedAt(picked, piece)));
}

/**
 * `document`'s proposals: each value of `project.hidden` that another document hides, or whose
 * list is empty, and that stands here at a readable place that is not answered: its key is not in
 * `shown`, and the place is not one the user left visible or removed (`visible`). The spellings of what another document
 * holds as one value are one question. In the order of their first places.
 */
export function proposalsOf(project: Project, document: ProjectDocument, standing: Standing): Proposal[] {
  const shown = new Set(document.shown);
  const marked = typesHere(document.marks);
  const answers = gateAnswers(document.visible);
  const proposals: Proposal[] = [];
  for (const value of project.hidden) {
    if (shown.has(value.key) || answers.values.has(value.key) || !hiddenElsewhere(value, document.id)) continue;
    // An unticked place holds back only its own value, and not where the untick left the gate asking.
    const own = answers.places.filter((mark) => markKey(mark) === value.key);
    const places = placesOf(document, standing, value.key).filter((place) => readable(document.marks, place) && !heldBy(own, value.key, place.target));
    if (places.length === 0) continue;
    const { key, text, type, image } = value;
    const targets = places.map(({ target }) => target).toSorted((a, b) => byPlace({ target: a }, { target: b }));
    const here = marked.get(key);
    // A row that reaches only here completes nothing at approval, so its value must still be answered.
    const hideOnly = here !== undefined && !reachesHere(document, key);
    proposals.push({ key, text, type, ...(image && { image }), places: targets, hideOnly, ...(here !== undefined && here !== type && { typeHere: here }) });
  }
  const kept = new Set(document.visible.map(markKey));
  const isAnswered = (key: string) => shown.has(key) || answers.values.has(key) || kept.has(key);
  return asOneQuestion(proposals, oneValuesElsewhere(project, document.id), isAnswered).toSorted(proposalOrder);
}

/** The one value merges of the latest approval of every document but `document`. */
export const oneValuesElsewhere = (project: Project, document: DocumentId): readonly OneValue[] =>
  everyDocument(project).flatMap(({ id, versions, draft, oneValues }) => (id === document || versions.length === 0 ? [] : (draft?.start.oneValues ?? oneValues)));

/** `merges` with those that share a spelling as one, by the main spelling and the type of the first. */
function together(merges: readonly OneValue[]): readonly OneValue[] {
  const joined: OneValue[] = [];
  for (const merge of merges) {
    const same = joined.filter(({ rows }) => rows.some(({ key }) => merge.rows.some((row) => row.key === key)));
    const [first = merge] = same;
    const rows = new Map([...same, merge].flatMap((each) => each.rows).map((row) => [row.key, row]));
    for (const each of same) joined.splice(joined.indexOf(each), 1);
    joined.push({ ...first, rows: [...rows.values()] });
  }
  return joined;
}

/**
 * `proposals` with those of one merge of `merges` as one, named by its main spelling. A spelling that `isAnswered` here, kept
 * visible, unticked or removed, is no part of the question, which would name it and leave it readable.
 */
function asOneQuestion(proposals: readonly Proposal[], merges: readonly OneValue[], isAnswered: (key: string) => boolean): Proposal[] {
  let left = [...proposals];
  const asks = new Set(proposals.map(({ key }) => key));
  const joined = together(merges).flatMap((merge): Proposal[] => {
    const rows = merge.rows.filter(({ key }) => asks.has(key) || !isAnswered(key));
    const main = rows.some(({ key }) => key === merge.main) ? merge.main : rows.find(({ key }) => asks.has(key))?.key;
    if (main === undefined || rows.length < 2) return [];
    const spelled: OneValue = { ...merge, main, rows };
    const isIn = ({ key }: Proposal) => rows.some((row) => row.key === key);
    const each = left.filter(isIn).toSorted((a, b) => Number(b.key === spelled.main) - Number(a.key === spelled.main));
    const [first] = each;
    // The main spelling alone is a value as any other.
    if (first === undefined || (each.length === 1 && first.key === spelled.main)) return [];
    left = left.filter((proposal) => !isIn(proposal));
    const typeHere = each.find((proposal) => proposal.typeHere !== undefined)?.typeHere;
    const places = each.flatMap((proposal) => proposal.places).toSorted((a, b) => byPlace({ target: a }, { target: b }));
    const also = each.flatMap(({ key, text }) => (key === spelled.main ? [] : [text]));
    return [{ key: spelled.main, text: mainText(spelled), type: spelled.type, places, hideOnly: each.every(({ hideOnly }) => hideOnly), ...(typeHere !== undefined && { typeHere }), spelled, each, also }];
  });
  return [...left, ...joined];
}

/** The type each row of `marks` has, by its key: its first mark's, since a row has one type. */
function typesHere(marks: readonly Mark[]): Map<string, MarkType> {
  const types = new Map<string, MarkType>();
  for (const mark of marks) if (!types.has(rowKey(mark))) types.set(rowKey(mark), mark.type);
  return types;
}

/** Whether `document` has a proposal it must answer before it is approved: one whose value it does not mark yet. */
export const holdsApproval = (proposals: readonly Proposal[]): boolean => proposals.some(({ hideOnly }) => !hideOnly);

/**
 * The marks Hide makes for `proposals`: one at every place of each value in `standing`
 * that no mark of that value holds whole, those left visible included, its ids following on from the document's
 * places. A value the document marks already keeps its type here; any other takes the type it is
 * hidden with.
 */
export function hideMarks(places: Places, standing: Standing, proposals: readonly Proposal[]): Mark[] {
  const made: Mark[] = [];
  let id = nextPlaceId(places);
  for (const { key, type, typeHere } of valuesAsked(proposals)) {
    for (const { target } of placesOf(places, standing, key)) if (!heldBy(places.marks, key, target)) made.push({ id: id++, type: typeHere ?? type, linkId: "", isNew: false, target });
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
  return valuesAsked(proposals).flatMap(({ type: typeThere, typeHere: type = typeThere, places: targets }) =>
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
