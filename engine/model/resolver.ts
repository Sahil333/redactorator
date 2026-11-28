// What Auto mode offers: the resolver turns one ended run's hits into findings
// (docs/designs/auto-mode.md, Technical Plan, section 3). Each hit carries its own text; the page
// characters are read only to find a moved edge. The same input always gives the same output.
import { packOrder } from "./detection";
import { edgePage, edgeSpan, spanText, type EdgePage } from "./edges";
import type { Candidate, Evidence, EvidenceLevel, Finding, FindingChange, FindingPlace, Hit } from "./findings";
import type { PageIndex } from "./geometry";
import { identifierPacks } from "./identifiers";
import { keyOf } from "./match";
import { markKey, type Mark } from "./marks";
import type { MarkType } from "./markTypes";

export interface ResolverInput {
  readonly hits: readonly Hit[];
  /** The document's marks, without its lost marks: their stored positions point at other characters. */
  readonly marks: readonly Mark[];
  /** The keys of the document's rejected values. */
  readonly rejected: readonly string[];
  /** What the user changed in the open findings review, by finding key. */
  readonly changes: ReadonlyMap<string, FindingChange>;
  /** The characters of each page that holds a hit, as the detection worker read them: a moved edge is searched for in them. */
  readonly pages: ReadonlyMap<PageIndex, readonly string[]>;
}

const strength: Readonly<Record<EvidenceLevel, number>> = { checked: 0, labelled: 1, format: 2 };

const strongest = (evidence: readonly Evidence[]): EvidenceLevel =>
  evidence.reduce<EvidenceLevel>((best, { level }) => (strength[level] < strength[best] ? level : best), "format");

/** Where each value is marked: by key, then by page, the ranges of its text marks. */
type Marked = ReadonlyMap<string, ReadonlyMap<number, readonly FindingPlace[]>>;

function markedPlaces(marks: readonly Mark[]): Marked {
  const marked = new Map<string, Map<number, FindingPlace[]>>();
  for (const mark of marks) {
    const key = markKey(mark);
    if (mark.target.kind !== "text" || key === undefined) continue;
    const pages = marked.get(key) ?? new Map<number, FindingPlace[]>();
    marked.set(key, pages);
    for (const { page, start, end } of mark.target.pieces) {
      const places = pages.get(page) ?? [];
      pages.set(page, places);
      places.push({ page, start, end });
    }
  }
  return marked;
}

/** Whether a text mark of the value `key` shares a character with `place`. */
const isMarked = (marked: Marked, key: string, place: FindingPlace): boolean =>
  marked.get(key)?.get(place.page)?.some(({ start, end }) => start < place.end && place.start < end) ?? false;

/** One identifier for a span, or for a finding: its evidence, and the index of its first hit, which keeps the order of the rules. */
interface Reading {
  readonly identifier: MarkType;
  readonly evidence: readonly Evidence[];
  readonly order: number;
}

/** The hits on one span: one reading per identifier. */
interface Span {
  readonly place: FindingPlace;
  readonly text: string;
  readonly key: string;
  readonly readings: ReadonlyMap<MarkType, Reading>;
}

function evidenceId(evidence: Evidence): string {
  switch (evidence.kind) {
    case "label":
      return `label:${evidence.level}:${evidence.label}`;
    case "list":
      return `list:${evidence.level}:${evidence.list}`;
    case "companion":
      return `companion:${evidence.level}:${evidence.companion}`;
    default:
      return `${evidence.kind}:${evidence.level}`;
  }
}

/** The label with the smaller distance of two that are the same evidence; one with none is the farther. */
const nearer = (a: Evidence, b: Evidence): Evidence =>
  a.kind === "label" && b.kind === "label" && (b.distance ?? Infinity) < (a.distance ?? Infinity) ? b : a;

function joined(was: Reading | undefined, now: Reading): Reading {
  if (was === undefined) return now;
  const evidence = new Map<string, Evidence>();
  for (const each of [...was.evidence, ...now.evidence]) {
    const id = evidenceId(each);
    const first = evidence.get(id);
    evidence.set(id, first === undefined ? each : nearer(first, each));
  }
  return { identifier: was.identifier, evidence: [...evidence.values()], order: Math.min(was.order, now.order) };
}

