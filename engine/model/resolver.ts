// What Auto mode offers: the resolver turns one ended run's hits into findings
// (docs/designs/auto-mode.md, Technical Plan, section 3), one stage's at a time, the model stage's
// without what the pattern stage owns (docs/designs/model-stage.md, Technical Plan, section 8),
// with the findings the user merged joined (docs/designs/merge-findings.md). Each hit carries its
// own text; the page characters are read only to find a moved edge or a merge. The same input
// always gives the same output.
import { packOrder } from "./detection";
import { edgePage, spanOf, type EdgePage, type PageChars } from "./edges";
import { agreed, everyPlace, overlaps, type Candidate, type EdgeMove, type Evidence, type EvidenceLevel, type Finding, type FindingChange, type FindingPlace, type Hit, type Join, type KeyedPlace } from "./findings";
import { isPageIndex, type PageIndex } from "./geometry";
import { identifierPacks } from "./identifiers";
import { kept, keyOf, type KeyPlaces } from "./match";
import { markKey, type Mark } from "./marks";
import { stretchText } from "./merges";
import type { MarkType } from "./markTypes";

/** The values the pattern stage found in a document in one run: their keys, and the places of its hits. */
export interface Owned {
  readonly keys: readonly string[];
  readonly places: readonly FindingPlace[];
}

export interface ResolverInput {
  readonly hits: readonly Hit[];
  /** The document's marks, without its lost marks: their stored positions point at other characters. */
  readonly marks: readonly Mark[];
  /**
   * The places the user left visible, without the lost ones: a place of a value that one of them
   * has is not offered again (docs/designs/phased-workbench.md, section 3). None when absent.
   */
  readonly visible?: readonly Mark[];
  /** The keys of the document's rejected values: offered again, their rows unticked until the user ticks them. */
  readonly rejected: readonly string[];
  /** What the user changed in the open findings review, by finding key. */
  readonly changes: ReadonlyMap<string, FindingChange>;
  /** The characters of the document's pages, as the detection worker read them: a moved edge is searched for in them. */
  readonly pages: PageChars;
  /** Given when the model stage's hits are resolved; the pattern stage's are resolved without it. */
  readonly owned?: Owned;
  /**
   * Where a value's key stands in the document's text, by the rules of spreading: each row's "more
   * places" come from it (docs/designs/phased-workbench.md, section 3). Without it, a row has none.
   */
  readonly others?: KeyPlaces;
  /** Lists the places inside a longer value of the same type too, which its row has while it is ticked. */
  readonly withInner?: true;
}

const strength: Readonly<Record<EvidenceLevel, number>> = { checked: 0, labelled: 1, format: 2 };

const strongest = (evidence: readonly Evidence[]): EvidenceLevel =>
  evidence.reduce<EvidenceLevel>((best, { level }) => (strength[level] < strength[best] ? level : best), "format");

/** The ranges of text marks, by what `by` says of each mark (its value's key, or its type), then by page. */
type MarkedBy<K> = ReadonlyMap<K, ReadonlyMap<number, readonly FindingPlace[]>>;

