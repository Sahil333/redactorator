// The stored formats of a version's folder (docs/designs/phased-workbench.md, sections 8 and 10):
// `version.json`, written once as the version is approved, and `pseudonymised.json`, written once as
// its pseudonymised file is made. Each carries its own format name and version, and is checked
// whole when read. Both hold marked text, as the project record does.
import { parseCheckReport } from "../../model/check";
import { isReaderTag } from "../../model/document";
import { isPageIndex, isPoints } from "../../model/geometry";
import { isName, isOffset, isRecord, parseAll } from "../../model/guards";
import { parseAppearance, parseRemovalKind, parseWrittenStandIn } from "../../model/parse";
import type { VersionFacts, VersionRun } from "../../model/versions";
import type { CheckReport } from "../../model/check";
import type { WrittenStandIn } from "../../model/document";
import { PROJECT_4_VERSION, parseDraftRun, parseMarks, parseOneValues, parseStrings, storedValues, versioned } from "./project";

const VERSION_FORMAT = "redactorator-version";
const PSEUDONYMISED_FORMAT = "redactorator-pseudonymised";
const VERSION_VERSION = 1;
const PSEUDONYMISED_VERSION = 1;

export const versionJson = (facts: VersionFacts): string => JSON.stringify({ format: VERSION_FORMAT, version: VERSION_VERSION, ...storedValues(facts) });

function parseVersionRun(value: unknown): VersionRun | undefined {
  const run = parseDraftRun(value);
  return run && isRecord(value) && isOffset(value.version) && value.version > 0 ? { ...run, version: value.version } : undefined;
}

const parsePageSize = (value: unknown) => (isRecord(value) && isPoints(value.width) && isPoints(value.height) && value.width > 0 && value.height > 0 ? { width: value.width, height: value.height } : undefined);

/** A version's `version.json`, or undefined when it is missing, damaged or newer. */
export function parseVersionFacts(text: string): VersionFacts | undefined {
  const stored = versioned(text, VERSION_FORMAT, VERSION_VERSION);
  if (typeof stored === "string") return undefined;
  const { data } = stored;
  const { number, approved, reader, build } = data;
  const appearance = parseAppearance(data.appearance);
  const pages = parseAll(data.pages, parsePageSize);
  const marks = parseMarks(data.marks, PROJECT_4_VERSION);
  const visible = parseMarks(data.visible, PROJECT_4_VERSION);
  const shown = parseStrings(data.shown);
  const oneValues = parseOneValues(data.oneValues);
  const removed = parseAll(data.removed, parseRemovalKind);
  const warnings = parseCheckReport(data.warnings);
  const runs = parseAll(data.runs, parseVersionRun);
  const notRead = parseAll(data.notRead, (page) => (isPageIndex(page) ? page : undefined));
  if (!isOffset(number) || number === 0 || !isName(approved) || !isReaderTag(reader) || !isName(build)) return undefined;
  return appearance && pages && marks && visible && shown && oneValues && removed && warnings && runs && notRead
    ? { number, approved, reader, build, appearance, pages, marks, visible, shown, oneValues, removed, warnings, runs, notRead }
    : undefined;
}

/** What a version's pseudonymised file is: its name in the folder, size, hash, the build that made it, its check's warnings and the stand-ins it writes. */
export interface PseudonymisedFacts {
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
  readonly build: string;
  readonly warnings: CheckReport;
  readonly standIns: readonly WrittenStandIn[];
}

export const pseudonymisedJson = (facts: PseudonymisedFacts): string => JSON.stringify({ format: PSEUDONYMISED_FORMAT, version: PSEUDONYMISED_VERSION, ...facts });

export function parsePseudonymisedFacts(text: string): PseudonymisedFacts | undefined {
  const stored = versioned(text, PSEUDONYMISED_FORMAT, PSEUDONYMISED_VERSION);
  if (typeof stored === "string") return undefined;
  const { name, size, sha256, build } = stored.data;
  const warnings = parseCheckReport(stored.data.warnings);
  const standIns = parseAll(stored.data.standIns, parseWrittenStandIn);
  return isName(name) && isOffset(size) && isName(sha256) && isName(build) && warnings && standIns ? { name, size, sha256, build, warnings, standIns } : undefined;
}
