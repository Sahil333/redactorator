// The stored formats of a document's model stage: its hits, written again after each page, and
// the record of its run (docs/designs/model-stage.md, Technical Plan, section 8, and Detailed
// Implementation Plan, P3). Its review's state uses the pattern stage's format. Each carries its
// own format name and version, and is checked whole when read.
import { runEndings, type ModelRunRecord } from "../../model/detection";
import { detectionErrorCodes, type DetectionErrorCode } from "../../model/errors";
import { parseHit, type FindingPlace, type Hit } from "../../model/findings";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import { isName, isOffset, isRecord, parseAll } from "../../model/guards";
import { parseCounts, parsePages } from "./findings";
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
  readonly owned: { readonly keys: readonly string[]; readonly places: readonly FindingPlace[] };
  readonly pages: number;
  readonly read: readonly PageIndex[];
  readonly hits: readonly Hit[];
  readonly dropped: number;
  readonly ended?: ModelRunRecord["ended"];
  readonly code?: DetectionErrorCode;
}

/** Whether an optional field is absent, or was read: `parsed` is what its parser made of `stored`. */
const absentOrRead = (stored: unknown, parsed: unknown) => stored === undefined || parsed !== undefined;

const parseCode = (value: unknown) => oneOf(detectionErrorCodes, value);
const parseEnded = (value: unknown) => oneOf(runEndings, value);
const parseThreads = (value: unknown) => (isOffset(value) && value > 0 ? value : undefined);

function parsePlace(value: unknown): FindingPlace | undefined {
  if (!isRecord(value)) return undefined;
  const { page, start, end } = value;
  return isPageIndex(page) && isOffset(start) && isOffset(end) && start < end ? { page, start, end } : undefined;
}

function parseOwned(value: unknown): ModelHits["owned"] | undefined {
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
  // A code says why the stage ended, so it comes only with an ending.
  const optionals = absentOrRead(data.threads, threads) && absentOrRead(data.ended, ended) && absentOrRead(data.code, code) && (code === undefined || ended !== undefined);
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
  const optionals = absentOrRead(data.code, code) && absentOrRead(data.threads, threads);
  if (!isName(run) || !ended || !isName(specId) || !isOffset(pages) || !notRead || !hitsPerLabel || !isOffset(dropped) || !optionals) return undefined;
  return { run, ended, ...(code !== undefined && { code }), specId, ...(threads !== undefined && { threads }), pages, notRead, hitsPerLabel, dropped };
}
