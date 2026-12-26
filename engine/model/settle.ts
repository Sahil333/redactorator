// Settling: a document's findings turned into the marks and visible places they stand for
// (docs/designs/phased-workbench.md, section 6). Accept settles, and so does an update to a new
// reader tag, on the older stored text. Pure: the same input always gives the same output.
import type { Stage } from "./detection";
import type { PageText } from "./document";
import { edgePagesOf } from "./edges";
import { overlaps, type Finding, type FindingChange, type FindingPlace, type Hit } from "./findings";
import { itemKey, markedAgain, markKey, type Mark, type MarkSource, type TextTarget } from "./marks";
import { placesFinder, type KeyPlaces } from "./match";
import { searchChars, textsByPage } from "./pageText";
import { holds, joinUnticked, nextPlaceId, reachingEvery } from "./places";
import { hiddenElsewhere, type Project, type ProjectDocument } from "./project";
import { resolve, type Owned } from "./resolver";
import { textTarget, type Texts } from "./selection";
import { readsAt } from "./textAnchor";

/** One stage's findings: its run's hits, the user's changes by finding key, and for the model stage what the pattern stage owns. */
export interface StageFindings {
  readonly stage: Stage;
  readonly hits: readonly Hit[];
  readonly changes: ReadonlyMap<string, FindingChange>;
  readonly owned?: Owned;
}

/** Where findings settle: the page texts their hits were found in, the document's lists as they are, and the values that wait at its gate. */
export interface SettleInput extends Pick<ProjectDocument, "marks" | "visible" | "rejected"> {
  readonly texts: readonly PageText[];
  /** The stages, the pattern stage's first. */
  readonly stages: readonly StageFindings[];
  /** The marks and visible places that no longer match their pages: they hide and hold nothing. */
  readonly lost: ReadonlySet<Mark["id"]>;
  /** The keys of values hidden in another document (`askedHere`). */
  readonly asked: ReadonlySet<string>;
}

export interface Settled {
  /** The new marks and visible places: their ids follow the highest of both lists. */
  readonly marks: readonly Mark[];
  readonly visible: readonly Mark[];
  /** The lost marks that the new ones take the place of. */
  readonly replaces: readonly Mark["id"][];
  /** The keys of the findings with a ticked place, which come off `rejected`. */
  readonly accepted: readonly string[];
  /** The keys of the unticked values that still wait at the gate, which go on it. */
  readonly rejected: readonly string[];
  /** The stages whose hits no longer read in `texts`: nothing of theirs is settled. */
  readonly unreadable: readonly Stage[];
}

const sources: Readonly<Record<Stage, MarkSource>> = { patterns: "pattern", model: "model" };

/**
 * The keys of the text values that `project` hides in another document than `document`, and that
 * it has not kept visible by an answer from before slice 3: what its gate asks about.
 */
export const askedHere = (project: Project, { id, shown }: Pick<ProjectDocument, "id" | "shown">): ReadonlySet<string> =>
  new Set(project.hidden.flatMap((value) => (value.image === undefined && hiddenElsewhere(value, id) && !shown.includes(value.key) ? [value.key] : [])));

/** A place to hide or to leave visible: what a mark of it covers, and the key of the value it reads as. */
interface Settling {
  readonly target: TextTarget;
  readonly key: string | undefined;
  readonly place: FindingPlace;
  readonly finding: Finding;
  readonly source: MarkSource;
}

/** An unticked place, and the same place as its moved edges or its merge make it read, when that is another text. */
interface Unticked extends Settling {
  readonly now?: Settling;
  /** Whether it is one of the row's more places, none of which is ticked while a found place is. */
  readonly moreOff: boolean;
}

interface StagePlaces {
  readonly hidden: readonly Settling[];
  readonly shown: readonly Unticked[];
}

/** Every place of `findings` by its tick; undefined when one can't be built from `pages`. An unticked one is as found, and a merged one is its parts (rule 5 of slice 4). */
function stagePlaces(pages: Texts, findings: readonly Finding[], source: MarkSource): StagePlaces | undefined {
  const hidden: Settling[] = [];
  const shown: Unticked[] = [];
  let whole = true;
  for (const finding of findings) {
    const at = (place: FindingPlace): Settling[] => {
      const target = textTarget(pages, [place]);
      if (typeof target !== "string") return [{ target, key: markKey({ target }), place, finding, source }];
      whole = false;
      return [];
    };
    for (const [index, place] of finding.places.entries()) {
      const span = finding.spans[index] ?? place;
      if (finding.ticks[index] === true) {
        hidden.push(...at(span));
        continue;
      }
      const parts = finding.parts[index] ?? [];
      const isAsFound = parts.length === 0 && span.start === place.start && span.end === place.end;
      const [now] = isAsFound ? [] : at(span);
      for (const each of (parts.length === 0 ? [place] : parts).flatMap(at)) shown.push({ ...each, moreOff: false, ...(now && { now }) });
    }
    const moreOff = finding.ticked && !finding.moreTicks.some(Boolean);
    for (const [index, place] of finding.more.entries()) {
      if (finding.moreTicks[index] === true) hidden.push(...at(place));
      else shown.push(...at(place).map((each) => ({ ...each, moreOff })));
    }
  }
  return whole ? { hidden, shown } : undefined;
}

