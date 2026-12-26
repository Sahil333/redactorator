// Which places of a document its list has (docs/designs/phased-workbench.md, sections 3 and 5). A
// place wholly inside a longer hidden one is the longer one's, if the two are of one type or if a
// merge made the longer one: it is not listed while that one is ticked, and a value with no listed
// place is not counted, spread or proposed. One rule for marks and for what Auto found.
import { everyPlace, type Finding, type FindingPlace } from "./findings";
import { itemKey, type Mark } from "./marks";
import type { MarkType } from "./markTypes";
import { rowKeyOf, type Rows } from "./merges";

type Spans = readonly FindingPlace[];

/** Places of one page by where they start, with how far any that starts there or before reaches. */
interface Reaching {
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

function reachingOf(spans: Spans): Reaching {
  const sorted = spans.toSorted((a, b) => a.start - b.start);
  let end = 0;
  return { starts: sorted.map(({ start }) => start), ends: sorted.map((span) => (end = Math.max(end, span.end))) };
}

/** The furthest end of the places that start before `limit`; 0 when none does. */
function endBefore({ starts, ends }: Reaching, limit: number): number {
  let [low, high] = [0, starts.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle] ?? 0) < limit) low = middle + 1;
    else high = middle;
  }
  return ends[low - 1] ?? 0;
}

/** Whether `span` lies wholly inside a longer place of `on`. */
const isInside = (on: Reaching, { start, end }: FindingPlace): boolean => endBefore(on, start) >= end || endBefore(on, start + 1) > end;

/** The type a finding was found as: by it, retyping a row in a review never hides it. */
const foundAs = ({ candidates: [best] }: Finding): MarkType => best?.identifier ?? "other";

/** What decides which places are covered: a document's places but its lost ones, and its findings as their rows show them. */
interface Listing {
  readonly marks: readonly Mark[];
  readonly lost?: ReadonlySet<Mark["id"]>;
  readonly findings?: readonly Finding[];
}

/** Whether a place of the given type lies inside a longer ticked place that is of that type too, or that a merge made. */
function coverOf({ marks, lost, findings = [] }: Listing): (span: FindingPlace, type: MarkType) => boolean {
  const spans = new Map<string, FindingPlace[]>();
  const add = (name: string, span: FindingPlace) => {
    const at = `${span.page} ${name}`;
    const known = spans.get(at);
    if (known === undefined) spans.set(at, [span]);
    else known.push(span);
  };
  for (const { id, type, target, merged } of marks) {
    if (target.kind !== "text" || lost?.has(id) === true) continue;
    for (const { page, start, end } of target.pieces) add(merged === true ? "merged" : `of ${type}`, { page, start, end });
  }
  for (const finding of findings) for (const { span, ticked } of everyPlace(finding)) if (ticked) add(`of ${foundAs(finding)}`, span);
  const reaching = new Map([...spans].map(([at, each]) => [at, reachingOf(each)]));
  return (span, type) => [`${span.page} merged`, `${span.page} of ${type}`].some((at) => {
    const on = reaching.get(at);
    return on !== undefined && isInside(on, span);
  });
}

/** The marks and visible places of `places` that are a longer one's, and so in no row now. */
export function coveredPlaces(listing: Listing & Pick<Rows, "visible">): ReadonlySet<Mark["id"]> {
  const { marks, visible, lost } = listing;
  const isCovered = coverOf(listing);
  return new Set([...marks, ...visible].flatMap(({ id, type, target }) => (target.kind === "text" && lost?.has(id) !== true && target.pieces.every((piece) => isCovered(piece, type)) ? [id] : [])));
}

/** `finding` with only those of its places that `isKept`; undefined when none is. */
function withPlaces(finding: Finding, isKept: (span: FindingPlace) => boolean): Finding | undefined {
  const { places, spans, more, moreSpans, ticks, moreTicks } = finding;
  if ([...spans, ...moreSpans].every(isKept)) return finding;
  const kept = <T>(list: readonly T[], at: Spans) => list.filter((_, index) => at[index] !== undefined && isKept(at[index]));
  const [found, others] = [kept(ticks, spans), kept(moreTicks, moreSpans)];
  if (found.length + others.length === 0) return undefined;
  return {
    ...finding,
    places: kept(places, spans),
    spans: kept(spans, spans),
    reads: kept(finding.reads, spans),
    parts: kept(finding.parts, spans),
    ticks: found,
    more: kept(more, moreSpans),
    moreSpans: kept(moreSpans, moreSpans),
    moreTicks: others,
    ticked: [...found, ...others].some(Boolean),
  };
}

/** `findings` with their places in the list alone, those under a mark or another finding left out; one with none left goes. */
export function listedFindings(findings: readonly Finding[], against: Omit<Listing, "findings">): Finding[] {
  const isCovered = coverOf({ ...against, findings });
  return findings.flatMap((finding) => withPlaces(finding, (span) => !isCovered(span, foundAs(finding))) ?? []);
}

/** The marks of `rows` that are listed: those that hide something for a row of their own. */
export function listedMarks(on: Omit<Listing, "findings">): readonly Mark[] {
  const covered = coveredPlaces({ ...on, visible: [] });
  return covered.size === 0 ? on.marks : on.marks.filter(({ id }) => !covered.has(id));
}

/** The rows of the list that hide a place, each with its marks that are listed. */
export const hidingRows = ({ marks, merges }: Pick<Rows, "marks" | "merges">): ReadonlyMap<string, readonly Mark[]> => Map.groupBy(listedMarks({ marks }), (mark) => rowKeyOf(merges, itemKey(mark)));
