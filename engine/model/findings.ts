// What Auto mode finds in a document and offers the user: hits, the evidence for each, and the
// findings the resolver makes of them (docs/designs/auto-mode.md, Technical Plan, section 3).
import { isPageIndex, type PageIndex } from "./geometry";
import { isName, isOffset, isRecord, isText, parseAll } from "./guards";
import type { MarkType } from "./markTypes";

/**
 * Why a findings review was dropped, with a notice left in its place: a reader change, the
 * document's text changed, or a model stage was cut off before it read a page
 * (docs/designs/model-stage.md, Detailed Implementation Plan, P3).
 */
export const droppedReasons = ["reader-changed", "text-changed", "interrupted"] as const;
export type DroppedReason = (typeof droppedReasons)[number];

/** `checked` is the strongest, `format` the weakest. */
export const evidenceLevels = ["checked", "labelled", "format"] as const;
export type EvidenceLevel = (typeof evidenceLevels)[number];

/** The kinds of evidence that carry nothing but their level. */
const plainEvidenceKinds = ["checksum", "format", "model"] as const;

/**
 * Why a value was found. A label, a list and a companion carry the rule's own words, so the panel
 * can name them; never text read from the page.
 */
export type Evidence =
  | { readonly kind: (typeof plainEvidenceKinds)[number]; readonly level: EvidenceLevel }
  /**
   * `label`: the rule's label that matched, as the pack writes it. `distance`, the characters
   * between it and the value, is there when the label names the value: the nearest naming label
   * decides the default candidate. It is absent when a value of the same identifier lies between them, or
   * when the label is also that of a rule this one gives way to.
   */
  | { readonly kind: "label"; readonly level: EvidenceLevel; readonly label: string; readonly distance?: number }
  /** `list`: the list's name for the user, such as "Indian bank code". */
  | { readonly kind: "list"; readonly level: EvidenceLevel; readonly list: string }
  /** `companion`: the identifier of the value found beside this one. */
  | { readonly kind: "companion"; readonly level: EvidenceLevel; readonly companion: MarkType };

/** One match by one recognizer: `start` and `end` index the page's `chars` for the value only, and `text` is what `rangeText` reads there. */
export interface Hit {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly identifier: MarkType;
  readonly evidence: readonly Evidence[];
  readonly rule: string;
  readonly recognizer: string;
}

function parseEvidence(value: unknown): Evidence | undefined {
  if (!isRecord(value)) return undefined;
  const level = evidenceLevels.find((known) => known === value.level);
  if (level === undefined) return undefined;
  const { kind, label, distance, list, companion } = value;
  if (kind === "label") return isName(label) && (distance === undefined || isOffset(distance)) ? { kind, level, label, ...(distance !== undefined && { distance }) } : undefined;
  if (kind === "list") return isName(list) ? { kind, level, list } : undefined;
  if (kind === "companion") return isName(companion) ? { kind, level, companion } : undefined;
  const plain = plainEvidenceKinds.find((known) => known === kind);
  return plain && { kind: plain, level };
}

export function parseHit(value: unknown): Hit | undefined {
  if (!isRecord(value)) return undefined;
  const { page, start, end, text, identifier, rule, recognizer } = value;
  const evidence = parseAll(value.evidence, parseEvidence);
  return isPageIndex(page) && isOffset(start) && isOffset(end) && start < end && isText(text) && isName(identifier) && evidence && isName(rule) && isName(recognizer)
    ? { page, start, end, text, identifier, evidence, rule, recognizer }
    : undefined;
}

export interface FindingPlace {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
}

/** A place, and the key of the value it reads as there. */
export interface KeyedPlace extends FindingPlace {
  readonly key: string;
}

/** One identifier for a finding's span. */
export interface Candidate {
  readonly identifier: MarkType;
  readonly level: EvidenceLevel;
  readonly reasons: readonly Evidence[];
}

