// The stored formats of a document's model stage: its hits, written again after each page, and
// the record of its run (docs/designs/model-stage.md, Technical Plan, section 8, and Detailed
// Implementation Plan, P3). Its review's state uses the pattern stage's format. Each carries its
// own format name and version, and is checked whole when read.
import { runEndings, type ModelRunRecord, type PartsRead } from "../../model/detection";
import { detectionErrorCodes, type DetectionErrorCode } from "../../model/errors";
import { parseHit, type FindingPlace, type Hit } from "../../model/findings";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import { isName, isOffset, isRecord, parseAll } from "../../model/guards";
import type { Owned } from "../../model/resolver";
import { parseCounts, parsePages, parsePlace } from "./findings";
import { oneOf, versioned } from "./project";

const MODEL_HITS_FORMAT = "redactorator-model-hits";
const MODEL_RUN_FORMAT = "redactorator-model-run";
const MODEL_HITS_VERSION = 1;
const MODEL_RUN_VERSION = 1;

/**
 * A model stage's hits, written again after each page it reads: the run's id, the spec's id, the
 * runtime's threads, the pattern stage's keys and places, the pages read so far and their hits,
 * the spans the guards dropped, and how the stage ended, once it has. They hold the found values' text.
 */
export interface ModelHits {
  readonly run: string;
  readonly specId: string;
  /** Absent while, or when, the runtime never started. */
  readonly threads?: number;
  /** The values the pattern stage found in this run: their keys and places, which the model stage leaves out. */
  readonly owned: Owned;
  readonly pages: number;
  readonly read: readonly PageIndex[];
  readonly hits: readonly Hit[];
  readonly dropped: number;
  /** Of a text not read to its end: how much of it the hits are from. */
  readonly parts?: PartsRead;
  readonly ended?: ModelRunRecord["ended"];
  readonly code?: DetectionErrorCode;
}

/** Whether an optional field is absent, or was read: `parsed` is what its parser made of `stored`. */
const absentOrRead = (stored: unknown, parsed: unknown) => stored === undefined || parsed !== undefined;

const parseCode = (value: unknown) => oneOf(detectionErrorCodes, value);
const parseEnded = (value: unknown) => oneOf(runEndings, value);
const parseThreads = (value: unknown) => (isOffset(value) && value > 0 ? value : undefined);

function parseParts(value: unknown): PartsRead | undefined {
  if (!isRecord(value)) return undefined;
  const { read, of } = value;
  return isOffset(read) && isOffset(of) && read < of ? { read, of } : undefined;
}

function parseOwned(value: unknown): Owned | undefined {
  if (!isRecord(value)) return undefined;
  const keys = parseAll(value.keys, (key) => (isName(key) ? key : undefined));
  const places = parseAll(value.places, parsePlace);
  return keys && places && { keys, places };
}

export const modelHitsJson = (stored: ModelHits): string => JSON.stringify({ format: MODEL_HITS_FORMAT, version: MODEL_HITS_VERSION, ...stored });

export function parseModelHits(text: string): ModelHits | undefined {
  const stored = versioned(text, MODEL_HITS_FORMAT, MODEL_HITS_VERSION);
  if (typeof stored === "string") return undefined;
  const { data } = stored;
  const { run, specId, pages, dropped } = data;
  const owned = parseOwned(data.owned);
  const read = parsePages(data.read);
  const hits = parseAll(data.hits, parseHit);
  const threads = parseThreads(data.threads);
  const ended = parseEnded(data.ended);
  const code = parseCode(data.code);
  const parts = parseParts(data.parts);
  // A code says why the stage ended, so it comes only with an ending.
  const optionals = absentOrRead(data.threads, threads) && absentOrRead(data.ended, ended) && absentOrRead(data.code, code) && absentOrRead(data.parts, parts) && (code === undefined || ended !== undefined);
  if (!isName(run) || !isName(specId) || !isOffset(pages) || !isOffset(dropped) || !owned || !read || !hits || !optionals) return undefined;
  return {
    run,
    specId,
    ...(threads !== undefined && { threads }),
    owned,
    pages,
    read,
    hits,
    dropped,
    ...(parts !== undefined && { parts }),
    ...(ended !== undefined && { ended }),
    ...(code !== undefined && { code }),
  };
}

export const modelRunJson = (record: ModelRunRecord): string => JSON.stringify({ format: MODEL_RUN_FORMAT, version: MODEL_RUN_VERSION, ...record });

export function parseModelRun(text: string): ModelRunRecord | undefined {
  const stored = versioned(text, MODEL_RUN_FORMAT, MODEL_RUN_VERSION);
  if (typeof stored === "string") return undefined;
  const { data } = stored;
  const { run, specId, pages, dropped } = data;
  const ended = parseEnded(data.ended);
  const code = parseCode(data.code);
  const threads = parseThreads(data.threads);
  const notRead = parsePages(data.notRead);
  const hitsPerLabel = parseCounts(data.hitsPerLabel);
  const parts = parseParts(data.parts);
  const optionals = absentOrRead(data.code, code) && absentOrRead(data.threads, threads) && absentOrRead(data.parts, parts);
  if (!isName(run) || !ended || !isName(specId) || !isOffset(pages) || !notRead || !hitsPerLabel || !isOffset(dropped) || !optionals) return undefined;
  return { run, ended, ...(code !== undefined && { code }), specId, ...(threads !== undefined && { threads }), pages, notRead, ...(parts !== undefined && { parts }), hitsPerLabel, dropped };
}

/** A model stage's hits once it has ended. */
export type EndedModel = ModelHits & Pick<ModelRunRecord, "ended">;

/**
 * The run record of the model stage `stored` holds, once it has an ending: what the stage's run
 * file keeps. It holds no text from the document: the hits are counted by label.
 */
export function modelRunOf(stored: EndedModel): ModelRunRecord {
  const { run, ended, code, specId, threads, pages, parts, dropped } = stored;
  const read = new Set<number>(stored.read);
  const notRead = Array.from({ length: pages }, (_, index) => index).filter((index): index is PageIndex => isPageIndex(index) && !read.has(index));
  const hitsPerLabel = new Map<string, number>();
  for (const { rule } of stored.hits) hitsPerLabel.set(rule, (hitsPerLabel.get(rule) ?? 0) + 1);
  return { run, ended, ...(code !== undefined && { code }), specId, ...(threads !== undefined && { threads }), pages, notRead, ...(parts !== undefined && { parts }), hitsPerLabel: Object.fromEntries(hitsPerLabel), dropped };
}
