// The stored formats of a document's findings review and of its last run, kept in the reader
// folder (docs/designs/auto-mode.md, Technical Plan, section 5). Each carries its own format name
// and version, and is checked whole when read.
import { packOrder, runEndings, type RunRecord } from "../../model/detection";
import { detectionErrorCodes } from "../../model/errors";
import { isMarkType } from "../../model/markTypes";
import { droppedReasons, edges, type DroppedReason, type EdgeMove, type FindingChange, type FindingPlace, type Hit, type Join, type KeyedPlace } from "../../model/findings";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import { isName, isOffset, isRecord, isText, parseAll } from "../../model/guards";
import { parseHit } from "../../detect-protocol/parse";
import { oneOf, parseProfile, versioned } from "./project";

const HITS_FORMAT = "redactorator-hits";
const STATE_FORMAT = "redactorator-findings-state";
const RUN_FORMAT = "redactorator-run";
const HITS_VERSION = 1;
const STATE_VERSION = 1;
const RUN_VERSION = 1;

/** A run's hits, which never change: the run's id, the pages it did not search, and every hit. They hold the found values' text. */
export interface StoredHits {
  readonly run: string;
  readonly notSearched: readonly PageIndex[];
  readonly hits: readonly Hit[];
}

/**
 * A findings review's state: open on the run `run`, with the user's changes by finding key; or
 * dropped, with the notice that says why.
 */
export type FindingsState =
  | { readonly kind: "open"; readonly run: string; readonly changes: ReadonlyMap<string, FindingChange> }
  | { readonly kind: "dropped"; readonly reason: DroppedReason };

export const parsePages = (value: unknown) => parseAll(value, (each) => (isPageIndex(each) ? each : undefined));

export const hitsJson = (stored: StoredHits): string => JSON.stringify({ format: HITS_FORMAT, version: HITS_VERSION, ...stored });

export function parseHits(text: string): StoredHits | undefined {
  const stored = versioned(text, HITS_FORMAT, HITS_VERSION);
  if (typeof stored === "string") return undefined;
  const { run } = stored.data;
  const notSearched = parsePages(stored.data.notSearched);
  const hits = parseAll(stored.data.hits, parseHit);
  return isName(run) && notSearched && hits ? { run, notSearched, hits } : undefined;
}

export const stateJson = (state: FindingsState): string =>
  JSON.stringify({ format: STATE_FORMAT, version: STATE_VERSION, ...state, ...(state.kind === "open" && { changes: Object.fromEntries(state.changes) }) });

function parseMove(value: unknown): EdgeMove | undefined {
  if (!isRecord(value)) return undefined;
  const edge = oneOf(edges, value.edge);
  const { adds, removes } = value;
  if (edge === undefined || (adds === undefined) === (removes === undefined)) return undefined;
  if (adds !== undefined) return isText(adds) && adds !== "" ? { edge, adds } : undefined;
  return isText(removes) && removes !== "" ? { edge, removes } : undefined;
}

function parseJoin(value: unknown): Join | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const [first, last]: unknown[] = value;
  return isText(first) && first !== "" && isText(last) && last !== "" ? [first, last] : undefined;
}

/** A change's list `value` read with `parse`: none when absent, undefined when it holds anything but such a list. */
function parseList<T>(value: unknown, parse: (each: unknown) => T | undefined): { readonly list?: T[] } | undefined {
  if (value === undefined) return {};
  const list = parseAll(value, parse);
  return list && { list };
}

/** A change's tick and type, each when given; undefined when either is not what it should be. */
function parseChoices(ticked: unknown, type: unknown): Pick<FindingChange, "ticked" | "type"> | undefined {
  if (ticked !== undefined && typeof ticked !== "boolean") return undefined;
  if (type !== undefined && !(isText(type) && isMarkType(type))) return undefined;
  return { ...(ticked !== undefined && { ticked }), ...(type !== undefined && { type }) };
}

/** A found value's place on its page, or undefined when it is not one. */
export function parsePlace(value: unknown): FindingPlace | undefined {
  if (!isRecord(value)) return undefined;
  const { page, start, end } = value;
  return isPageIndex(page) && isOffset(start) && isOffset(end) && start < end ? { page, start, end } : undefined;
}