/** One value in one document, with all its places: one row of a findings review. Made by the resolver, never stored. */
export interface Finding {
  /** The key of the value as found. */
  readonly key: string;
  /** The value as found at its first place: the row's title, which no change of the user's alters. */
  readonly text: string;
  readonly places: readonly FindingPlace[];
  /** What is marked at each place while it is ticked, in the order of `places`: the place as found with the row's moves applied there. */
  readonly spans: readonly FindingPlace[];
  /** The key of the value each of `spans` reads as. */
  readonly reads: readonly string[];
  /** The default first. */
  readonly candidates: readonly Candidate[];
  /** What its marks are typed as: the type the document has it in or the user picked, else the one another document hides it with, neither of which need be a candidate, else the default candidate's identifier. */
  readonly type: MarkType;
  /** Set where `type` is the one another document hides the value with. */
  readonly typeFrom?: "project";
  /** The evidence for `type`; empty when it is no candidate. */
  readonly reasons: readonly Evidence[];
  /** Set while its row reaches only here: once it settles its value is not spread. */
  readonly reach?: "here";
  /** Whether any place of it, found or more, is ticked. */
  readonly ticked: boolean;
  /** Each found place's tick, in the order of `places`. */
  readonly ticks: readonly boolean[];
  /**
   * For each found place, in the order of `places`, the places as found of the findings a merge
   * took in there; empty where no merge made it. An unticked merge settles as these parts.
   */
  readonly parts: readonly (readonly KeyedPlace[])[];
  /**
   * Its "more places": every other place where its value, as found and as its places read now, stands
   * in the document, by the rules of spreading, and that no row found, no mark of that value hides,
   * the user left visible for it, or a merge took in (docs/designs/phased-workbench.md, section 3).
   * Each as it stood before the row's moves reached it. In page order.
   */
  readonly more: readonly KeyedPlace[];
  /** What is marked at each more place while it is ticked, in the order of `more`: the place with the row's moves applied there. */
  readonly moreSpans: readonly KeyedPlace[];
  /** Each more place's tick, in the order of `more`. */
  readonly moreTicks: readonly boolean[];
}

export const edges = ["start", "end"] as const;
export type Edge = (typeof edges)[number];

/**
 * One change of one edge at one place, as `normalise` reads the text it moved over. It applies
 * at every place where that text lies just beyond the edge (adds) or just inside it (removes)
 * (docs/designs/auto-mode-polish.md, "Piece 1: the model of an edge move").
 */
export type EdgeMove = { readonly edge: Edge; readonly adds: string } | { readonly edge: Edge; readonly removes: string };

/**
 * A merge that made the value it is stored under: the keys of the findings that begin and end it.
 * It applies wherever a place of the first and a later place of the last, on one page, span text
 * that reads as that value (docs/designs/merge-findings.md).
 */
export type Join = readonly [first: string, last: string];

/** What the user changed in an open findings review, by finding key. */
export interface FindingChange {
  readonly ticked?: boolean;
  readonly type?: MarkType;
  /** An earlier build's, in the order they were made: read, and settled as the review opens (docs/designs/phased-workbench.md, section 6). */
  readonly moves?: readonly EdgeMove[];
  /** An earlier build's merges that make this value, as `moves`. */
  readonly joins?: readonly Join[];
  /** Filled from slice 6 of docs/designs/phased-workbench.md: the row reaches only here, its Spread switched off. */
  readonly reach?: "here";
  /**
   * Filled from slice 4: the places unticked, found or more, each as found or as it stands, and
   * compared by overlap, so a place stays unticked whichever line later lists it.
   */
  readonly unticked?: readonly FindingPlace[];
  /**
   * The places taken out of the review with a row the user removed, found or more, each with the key
   * of the value removed there: they are not offered again before the next run
   * (docs/designs/phased-workbench.md, section 3, rule 7).
   */
  readonly removed?: readonly KeyedPlace[];
  /** Set with `removed` by a build of slice 7 or later: the whole value is out of the review, also where a run finds it only later. */
  readonly gone?: true;
  /** Read and kept; nothing fills it, since `unticked` lists each more place (slice 4). */
  readonly more?: false;
}