function marksBy<K>(marks: readonly Mark[], by: (mark: Mark) => K | undefined): MarkedBy<K> {
  const marked = new Map<K, Map<number, FindingPlace[]>>();
  for (const mark of marks) {
    const key = by(mark);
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

/** Where each value is marked: by key, then by page. */
type Marked = MarkedBy<string>;

/** Whether a mark over `mark` leaves no letter or digit of `span` outside it; `chars` are the page's, and one not given counts as a letter. */
function hides(mark: FindingPlace, span: FindingPlace, chars: readonly string[] | undefined): boolean {
  for (let at = span.start; at < span.end; at++) {
    const c = chars?.[at];
    if ((at < mark.start || at >= mark.end) && (c === undefined || kept(c))) return false;
  }
  return true;
}

/** Whether a text mark of the value `key` that `hidden` accepts shares a character with `place`. */
const isMarked = (marked: Marked, key: string, place: FindingPlace, hidden: (mark: FindingPlace) => boolean): boolean =>
  marked.get(key)?.get(place.page)?.some((mark) => mark.start < place.end && place.start < mark.end && hidden(mark)) ?? false;

/** Where each type is marked: by type, then by page. */
type Typed = MarkedBy<MarkType>;

/** Whether `place` lies wholly inside a text mark of `type` that `hidden` accepts (docs/designs/merge-findings.md, section 5). */
const isInsideType = (typed: Typed, type: MarkType, place: FindingPlace, hidden: (mark: FindingPlace) => boolean): boolean =>
  typed.get(type)?.get(place.page)?.some((mark) => mark.start <= place.start && place.end <= mark.end && hidden(mark)) ?? false;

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
  /** The places as found of the spans a merge took in here; empty for a span no merge made. */
  readonly parts: readonly KeyedPlace[];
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

/** Whether a hit is the pattern stage's to offer: its key is owned, or it lies at or inside an owned place. A hit that only overlaps one is not. */
function ownedBy(owned: Owned | undefined): (hit: Hit, key: string) => boolean {
  if (owned === undefined) return () => false;
  const keys = new Set(owned.keys);
  // By page, as the marks are: a review resolves its hits again at every change the user makes.
  const places = new Map<number, FindingPlace[]>();
  for (const place of owned.places) {
    const onPage = places.get(place.page) ?? [];
    places.set(place.page, onPage);
    onPage.push(place);
  }
  return (hit, key) => keys.has(key) || (places.get(hit.page)?.some(({ start, end }) => start <= hit.start && hit.end <= end) ?? false);
}

/** Steps 1 and 2: the hits whose value is not owned, joined by exact span. */
function spansOf({ hits, owned }: ResolverInput): Span[] {
  const isOwned = ownedBy(owned);
  const spans = new Map<string, Span & { readonly readings: Map<MarkType, Reading> }>();
  hits.forEach((hit, order) => {
    const key = keyOf(hit.text);
    if (isOwned(hit, key)) return;
    const place: FindingPlace = { page: hit.page, start: hit.start, end: hit.end };
    const id = `${place.page}:${place.start}:${place.end}`;
    const span = spans.get(id) ?? { place, text: hit.text, key, readings: new Map(), parts: [] };
    spans.set(id, span);
    span.readings.set(hit.identifier, joined(span.readings.get(hit.identifier), { identifier: hit.identifier, evidence: hit.evidence, order }));
  });
  return [...spans.values()].sort((a, b) => byPlace(a.place, b.place));
}

/** A merge the user made, and the key of the value it makes. */
interface Merge {
  readonly key: string;
  readonly join: Join;
}

/**
 * One place where `merge` applies: a span of its first part and a later span of its last on the
 * same page, the text from the one's start to the other's end reading as its value. The nearest
 * such last part is taken. `byPage`: the spans of each page, in the order of their places.
 */
function mergedAt(byPage: ReadonlyMap<PageIndex, readonly Span[]>, { key, join: [first, last] }: Merge, pages: ResolverInput["pages"]): FindingPlace | undefined {
  for (const [page, spans] of byPage) {
    const chars = pages.get(page);
    if (chars === undefined) continue;
    for (const from of spans) {
      if (from.key !== first) continue;
      const ends = spans.filter(({ key: other, place }) => other === last && place.start >= from.place.start && place.end > from.place.end);
      for (const to of ends.toSorted((a, b) => a.place.end - b.place.end)) {
        if (keyOf(stretchText(chars, from.place.start, to.place.end)) === key) return { page, start: from.place.start, end: to.place.end };
      }
    }
  }
  return undefined;
}

/** The spans of each page, in the order of `spans`. */
function spansByPage(spans: readonly Span[]): Map<PageIndex, Span[]> {
  const byPage = new Map<PageIndex, Span[]>();
  for (const span of spans) {
    const onPage = byPage.get(span.place.page) ?? [];
    byPage.set(span.place.page, onPage);
    onPage.push(span);
  }
  return byPage;
}

/** The first place where one of `merges` applies, and that merge. */
function firstMerge(spans: readonly Span[], merges: readonly Merge[], pages: ResolverInput["pages"]): { readonly merge: Merge; readonly place: FindingPlace } | undefined {
  const byPage = spansByPage(spans);
  for (const merge of merges) {
    const place = mergedAt(byPage, merge, pages);
    if (place !== undefined) return { merge, place };
  }
  return undefined;
}

/**
 * The spans with the user's merges applied (docs/designs/merge-findings.md, section 6): wherever a
 * merge applies, one span over the stretch takes in every span that lies wholly inside it, with its
 * readings. It goes on until none applies, so a merge of a merged value follows the merge that made it.
 */
function mergedSpans(spans: readonly Span[], { changes, pages }: ResolverInput): Span[] {
  const merges: Merge[] = [...changes].flatMap(([key, { joins }]) => (joins ?? []).map((join) => ({ key, join })));
  let now = [...spans];
  for (let found = firstMerge(now, merges, pages); found !== undefined; found = firstMerge(now, merges, pages)) {
    const { merge, place } = found;
    const inside = (span: Span) => span.place.page === place.page && place.start <= span.place.start && span.place.end <= place.end;
    const readings = new Map<MarkType, Reading>();
    const taken = now.filter(inside);
    for (const span of taken) for (const [identifier, reading] of span.readings) readings.set(identifier, joined(readings.get(identifier), reading));
    const parts = taken.flatMap((span) => (span.parts.length === 0 ? [{ ...span.place, key: span.key }] : span.parts));
    const chars = pages.get(place.page);
    const text = chars === undefined ? "" : stretchText(chars, place.start, place.end);
    now = [...now.filter((span) => !inside(span)), { place, text, key: merge.key, readings, parts }].sort((a, b) => byPlace(a.place, b.place));
  }
  return now;
}

/** A row before the user's changes: its places in order and its candidates, the default first. */
interface Found {
  readonly key: string;
  readonly text: string;
  readonly places: readonly [FindingPlace, ...FindingPlace[]];
  /** For each place, what a merge took in there. */
  readonly parts: readonly (readonly KeyedPlace[])[];
  readonly candidates: readonly Candidate[];
  /** Every place of it was taken into a merge: it is a row only while other places of its value are left. */
  readonly taken?: true;
}

const candidateOf = ({ identifier, evidence }: Reading): Candidate => ({ identifier, level: strongest(evidence), reasons: evidence });

const rank = ({ candidates: [best] }: Found): number => strength[best?.level ?? "format"];

/**
 * Step 3: places that share a key are one row, with every identifier found at any of them. Its
 * candidates and its order come from all its hits, before marks and the user's changes count, so
 * that nothing done during a review moves a row: the default's evidence, strongest first, then
 * the first place.
 */
function foundOf(spans: readonly Span[]): Found[] {
  const byKey = new Map<string, { text: string; places: [FindingPlace, ...FindingPlace[]]; parts: (readonly KeyedPlace[])[]; readings: Map<MarkType, Reading> }>();
  for (const { key, text, place, readings, parts } of spans) {
    const found = byKey.get(key);
    if (found === undefined) byKey.set(key, { text, places: [place], parts: [parts], readings: new Map(readings) });
    else {
      found.places.push(place);
      found.parts.push(parts);
      for (const [identifier, reading] of readings) found.readings.set(identifier, joined(found.readings.get(identifier), reading));
    }
  }
  return [...byKey].map(([key, { text, places, parts, readings }]): Found => ({ key, text, places, parts, candidates: [...readings.values()].sort(byDefault).map(candidateOf) }));
}

const byRank = (a: Found, b: Found): number => rank(a) - rank(b) || byPlace(a.places[0], b.places[0]);

/**
 * The rows once the user's merges are applied, and those whose every place a merge took in, which
 * stay rows while other places of their value are left (docs/designs/phased-workbench.md, section
 * 3); and the spans as found, those a merge took in among them.
 */
function rowsOf(input: ResolverInput): { readonly rows: readonly Found[]; readonly spans: readonly Span[] } {
  const spans = spansOf(input);
  const rows = foundOf(mergedSpans(spans, input));
  const left = new Set(rows.map(({ key }) => key));
  const taken = foundOf(spans).flatMap((row): Found[] => (left.has(row.key) ? [] : [{ ...row, taken: true }]));
  return { rows: [...rows, ...taken].sort(byRank), spans };
}

/** Each page's characters with their normalised view, as the edges need it. */
const edgePages =
  (pages: PageChars) =>
  (page: PageIndex): EdgePage | undefined => {
    const chars = pages.get(page);
    return chars && edgePage(chars);
  };

/** What `place` marks with `moves` applied, and the key of the value it then reads as. */
function spanAt(key: string, place: FindingPlace, moves: readonly EdgeMove[], pageOf: ReturnType<typeof edgePages>): { readonly span: FindingPlace; readonly value: string } {
  const page = moves.length === 0 ? undefined : pageOf(place.page);
  if (page === undefined) return { span: place, value: key };
  const span = spanOf(page, place, moves);
  return { span, value: span === place ? key : keyOf(page.chars.slice(span.start, span.end).join("")) };
}

/** One of a row's places, found or more: as it stood before the row's moves reached it, and the span it marks, each with the key it reads as. */
interface Standing {
  readonly place: KeyedPlace;
  readonly span: KeyedPlace;
  /** What the row's moved places read as before it joined, for a place where only what one reads as since stands. */
  readonly joinedFrom?: ReadonlySet<string>;
}

/** Every place where the value `key` stands in the text. */
const standingAt = (others: KeyPlaces, key: string): Standing[] =>
  [...others(key)].flatMap(({ page, start, end }) => {
    if (!isPageIndex(page)) return [];
    const place = { page, start, end, key };
    return [{ place, span: place }];
  });

/** One of the row's places as a move leaves it: whether the move changed it, and the key it read as before. */
interface Stepped extends Standing {
  readonly isMoved: boolean;
  readonly was: string;
}

/** `standing` once `move` was made: moved where the move fits. */
function steppedBy(standing: Standing, move: EdgeMove, pageOf: ReturnType<typeof edgePages>): Stepped {
  const was = standing.span.key;
  const { span, value } = spanAt(was, standing.span, [move], pageOf);
  return span === standing.span ? { ...standing, isMoved: false, was } : { ...standing, span: { ...span, key: value }, isMoved: true, was };
}

const pageOfSpan = ({ span }: Standing): PageIndex => span.page;

const holds = (outer: FindingPlace, inner: FindingPlace): boolean => outer.start <= inner.start && inner.end <= outer.end;

/** Where a row's value stands: the places found, and every other place in the text. */
interface Stands {
  readonly found: readonly Standing[];
  readonly others: readonly Standing[];
}

/**
 * `steps` with each place a move did not fit that can still read as what it made of another: one
 * that lies inside it, as after an edge was taken too far and back, or one that read as the value
 * the move was made on, as without its full stop. `fresh`: where what the move made stands,
 * besides the places it moved; each goes to one place.
 */
function followed(steps: readonly Stepped[], fresh: readonly Standing[]): Stepped[] {
  const before = new Set(steps.flatMap(({ isMoved, was }) => (isMoved ? [was] : [])));
  const freshOn = Map.groupBy(fresh, pageOfSpan);
  const given = new Set<Standing>();
  return steps.map((each) => {
    const as = each.isMoved ? undefined : freshOn.get(each.span.page)?.find((one) => !given.has(one) && (holds(one.span, each.span) || (before.has(each.was) && holds(each.span, one.span))));
    if (as === undefined) return each;
    given.add(as);
    return { ...each, span: as.span, isMoved: true };
  });
}

/**
 * `stands` once `move` was made: at every place where it fits, and at one that can follow it
 * (`followed`). Any other place keeps its span, so no move at one place leaves another readable.
 * What the moved places read as stands at other places too, which join, and so does a place the move
 * left where a value of the row still stands. One of those goes again once a place reads as found, or
 * as it did before that one joined, unless an edge of it moved or a place of the row still reads as it.
 */
function movedBy({ found, others }: Stands, move: EdgeMove, key: string, search: KeyPlaces, pageOf: ReturnType<typeof edgePages>): Stands {
  const first = [...found, ...others].map((each) => steppedBy(each, move, pageOf));
  const moved = first.filter(({ isMoved }) => isMoved);
  const movedOn = Map.groupBy(moved, pageOfSpan);
  const now = new Set(moved.map(({ span }) => span.key));
  const fresh = [...now].flatMap((value) => standingAt(search, value)).filter(({ span }) => !movedOn.get(span.page)?.some((each) => overlaps(each.span, span)));
  const steps = followed(first, fresh);
  const foundNow = steps.slice(0, found.length);
  const othersNow = steps.slice(found.length);
  const isBack = (joinedFrom: ReadonlySet<string> | undefined) => joinedFrom !== undefined && (now.has(key) || !now.isDisjointFrom(joinedFrom));
  const stays = ({ isMoved, joinedFrom, place, span }: Stepped) => isMoved || !isBack(joinedFrom) || place.start !== span.start || place.end !== span.end;
  const reads = new Set([...foundNow, ...othersNow.filter(stays)].map(({ span }) => span.key));
  const kept = othersNow.filter((each) => stays(each) || reads.has(each.span.key));
  const held = Map.groupBy([...foundNow, ...kept], pageOfSpan);
  const joinedFrom = new Set(moved.map(({ was }) => was));
  const left = [...reads].flatMap((value) => (now.has(value) ? [] : standingAt(search, value))).filter(({ span }) => movedOn.has(span.page));
  const joining = [...fresh, ...left].filter(({ span }) => !held.get(span.page)?.some((each) => overlaps(each.span, span))).map((each) => ({ ...each, joinedFrom }));
  return { found: foundNow, others: [...kept, ...joining] };
}

/** A row's moves already applied, by the text's search and then the row: a review resolves its findings again at every change, each mostly one more move. */
const walked = new WeakMap<KeyPlaces, Map<string, { readonly places: string; readonly moves: readonly EdgeMove[]; readonly stands: Stands }>>();

const isSameMove = (a: EdgeMove, b: EdgeMove | undefined): boolean => b !== undefined && a.edge === b.edge && ("adds" in a ? "adds" in b && a.adds === b.adds : "removes" in b && a.removes === b.removes);

/** Where the value of `found` stands with `moves` applied, in the order they were made. */
function standsOf({ key, places }: Found, moves: readonly EdgeMove[], search: KeyPlaces, pageOf: ReturnType<typeof edgePages>): Stands {
  const rows = walked.get(search) ?? new Map<string, never>();
  walked.set(search, rows);
  const at = places.map(({ page, start, end }) => `${page}:${start}:${end}`).join();
  const known = rows.get(key);
  const isPrefix = known?.places === at && known.moves.length <= moves.length && known.moves.every((move, index) => isSameMove(move, moves[index]));
  let stands: Stands;
  if (known !== undefined && isPrefix) stands = moves.slice(known.moves.length).reduce<Stands>((so, move) => movedBy(so, move, key, search, pageOf), known.stands);
  else {
    const found = places.map((place): Standing => ({ place: { ...place, key }, span: { ...place, key } }));
    const foundOn = Map.groupBy(places, ({ page }) => page);
    const others = standingAt(search, key).filter(({ span }) => !foundOn.get(span.page)?.some((each) => overlaps(each, span)));
    stands = moves.reduce<Stands>((so, move) => movedBy(so, move, key, search, pageOf), { found, others });
  }
  rows.set(key, { places: at, moves, stands });
  return stands;
}

/** One found place of a row with the user's moves applied: the place as found, the span it marks, the key that span reads as, and what a merge took in there. */
interface Placed {
  readonly place: FindingPlace;
  readonly span: FindingPlace;
  readonly value: string;
  readonly parts: readonly KeyedPlace[];
}

/** A row with its moves applied, in the order they were made: its found places, and where else its value stands. */
interface PlacedRow {
  readonly found: Found;
  readonly placed: readonly Placed[];
  readonly standing: readonly Standing[];
}

function placedOf(found: Found, moves: readonly EdgeMove[], search: KeyPlaces, pageOf: ReturnType<typeof edgePages>): PlacedRow {
  const stands = standsOf(found, moves, search, pageOf);
  return { found, placed: found.places.flatMap((place, at) => stands.found.slice(at, at + 1).map(({ span }) => ({ place, span: { page: span.page, start: span.start, end: span.end }, value: span.key, parts: found.parts[at] ?? [] }))), standing: stands.others };
}

/** What keeps a place off a row: the marks by value and by type, the visible places by value, and the places rows have, by the key each reads as there. */
interface Covers {
  readonly marked: Marked;
  readonly typed: Typed;
  readonly visible: Marked;
  /** Each row's more places join it as the row is made, so of two rows of one value the first lists them. */
  readonly claimed: Map<string, Claim[]>;
}

/** A place a row has, and the key of that row. */
interface Claim {
  readonly place: FindingPlace;
  readonly by: string;
}

function claim(claimed: Covers["claimed"], key: string, place: FindingPlace, by: string) {
  const places = claimed.get(key) ?? [];
  claimed.set(key, places);
  places.push({ place, by });
}

/** Whether the user removed `place` of a row with `change`, with the row that listed it. */
const isRemoved = (change: FindingChange | undefined, place: FindingPlace): boolean => change?.removed?.some((each) => overlaps(each, place)) ?? false;

/** Where the rows' places stand, but for those the user removed, by the key each reads as there: as found, also where a merge took it in, or where a moved edge left it, under its span's. */
function claimedBy(spans: readonly Span[], rows: readonly { readonly found: Found; readonly placed: readonly Placed[] }[], { changes }: Pick<ResolverInput, "changes">): Covers["claimed"] {
  const claimed: Covers["claimed"] = new Map();
  const moved = new Set<FindingPlace>();
  for (const { found, placed } of rows) {
    for (const { place, span, value } of placed) {
      if (value !== found.key) moved.add(place);
      if (!isRemoved(changes.get(found.key), place)) claim(claimed, value, span, found.key);
    }
  }
  for (const { key, place } of spans) if (!moved.has(place) && !isRemoved(changes.get(key), place)) claim(claimed, key, place, key);
  return claimed;
}

/** Whether a row can't have `standing` as one of its more places, by what it reads as now: another row has it, or this one, `key`, already, the user left it visible, or a mark hides the whole of it. */
function isTaken({ span }: Standing, key: string, foundAs: MarkType, chars: readonly string[] | undefined, { claimed, visible, marked, typed }: Covers): boolean {
  const hidden = (mark: FindingPlace) => hides(mark, span, chars);
  // Of a value that repeats, two places of one row can run into each other: each hides its own letters.
  const isClaimed = ({ place, by }: Claim) => overlaps(place, span) && (by !== key || holds(place, span));
  if (claimed.get(span.key)?.some(isClaimed) || isMarked(visible, span.key, span, () => true)) return true;
  return isMarked(marked, span.key, span, hidden) || isInsideType(typed, foundAs, span, hidden);
}

/**
 * A row's more places (docs/designs/phased-workbench.md, section 3): where its value stands in the
 * text (`all`), but for a place any row has for that value, one a mark of it hides, one the
 * user left visible for it, one removed from the row, one lying wholly inside a text mark of the
 * type the row was found as that hides it, and one of its own a merge took in. In page order.
 */
function moreOf(all: readonly Standing[], key: string, foundAs: MarkType, change: FindingChange | undefined, { pages }: ResolverInput, covers: Covers): Standing[] {
  const more: Standing[] = [];
  for (const standing of all) {
    const { place, span } = standing;
    if (isRemoved(change, place) || isRemoved(change, span) || isTaken(standing, key, foundAs, pages.get(place.page), covers)) continue;
    more.push(standing);
    claim(covers.claimed, span.key, span, key);
  }
  return more.sort((a, b) => byPlace(a.place, b.place));
}

/**
 * Step 4: a row with the user's changes: its type, its ticks, and at each place the span its moves
 * reach there. A place where its value, or its span's own value, is already marked is left out,
 * and so is one the user left visible for its value, and one lying wholly inside a text mark of
 * the type it was found as; but only where that mark hides the whole span, or what the user
 * widened the value over would stay visible with nothing said. Then its more places. A place
 * the user removed is left out until the next run. Every place that is left starts ticked unless the value was rejected or the
 * user unticked the row; one that overlaps
 * a place the user unticked is unticked. The row is undefined when no place is left
 * (docs/designs/phased-workbench.md, section 3).
 */
function findingOf({ found, placed, standing }: PlacedRow, input: ResolverInput, rejected: ReadonlySet<string>, covers: Covers): Finding | undefined {
  const change = input.changes.get(found.key);
  // Judged by the type it was found as, so that retyping a row never hides it.
  const foundAs = found.candidates[0]?.identifier ?? "other";
  const type = change?.type ?? foundAs;
  const kept = placed.filter(({ place, span, value }) => {
    if (found.taken === true || isRemoved(change, place)) return false;
    const hidden = (mark: FindingPlace) => hides(mark, span, input.pages.get(place.page));
    if (isMarked(covers.visible, found.key, place, () => true) || isMarked(covers.visible, value, span, () => true)) return false;
    return !(isMarked(covers.marked, found.key, place, hidden) || isMarked(covers.marked, value, span, hidden) || isInsideType(covers.typed, foundAs, place, hidden));
  });
  const more = moreOf(standing, found.key, foundAs, change, input, covers);
  if (kept.length === 0 && more.length === 0) return undefined;
  const ticked = change?.ticked ?? !rejected.has(found.key);
  const unticked = change?.unticked ?? [];
  const tickOf = (...at: readonly FindingPlace[]) => ticked && !unticked.some((each) => at.some((place) => overlaps(each, place)));
  const ticks = kept.map(({ place, span }) => tickOf(place, span));
  const moreTicks = more.map(({ place, span }) => tickOf(place, span));
  const reasons = found.candidates.find(({ identifier }) => identifier === type)?.reasons ?? [];
  return {
    key: found.key,
    text: found.text,
    places: kept.map(({ place }) => place),
    spans: kept.map(({ span }) => span),
    reads: kept.map(({ value }) => value),
    parts: kept.map(({ parts }) => parts),
    candidates: found.candidates,
    type,
    reasons,
    ...(change?.reach === "here" && { reach: "here" as const }),
    ticked: [...ticks, ...moreTicks].some(Boolean),
    ticks,
    more: more.map(({ place }) => place),
    moreSpans: more.map(({ span }) => span),
    moreTicks,
  };
}

const foundAsOf = ({ candidates: [best] }: Finding): MarkType => best?.identifier ?? "other";

/** `finding` with only those of its places that `isKept`; undefined when none is. */
function withPlaces(finding: Finding, isKept: (span: FindingPlace) => boolean): Finding | undefined {
  const { places, spans, more, moreSpans, ticks, moreTicks } = finding;
  if ([...spans, ...moreSpans].every(isKept)) return finding;
  const kept = <T>(list: readonly T[], at: readonly FindingPlace[]) => list.filter((_, index) => at[index] !== undefined && isKept(at[index]));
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

/**
 * The findings without each place that lies wholly inside a longer ticked place of another one found
 * as the same type, which hides it: "SHAJI" where "SHAJI P." stands (docs/designs/
 * phased-workbench.md, section 3). Once the longer one is unticked the shorter is listed there again.
 */
function withoutInner(findings: readonly Finding[]): Finding[] {
  const spans = new Map<MarkType, Map<PageIndex, FindingPlace[]>>();
  for (const finding of agreed(findings)) {
    const pages = spans.get(foundAsOf(finding)) ?? new Map<PageIndex, FindingPlace[]>();
    spans.set(foundAsOf(finding), pages);
    for (const { span, ticked } of everyPlace(finding)) {
      if (!ticked) continue;
      const onPage = pages.get(span.page) ?? [];
      pages.set(span.page, onPage);
      onPage.push(span);
    }
  }
  const isInner = (type: MarkType, { page, start, end }: FindingPlace) =>
    spans.get(type)?.get(page)?.some((other) => other.start <= start && end <= other.end && other.end - other.start > end - start) ?? false;
  return findings.flatMap((finding) => withPlaces(finding, (span) => !isInner(foundAsOf(finding), span)) ?? []);
}

/** The findings of `input`, in an order no change of the user's alters. */
export function resolve(input: ResolverInput): Finding[] {
  const rejected = new Set(input.rejected);
  const pageOf = edgePages(input.pages);
  const { rows, spans } = rowsOf(input);
  const search: KeyPlaces = input.others ?? (() => []);
  const placed = rows.map((found) => placedOf(found, input.changes.get(found.key)?.moves ?? [], search, pageOf));
  const covers: Covers = {
    marked: marksBy(input.marks, markKey),
    typed: marksBy(input.marks, ({ type }) => type),
    visible: marksBy(input.visible ?? [], markKey),
    claimed: claimedBy(spans, placed, input),
  };
  const findings = placed.flatMap((row) => findingOf(row, input, rejected, covers) ?? []);
  return input.withInner === true ? findings : withoutInner(findings);
}