function parseKeyedPlace(value: unknown): KeyedPlace | undefined {
  const place = parsePlace(value);
  return place !== undefined && isRecord(value) && isText(value.key) ? { ...place, key: value.key } : undefined;
}

/** A change's reach, places unticked, places removed and "more places", of which the two lists are filled; undefined when one is not what it should be. */
function parsePlaces({ reach, unticked, removed, gone, more }: Record<string, unknown>): Pick<FindingChange, "reach" | "unticked" | "removed" | "gone" | "more"> | undefined {
  const places = parseList(unticked, parsePlace);
  const taken = parseList(removed, parseKeyedPlace);
  if (places === undefined || taken === undefined || (gone !== undefined && gone !== true) || (reach !== undefined && reach !== "here") || (more !== undefined && more !== false)) return undefined;
  return { ...(reach === "here" && { reach }), ...(places.list && { unticked: places.list }), ...(taken.list && { removed: taken.list }), ...(gone === true && { gone }), ...(more === false && { more }) };
}

// A change as an older build wrote it, with `candidate` or `edge`, makes the whole file one this build cannot read.
function parseChange(value: unknown): FindingChange | undefined {
  if (!isRecord(value) || value.candidate !== undefined || value.edge !== undefined) return undefined;
  const choices = parseChoices(value.ticked, value.type);
  const moves = parseList(value.moves, parseMove);
  const joins = parseList(value.joins, parseJoin);
  const places = parsePlaces(value);
  if (choices === undefined || moves === undefined || joins === undefined || places === undefined) return undefined;
  return { ...choices, ...(moves.list && { moves: moves.list }), ...(joins.list && { joins: joins.list }), ...places };
}

function parseChanges(value: unknown): ReadonlyMap<string, FindingChange> | undefined {
  if (!isRecord(value)) return undefined;
  const changes = new Map<string, FindingChange>();
  for (const [key, each] of Object.entries(value)) {
    const change = parseChange(each);
    if (change === undefined) return undefined;
    changes.set(key, change);
  }
  return changes;
}

export function parseState(text: string): FindingsState | undefined {
  const stored = versioned(text, STATE_FORMAT, STATE_VERSION);
  if (typeof stored === "string") return undefined;
  const { kind, run } = stored.data;
  if (kind === "dropped") {
    const reason = oneOf(droppedReasons, stored.data.reason);
    return reason && { kind, reason };
  }
  const changes = parseChanges(stored.data.changes);
  return kind === "open" && isName(run) && changes ? { kind, run, changes } : undefined;
}

export const runJson = (record: RunRecord): string => JSON.stringify({ format: RUN_FORMAT, version: RUN_VERSION, ...record });

function parsePack(value: unknown): RunRecord["packs"][number] | undefined {
  if (!isRecord(value)) return undefined;
  const id = oneOf(packOrder, value.id);
  return id !== undefined && isText(value.version) ? { id, version: value.version } : undefined;
}

export function parseCounts(value: unknown): RunRecord["hitsPerRule"] | undefined {
  if (!isRecord(value)) return undefined;
  const counts: Record<string, number> = {};
  for (const [rule, count] of Object.entries(value)) {
    if (!isOffset(count)) return undefined;
    counts[rule] = count;
  }
  return counts;
}

export function parseRun(text: string): RunRecord | undefined {
  const stored = versioned(text, RUN_FORMAT, RUN_VERSION);
  if (typeof stored === "string") return undefined;
  const { data } = stored;
  const { run, pages, errors } = data;
  const ended = oneOf(runEndings, data.ended);
  const code = data.code === undefined ? undefined : oneOf(detectionErrorCodes, data.code);
  const profile = parseProfile(data.profile);
  const packs = parseAll(data.packs, parsePack);
  const notSearched = parsePages(data.notSearched);
  const hitsPerRule = parseCounts(data.hitsPerRule);
  if (!isName(run) || !ended || (data.code !== undefined && !code) || !profile || !packs || !isOffset(pages) || !notSearched || !hitsPerRule || !isOffset(errors)) return undefined;
  return { run, ended, ...(code !== undefined && { code }), profile, packs, pages, notSearched, hitsPerRule, errors };
}