/** One place of a finding: as the engine names it, before any edge of it moved; what is hidden there while it is ticked, with the key it reads as; and its tick. */
export interface TickedPlace {
  readonly place: FindingPlace;
  readonly span: KeyedPlace;
  readonly ticked: boolean;
}

/** Every place of a finding: those Auto found, in the order of `places`, then its more places. */
export const everyPlace = ({ key, places, spans, reads, ticks, more, moreSpans, moreTicks }: Finding): TickedPlace[] => [
  ...places.map((place, at) => ({ place, span: { ...(spans[at] ?? place), key: reads[at] ?? key }, ticked: ticks[at] === true })),
  ...more.map((from, at) => ({ place: { page: from.page, start: from.start, end: from.end }, span: moreSpans[at] ?? from, ticked: moreTicks[at] === true })),
];

/** The rows that a review stored by an earlier build moved the edges of or merged: they settle as it opens. */
export const legacyRows = (changes: ReadonlyMap<string, FindingChange>): string[] => [...changes].flatMap(([key, { moves = [], joins = [] }]) => (moves.length + joins.length > 0 ? [key] : []));

/** Whether every place of a finding has the tick `ticked`. */
export const isAll = (finding: Finding, ticked: boolean): boolean => everyPlace(finding).every((each) => each.ticked === ticked);

/** Whether the user unticked "more places" of a finding that has a ticked place: a place that joins it later joins unticked too. */
export const moreOff = ({ ticked, more, moreTicks }: Finding): boolean => ticked && more.length > 0 && !moreTicks.some(Boolean);

/** Whether `a` and `b` share a character of one page. */
export const overlaps = (a: FindingPlace, b: FindingPlace): boolean => a.page === b.page && a.start < b.end && b.start < a.end;

/** Whether two places read as one value and share a character: hiding the one hides that value at the other. */
const isOneValue = (a: KeyedPlace, b: KeyedPlace): boolean => a.key === b.key && overlaps(a, b);

/** What the place numbered `at` of `finding`, among `everyPlace`, leaves visible while it is unticked: the place as found, or the parts of its merge, and what it reads as now. */
function leftBy(finding: Finding, at: number, { place, span }: TickedPlace): readonly KeyedPlace[] {
  const parts = finding.parts[at] ?? [];
  const key = finding.more[at - finding.places.length]?.key ?? finding.key;
  return [...(parts.length > 0 ? parts : [{ ...place, key }]), span];
}

/** The unticked places of `finding` that keep one of `places` visible, as its own `place`s: rows that a moved edge made read as one value there. */
export const keepingVisible = (finding: Finding, places: readonly KeyedPlace[]): readonly FindingPlace[] =>
  everyPlace(finding).flatMap((each, at) => (!each.ticked && leftBy(finding, at, each).some((left) => places.some((place) => isOneValue(left, place))) ? [each.place] : []));

/**
 * The rows of a document's findings reviews, of every stage, with one tick for each place: where a
 * moved edge makes two rows read as one value at one place and one of them is unticked there, the
 * place is left visible (`settle.ts`), so both rows show it unticked. The same array when no row changes.
 */
export function agreed(findings: readonly Finding[]): readonly Finding[] {
  const left = new Map<string, KeyedPlace[]>();
  for (const finding of findings) {
    for (const [at, each] of everyPlace(finding).entries()) {
      if (each.ticked) continue;
      for (const place of leftBy(finding, at, each)) left.set(place.key, [...(left.get(place.key) ?? []), place]);
    }
  }
  const stays = ({ span, ticked }: TickedPlace) => ticked && !left.get(span.key)?.some((place) => overlaps(place, span));
  let isSame = true;
  const rows = findings.map((finding) => {
    const places = everyPlace(finding);
    const ticks = places.map(stays);
    if (places.every(({ ticked }, at) => ticked === ticks[at])) return finding;
    isSame = false;
    return { ...finding, ticked: ticks.some(Boolean), ticks: ticks.slice(0, finding.places.length), moreTicks: ticks.slice(finding.places.length) };
  });
  return isSame ? findings : rows;
}