const packRank = (identifier: MarkType): number => {
  const pack = identifierPacks[identifier];
  return pack === undefined ? packOrder.length : packOrder.indexOf(pack);
};

/** The reading's label that names its value nearest, with its length: the smaller distance, then the longer label. */
function namingLabel({ evidence }: Reading): { readonly distance: number; readonly length: number } | undefined {
  let best: { distance: number; length: number } | undefined;
  for (const each of evidence) {
    if (each.kind !== "label" || each.distance === undefined) continue;
    const label = { distance: each.distance, length: each.label.length };
    if (best === undefined || label.distance < best.distance || (label.distance === best.distance && label.length > best.length)) best = label;
  }
  return best;
}

/** A reading with a label that names its value before one without, the nearer label first, and on an equal distance the longer. */
function byNamingLabel(a: Reading, b: Reading): number {
  const x = namingLabel(a);
  const y = namingLabel(b);
  if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
  return x.distance - y.distance || y.length - x.length;
}

/** The default first: the nearest label that names the value, then the stronger evidence, then the order of the packs, then the order of the rules. */
const byDefault = (a: Reading, b: Reading): number =>
  byNamingLabel(a, b) || strength[strongest(a.evidence)] - strength[strongest(b.evidence)] || packRank(a.identifier) - packRank(b.identifier) || a.order - b.order;

const byPlace = (a: FindingPlace, b: FindingPlace): number => a.page - b.page || a.start - b.start || a.end - b.end;

/** Every finding has a place: one whose places are all marked is left out. */
function byFirstPlace({ places: [a] }: Finding, { places: [b] }: Finding): number {
  return a === undefined || b === undefined ? 0 : byPlace(a, b);
}

/** Steps 1 to 3: the hits not already marked as the same value nor rejected, joined by exact span. */
function spansOf({ hits, rejected }: ResolverInput, marked: Marked): Span[] {
  const refused = new Set(rejected);
  const spans = new Map<string, Span & { readonly readings: Map<MarkType, Reading> }>();
  hits.forEach((hit, order) => {
    const key = keyOf(hit.text);
    const place: FindingPlace = { page: hit.page, start: hit.start, end: hit.end };
    if (refused.has(key) || isMarked(marked, key, place)) return;
    const id = `${place.page}:${place.start}:${place.end}`;
    const span = spans.get(id) ?? { place, text: hit.text, key, readings: new Map() };
    spans.set(id, span);
    span.readings.set(hit.identifier, joined(span.readings.get(hit.identifier), { identifier: hit.identifier, evidence: hit.evidence, order }));
  });
  return [...spans.values()].sort((a, b) => byPlace(a.place, b.place));
}

/** A finding before the user's changes: its places in order, and its readings by identifier. */
interface Found {
  readonly key: string;
  readonly text: string;
  readonly places: readonly FindingPlace[];
  readonly readings: ReadonlyMap<MarkType, Reading>;
}

/** Step 4: places that share a key are one finding, which has every identifier found at any of them. */
function foundOf(spans: readonly Span[]): Found[] {
  const byKey = new Map<string, { text: string; places: FindingPlace[]; readings: Map<MarkType, Reading> }>();
  for (const { key, text, place, readings } of spans) {
    const found = byKey.get(key) ?? { text, places: [], readings: new Map<MarkType, Reading>() };
    byKey.set(key, found);
    found.places.push(place);
    for (const [identifier, reading] of readings) found.readings.set(identifier, joined(found.readings.get(identifier), reading));
  }
  return [...byKey].map(([key, found]) => ({ key, ...found }));
}

const candidateOf = ({ identifier, evidence }: Reading): Candidate => ({ identifier, level: strongest(evidence), reasons: evidence });

/** What one place of a finding marks: the span, the key of the value it reads as, and its text. */
interface Spot {
  readonly place: FindingPlace;
  readonly span: FindingPlace;
  readonly value: string;
  readonly text: string;
}

