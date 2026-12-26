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
  /** What confirming marks at each place, in the order of `places`: the place as found with the row's moves applied there. */
  readonly spans: readonly FindingPlace[];
  /** The default first. */
  readonly candidates: readonly Candidate[];
  /** What its marks are typed as: the default candidate's identifier, or the type the user picked, which need not be a candidate. */
  readonly type: MarkType;
  /** The evidence for `type`; empty when it is no candidate. */
  readonly reasons: readonly Evidence[];
  /** Whether any place of it, found or more, is ticked. */
  readonly ticked: boolean;
  /** Each found place's tick, in the order of `places`. */
  readonly ticks: readonly boolean[];
  /**
   * For each found place, in the order of `places`, the places as found of the findings a merge
   * took in there; empty where no merge made it. An unticked merge settles as these parts.
   */
  readonly parts: readonly (readonly FindingPlace[])[];
  /**
   * Its "more places": every other place where its value, as its places read now, stands in the
   * document, by the rules of spreading, and that no row found, no mark of that value hides, the
   * user left visible for it, or a merge took in (docs/designs/phased-workbench.md, section 3).
   * In page order.
   */
  readonly more: readonly FindingPlace[];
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
  /** In the order they were made. */
  readonly moves?: readonly EdgeMove[];
  /** The merges that make this value, in the order they were made. */
  readonly joins?: readonly Join[];
  /**
   * Read and kept from slice 2 of docs/designs/phased-workbench.md; nothing fills it yet: the row
   * reaches only here.
   */
  readonly reach?: "here";
  /**
   * Filled from slice 4: the places unticked, found or more, each as found or as it stands, and
   * compared by overlap, so a place stays unticked whichever line later lists it.
   */
  readonly unticked?: readonly FindingPlace[];
  /** Read and kept; nothing fills it, since `unticked` lists each more place (slice 4). */
  readonly more?: false;
}

/** One place of a finding: as the engine names it, a found one as found; what is hidden there while it is ticked; and its tick. */
export interface TickedPlace {
  readonly place: FindingPlace;
  readonly span: FindingPlace;
  readonly ticked: boolean;
}

/** Every place of a finding: those Auto found, in the order of `places`, then its more places. */
export const everyPlace = ({ places, spans, ticks, more, moreTicks }: Finding): TickedPlace[] => [
  ...places.map((place, at) => ({ place, span: spans[at] ?? place, ticked: ticks[at] === true })),
  ...more.map((place, at) => ({ place, span: place, ticked: moreTicks[at] === true })),
];

/** Whether every place of a finding has the tick `ticked`. */
export const isAll = (finding: Finding, ticked: boolean): boolean => everyPlace(finding).every((each) => each.ticked === ticked);

/** Whether the user unticked "more places" of a finding that has a ticked place: a place that joins it later joins unticked too. */
export const moreOff = ({ ticked, more, moreTicks }: Finding): boolean => ticked && more.length > 0 && !moreTicks.some(Boolean);

/** Whether `a` and `b` share a character of one page. */
export const overlaps = (a: FindingPlace, b: FindingPlace): boolean => a.page === b.page && a.start < b.end && b.start < a.end;