/**
 * The findings of `input` settled, in one go for every stage:
 *
 * - each ticked place becomes a mark over its span, in its finding's type;
 * - each unticked place becomes a visible place as it was found, so a later run does not offer it.
 *   Where the value its moved edges or its merge made is hidden elsewhere in the document, that
 *   place is left visible for it too, or an approval would hide it;
 * - an unticked value that waits at the gate, and that nothing here hides, adds no visible place,
 *   which would answer the gate: its key goes on `rejected`;
 * - no place joins twice, and none is hidden that another finding of the same value has unticked.
 */
export function settle(input: SettleInput): Settled {
  const { texts, marks, visible, lost, asked } = input;
  const pages = textsByPage(texts);
  const others = placesFinder(texts, searchChars);
  const standing = { marks: marks.filter(({ id }) => !lost.has(id)), visible: visible.filter(({ id }) => !lost.has(id)) };
  const settled: StagePlaces[] = [];
  const unreadable: Stage[] = [];
  for (const each of input.stages) {
    const places = each.hits.every((hit) => readsAt(pages, hit)) ? stagePlaces(pages, findingsOf(each, input, standing, others), sources[each.stage]) : undefined;
    if (places === undefined) unreadable.push(each.stage);
    else settled.push(places);
  }
  const shown = settled.flatMap((stage) => stage.shown);
  const isUnticked = ({ key, place }: Settling) => shown.some((each) => [each, each.now].some((at) => at?.key === key && at !== undefined && overlaps(at.place, place)));
  const hidden = settled.flatMap((stage) => stage.hidden).filter((each) => !isUnticked(each));

  let id = nextPlaceId({ marks, visible });
  const made: Mark[] = [];
  const left: Mark[] = [];
  const markOf = ({ target, finding, source }: Settling): Mark => ({ id: id++, type: finding.type, linkId: "", target, isNew: false, source });
  for (const each of hidden) if (!holds(standing.marks, each.target) && !holds(made, each.target)) made.push(markOf(each));

  // The values an approval hides at every place: those marked here before in a row that reaches every place, and those just made.
  const every = reachingEvery({ marks, visible });
  const spreading = new Set([...marks.map(itemKey).filter((key) => every.has(key)), ...made.map(itemKey)]);
  const isWaiting = ({ key }: Settling) => key !== undefined && asked.has(key) && !spreading.has(key);
  const leave = (each: Settling, reach?: Mark["reach"]) => {
    if (!holds(standing.visible, each.target) && !holds(left, each.target)) left.push({ ...markOf(each), ...(reach && { reach }) });
  };
  for (const each of shown) {
    if (each.now?.key !== undefined && spreading.has(each.now.key)) leave(each.now);
    if (isWaiting(each)) continue;
    // `joinUnticked` reads this: a place that joins the row later joins it unticked too.
    leave(each, each.moreOff && each.key !== undefined && spreading.has(each.key) ? "here" : undefined);
  }
  const lostMarks = marks.filter((mark) => lost.has(mark.id));
  return {
    marks: made,
    visible: left,
    replaces: [...new Set(made.flatMap(({ target }) => markedAgain(lostMarks, target)))],
    accepted: [...new Set(hidden.map(({ finding }) => finding.key))],
    rejected: [...new Set(shown.filter(isWaiting).flatMap(({ key }) => key ?? []))],
    unreadable,
  };
}

/** A stage's findings in the document's text, against the marks and visible places that still match their pages. */
const findingsOf = ({ hits, changes, owned }: StageFindings, input: SettleInput, standing: Pick<SettleInput, "marks" | "visible">, others: KeyPlaces): readonly Finding[] =>
  resolve({ hits, changes, ...standing, rejected: [...input.rejected, ...joinUnticked(input, input.lost)], pages: edgePagesOf(hits, input.texts), others, ...(owned && { owned }) });
