// Settling: a document's findings turned into the marks and visible places they stand for
// (docs/designs/phased-workbench.md, section 6). Accept settles, and so does an update to a new
// reader tag, on the older stored text. Pure: the same input always gives the same output.
import type { Stage } from "./detection";
import type { PageText } from "./document";
import { edgePagesOf } from "./edges";
import { everyPlace, moreOff, overlaps, type Finding, type FindingChange, type FindingPlace, type Hit } from "./findings";
import { isPageIndex } from "./geometry";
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

/**
 * Every place of `findings` by its tick, and the places the user unticked in the review that a mark
 * of another value covers now: the unticked ones of `whole`, the same findings with no mark in the
 * document and no value that starts unticked. Undefined when one can't be built from `pages`. An unticked one is as found,
 * and a merged one is its parts (docs/designs/phased-workbench.md, section 6).
 */
function stagePlaces(pages: Texts, findings: readonly Finding[], whole: readonly Finding[], source: MarkSource): StagePlaces | undefined {
  const hidden: Settling[] = [];
  const shown: Unticked[] = [];
  let isBuilt = true;
  const at = (finding: Finding, place: FindingPlace): Settling[] => {
    const target = textTarget(pages, [place]);
    if (typeof target !== "string") return [{ target, key: markKey({ target }), place, finding, source }];
    isBuilt = false;
    return [];
  };
  for (const finding of findings) for (const { span, ticked } of everyPlace(finding)) if (ticked) hidden.push(...at(finding, span));
  for (const finding of [...findings, ...whole]) {
    for (const [index, { place, span, ticked }] of everyPlace(finding).entries()) {
      if (ticked) continue;
      const parts = finding.parts[index] ?? [];
      const isAsFound = parts.length === 0 && span.start === place.start && span.end === place.end;
      const [now] = isAsFound ? [] : at(finding, span);
      const isMore = index >= finding.places.length;
      for (const each of parts.length === 0 ? [place] : parts) shown.push(...at(finding, each).map((left) => ({ ...left, moreOff: isMore && moreOff(finding), ...(now && { now }) })));
    }
  }
  return isBuilt ? { hidden, shown } : undefined;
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
 * - no place joins twice, and none is hidden that another finding of the same value has unticked;
 * - a place of a value hidden here that no row held, such as one inside a mark of another value,
 *   joins too, by rule 10 of section 3, so an approval of the same text adds nothing.
 */
export function settle(input: SettleInput): Settled {
  const { texts, marks, visible, lost, asked } = input;
  const pages = textsByPage(texts);
  const others = placesFinder(texts, searchChars);
  const standing = resolvedAgainst(input, lost);
  const settled: StagePlaces[] = [];
  const unreadable: Stage[] = [];
  for (const each of input.stages) {
    const against = (document: typeof standing) => findingsOf(each, texts, document, others);
    const places = each.hits.every((hit) => readsAt(pages, hit)) ? stagePlaces(pages, against(standing), against({ marks: [], visible: standing.visible, rejected: [] }), sources[each.stage]) : undefined;
    if (places === undefined) unreadable.push(each.stage);
    else settled.push(places);
  }
  const shown = settled.flatMap((stage) => stage.shown);
  const isUnticked = ({ key, place }: Settling) => shown.some((each) => [each, each.now].some((at) => at?.key === key && at !== undefined && overlaps(at.place, place)));
  const ticked = settled.flatMap((stage) => stage.hidden);
  const hidden = ticked.filter((each) => !isUnticked(each));

  let id = nextPlaceId({ marks, visible });
  const made: Mark[] = [];
  const left: Mark[] = [];
  const markOf = ({ target, finding, source }: Settling): Mark => ({ id: id++, type: finding.type, linkId: "", target, isNew: false, source });
  for (const each of hidden) if (!holds(standing.marks, each.target) && !holds(made, each.target)) made.push(markOf(each));

  // The values an approval hides at every place: those marked here before in a row that reaches every place, and those just made.
  const every = reachingEvery({ marks, visible });
  const spreading = new Set([...marks.map(itemKey).filter((key) => every.has(key)), ...made.map(itemKey)]);
  const isWaiting = ({ key }: Settling) => key !== undefined && asked.has(key) && !spreading.has(key);
  // An untick doesn't widen a row that reaches only here.
  const onlyHere = new Set([...marks, ...visible].map(itemKey).filter((key) => !every.has(key) && !spreading.has(key)));
  const leave = (each: Settling, isJoining = false) => {
    // A hand mark of the value may hold the place as found, though not as its moved edges make it.
    const isHidden = holds(standing.marks, each.target) || holds(made, each.target);
    if (!isHidden && !holds(standing.visible, each.target) && !holds(left, each.target)) left.push({ ...markOf(each), ...((isJoining || (each.key !== undefined && onlyHere.has(each.key))) && { reach: "here" }) });
  };
  // Of the values another row ticks, an unticked place is listed too, though nothing of them is hidden in the end.
  const wanted = new Set([...spreading, ...ticked.flatMap(({ key }) => key ?? [])]);
  const waiting = new Set<string>();
  /** Leaves the place visible, unless its value waits at the gate, which it would answer. */
  const settleShown = (each: Settling, isJoining = false) => {
    if (each.key !== undefined && isWaiting(each)) waiting.add(each.key);
    else leave(each, isJoining);
  };
  for (const each of shown) {
    if (each.now?.key !== undefined && wanted.has(each.now.key)) settleShown(each.now);
    // `joinUnticked` reads this: a place that joins the row later joins it unticked too.
    settleShown(each, each.moreOff && each.key !== undefined && spreading.has(each.key));
  }
  for (const [key, one] of new Map(hidden.map((each) => [each.key, each]))) {
    if (key === undefined || !spreading.has(key)) continue;
    const joinsUnticked = joinUnticked({ marks: [...marks, ...made], visible: [...visible, ...left] }, lost).has(key);
    for (const { page, start, end } of others(key)) {
      const target = isPageIndex(page) ? textTarget(pages, [{ page, start, end }]) : undefined;
      if (target === undefined || typeof target === "string" || [...standing.visible, ...left].some((place) => holds([place], target))) continue;
      if (holds(standing.marks, target) || holds(made, target)) continue;
      if (joinsUnticked) left.push({ ...markOf({ ...one, target }), reach: "here" });
      else made.push(markOf({ ...one, target }));
    }
  }
  const lostMarks = marks.filter((mark) => lost.has(mark.id));
  return {
    marks: made,
    visible: left,
    replaces: [...new Set(made.flatMap(({ target }) => markedAgain(lostMarks, target)))],
    accepted: [...new Set(hidden.map(({ finding }) => finding.key))],
    rejected: [...waiting],
    unreadable,
  };
}

const findingsOf = ({ hits, changes, owned }: StageFindings, texts: readonly PageText[], against: ReturnType<typeof resolvedAgainst>, others: KeyPlaces): readonly Finding[] =>
  resolve({ hits, changes, ...against, pages: edgePagesOf(hits, texts), others, ...(owned && { owned }) });

/**
 * What a document's findings are resolved against, in its review as at its Accept: its marks and
 * visible places that still match their pages, and the values whose rows start unticked, rejected
 * or joining unticked (`joinUnticked`).
 */
export function resolvedAgainst({ marks, visible, rejected }: Pick<ProjectDocument, "marks" | "visible" | "rejected">, lost: ReadonlySet<Mark["id"]>): Pick<ProjectDocument, "marks" | "visible" | "rejected"> {
  const stands = ({ id }: Mark) => !lost.has(id);
  return { marks: marks.filter(stands), visible: visible.filter(stands), rejected: [...rejected, ...joinUnticked({ marks, visible }, lost)] };
}

/** `document` with what its findings settled to. A value hidden now is no longer one it was asked to keep visible (`shown`). */
export function withSettled<T extends Pick<ProjectDocument, "marks" | "visible" | "shown" | "rejected">>(document: T, settled: Omit<Settled, "unreadable">): T {
  const marks = [...document.marks.filter(({ id }) => !settled.replaces.includes(id)), ...settled.marks];
  const hidden = new Set(marks.map(itemKey));
  const stays = document.rejected.filter((key) => !settled.accepted.includes(key) && !settled.rejected.includes(key));
  return { ...document, marks, visible: [...document.visible, ...settled.visible], shown: document.shown.filter((key) => !hidden.has(key)), rejected: [...stays, ...settled.rejected] };
}
