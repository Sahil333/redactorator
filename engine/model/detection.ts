// What a run of Auto mode searches with: the packs a profile chooses, and the record a run leaves
// (docs/designs/auto-mode.md, Technical Plan, sections 3 and 6).
import type { Brand } from "./brand";
import type { DetectionErrorCode } from "./errors";
import type { PageIndex } from "./geometry";
import { isOffset, isRecord } from "./guards";

/** Numbers each run the core starts, starting at 1. Every message names its run, so a reply of an earlier run is ignored. */
export type RunNumber = Brand<number, "RunNumber">;

export const isRunNumber = (value: unknown): value is RunNumber =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

export const countries = ["us", "uk", "in", "ca", "au"] as const;
export type Country = (typeof countries)[number];

export const industries = ["finance", "legal", "medical"] as const;
export type Industry = (typeof industries)[number];

/** Each choice adds one pack; `universal` is in every run. */
export type PackId = "universal" | Country | Industry;

/** Every pack, in the order that breaks a tie between two identifiers with equal evidence for one span. */
export const packOrder: readonly PackId[] = ["universal", ...countries, ...industries];

/** The name the user sees for each pack. */
export const packNames: Readonly<Record<PackId, string>> = {
  universal: "Used everywhere",
  us: "United States",
  uk: "United Kingdom",
  in: "India",
  ca: "Canada",
  au: "Australia",
  finance: "Finance",
  legal: "Legal",
  medical: "Medical",
};

/** The countries and industries a project has chosen. Either may be empty. */
export interface Profile {
  readonly countries: readonly Country[];
  readonly industries: readonly Industry[];
}

/** The packs a run with `profile` loads, in pack order. */
export function profilePacks({ countries: chosenCountries, industries: chosenIndustries }: Profile): PackId[] {
  const chosen = new Set<PackId>(["universal", ...chosenCountries, ...chosenIndustries]);
  return packOrder.filter((pack) => chosen.has(pack));
}

export const runEndings = ["finished", "stopped", "failed"] as const;

/** What one run did, kept after its findings review ends. It holds no value from the document. */
export interface RunRecord {
  /** The run's id, a UUID made when it starts. */
  readonly run: string;
  readonly ended: (typeof runEndings)[number];
  readonly code?: DetectionErrorCode;
  readonly profile: Profile;
  readonly packs: readonly { readonly id: PackId; readonly version: string }[];
  readonly pages: number;
  readonly notSearched: readonly PageIndex[];
  readonly hitsPerRule: Readonly<Record<string, number>>;
  /** How many values met an error in a check. */
  readonly errors: number;
}

/** The two stages of a run of Auto mode, in the order they run (docs/designs/model-stage.md, Technical Plan, section 2). */
export const stages = ["patterns", "model"] as const;
export type Stage = (typeof stages)[number];

/**
 * How far the model has come in a text, whose one page it reads in parts, each as long as it can read at once: `read` of
 * `of` (docs/designs/text-documents.md, section 4, "The model reads a text in parts").
 */
export interface PartsRead {
  readonly read: number;
  readonly of: number;
}

export function parsePartsRead(value: unknown): PartsRead | undefined {
  if (!isRecord(value)) return undefined;
  const { read, of } = value;
  return isOffset(read) && isOffset(of) && read < of ? { read, of } : undefined;
}

/** A stage's notice that it found nothing of its own: how it ended, the pages it did not search, and how much of a text the model read. One kind of `RunNotice` (engine/api/state.ts). */
export interface NothingFound {
  readonly kind: "nothing-found";
  readonly ended: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
  readonly parts?: PartsRead;
}

/**
 * Whether a stage's notice about its last run says only that it read every page and found
 * nothing. `RunNotice`'s other kinds are named by their `kind` alone, since `model` may not import
 * `api`: a kind added there does not compile here until it is named.
 */
export const foundNothing = (notice: NothingFound | { readonly kind: "run-failed" | "dropped" } | undefined): boolean =>
  notice?.kind === "nothing-found" && notice.notSearched.length === 0;

/**
 * Whether a run that has a model stage is going on any of the documents whose runs these are:
 * the model cannot be removed then (docs/designs/model-stage.md, T23).
 */
export const modelStageRunning = (documents: Iterable<{ readonly run: { readonly state: "idle" } | { readonly state: "running"; readonly stages: readonly Stage[] } }>): boolean =>
  [...documents].some(({ run }) => run.state === "running" && run.stages.includes("model"));

/** What one model stage did, kept after its findings review ends. It holds no text from the document. */
export interface ModelRunRecord {
  /** The run's id, which its pattern stage shares. */
  readonly run: string;
  readonly ended: (typeof runEndings)[number];
  readonly code?: DetectionErrorCode;
  /** The id of the model spec it ran with. */
  readonly specId: string;
  /** The runtime's threads; absent when the runtime never started. */
  readonly threads?: number;
  readonly pages: number;
  readonly notRead: readonly PageIndex[];
  /** Of a text the model did not read to its end: how much it read. */
  readonly parts?: PartsRead;
  readonly hitsPerLabel: Readonly<Record<string, number>>;
  /** How many spans the worker's guards dropped. */
  readonly dropped: number;
}