/** A found value with the user's change to it: the key of its value as changed, and what each of its places marks. */
interface Changed {
  readonly found: Found;
  readonly change: FindingChange | undefined;
  readonly value: string;
  readonly spots: readonly Spot[];
}

/** Reads each page's characters into its normalised view once, as the edges need it. */
function edgePages(pages: ResolverInput["pages"]): (page: PageIndex) => EdgePage | undefined {
  const made = new Map<PageIndex, EdgePage>();
  return (page) => {
    const chars = pages.get(page);
    if (made.has(page) || chars === undefined) return made.get(page);
    const read = edgePage(chars);
    made.set(page, read);
    return read;
  };
}

function changedOf(found: Found, change: FindingChange | undefined, pageOf: ReturnType<typeof edgePages>): Changed {
  const asFound = (place: FindingPlace): Spot => ({ place, span: place, value: found.key, text: found.text });
  const edge = change?.edge;
  if (edge === undefined) return { found, change, value: found.key, spots: found.places.map(asFound) };
  const value = keyOf(edge);
  const spots = found.places.map((place): Spot => {
    const page = pageOf(place.page);
    const span = page && edgeSpan(page, place, edge);
    return page === undefined || span === undefined ? asFound(place) : { place, span, value, text: spanText(page, span.start, span.end) };
  });
  return { found, change, value, spots };
}

/**
 * Findings whose values became one after the user's changes, as one finding: the first keeps its
 * key and choice of identifier, and gains the others' places and identifiers; it is ticked if any
 * was. A place where that value is already marked is left out, and undefined when none is left.
 */
function findingOf(group: readonly [Changed, ...Changed[]], marked: Marked): Finding | undefined {
  const [first, ...others] = group;
  const spots = group.flatMap(({ spots: each }) => each.filter(({ span, value }) => !isMarked(marked, value, span))).sort((a, b) => byPlace(a.place, b.place));
  const [firstSpot] = spots;
  if (firstSpot === undefined) return undefined;
  const readings = new Map<MarkType, Reading>();
  for (const { found } of group) for (const [identifier, reading] of found.readings) readings.set(identifier, joined(readings.get(identifier), reading));
  const candidates = [...readings.values()].sort(byDefault).map(candidateOf);
  const chosen = Math.max(candidates.findIndex(({ identifier }) => identifier === first.change?.candidate), 0);
  const { level, reasons } = candidates[chosen] ?? { level: "format", reasons: [] };
  const edge = group.find(({ change }) => change?.edge !== undefined)?.change?.edge;
  return {
    key: first.found.key,
    text: firstSpot.text,
    places: spots.map(({ place }) => place),
    spans: spots.map(({ span }) => span),
    joined: others.map(({ found }) => found.key),
    candidates,
    chosen,
    level,
    reasons,
    ticked: group.some(({ change }) => change?.ticked ?? true),
    ...(edge === undefined ? {} : { edge }),
  };
}

/** Step 5: the user's changes by key; findings whose values became one are joined, and places where that value is marked are left out. */
function withChanges(found: readonly Found[], { changes, pages }: ResolverInput, marked: Marked): Finding[] {
  const pageOf = edgePages(pages);
  const byValue = new Map<string, [Changed, ...Changed[]]>();
  for (const each of found) {
    const changed = changedOf(each, changes.get(each.key), pageOf);
    const group = byValue.get(changed.value);
    if (group === undefined) byValue.set(changed.value, [changed]);
    else group.push(changed);
  }
  return [...byValue.values()].flatMap((group) => findingOf(group, marked) ?? []);
}

/** The findings of `input`, strongest evidence first, then by first place (step 6). */
export function resolve(input: ResolverInput): Finding[] {
  const marked = markedPlaces(input.marks);
  const findings = withChanges(foundOf(spansOf(input, marked)), input, marked);
  return findings.sort((a, b) => strength[a.level] - strength[b.level] || byFirstPlace(a, b));
}
