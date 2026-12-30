// What the check on a written file found, and what each finding does (docs/designs/warn-never-refuse.md).
import type { Mode } from "./document";
import { isPageIndex, parseBox, type Box, type PageIndex } from "./geometry";
import { isOffset, isRecord, parseAll } from "./guards";

/** The codes of the check's rules, run on a cleaned file once it is written. */
export const checkCodes = ["check-failed", "extra-text-removed", "text-moved", "partly-covered-drawing", "drawing-under-value", "stand-in-missing", "text-differs"] as const;

export type CheckCode = (typeof checkCodes)[number];

/**
 * What a finding of each code does: "warn" gives the file out and tells the user; "refuse" gives
 * no file. Every rule warns until real users show how often each fires (owner, 16 December 2026).
 */
export const checkRules: Readonly<Record<CheckCode, "warn" | "refuse">> = {
  "check-failed": "warn",
  "extra-text-removed": "warn",
  "text-moved": "warn",
  "partly-covered-drawing": "warn",
  "drawing-under-value": "warn",
  "stand-in-missing": "warn",
  "text-differs": "warn",
};

/** Where a finding or a refusal applies, never what the document says. A type, not an interface, so an error's data can hold it. */
export type CheckPlace = {
  readonly page?: PageIndex;
  readonly boxes?: readonly Box[];
};

/** A failure of the check: its code and where it applies. One for each code on each page, or for the whole file. */
export interface CheckFinding extends CheckPlace {
  readonly code: CheckCode;
}

/** The findings a file reports, in the order the rules ran, and how many more there were. */
export interface CheckReport {
  readonly findings: readonly CheckFinding[];
  readonly more: number;
}

/** The findings of the last file written for a document, and the mode it was written in. */
export interface FileWarnings extends CheckReport {
  readonly mode: Mode;
}

// Past this many, a file's findings are counted and not listed.
const MOST_FINDINGS = 20;

export const noFindings: CheckReport = { findings: [], more: 0 };

/** `report` with `added` after its findings, within the cap. */
export function withFindings(report: CheckReport, added: readonly CheckFinding[]): CheckReport {
  const all = [...report.findings, ...added];
  return { findings: all.slice(0, MOST_FINDINGS), more: report.more + Math.max(0, all.length - MOST_FINDINGS) };
}

/** The first finding whose rule refuses the file under `rules`, or undefined when the file is given out. */
export const refusing = (findings: readonly CheckFinding[], rules: typeof checkRules): CheckFinding | undefined =>
  findings.find(({ code }) => rules[code] === "refuse");

const isCheckCode = (value: unknown): value is CheckCode => checkCodes.some((code) => code === value);

const PLACE_KEYS = new Set(["page", "boxes"]);

/** A place from a worker message: a record of only a page and boxes, besides `others`, so no document text can ride along. */
export function parsePlace(value: unknown, ...others: readonly string[]): CheckPlace | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => !PLACE_KEYS.has(key) && !others.includes(key))) return undefined;
  const page = value.page === undefined ? undefined : isPageIndex(value.page) ? value.page : null;
  const boxes = value.boxes === undefined ? undefined : (parseAll(value.boxes, parseBox) ?? null);
  if (page === null || boxes === null) return undefined;
  return { ...(page !== undefined && { page }), ...(boxes !== undefined && { boxes }) };
}

function parseFinding(value: unknown): CheckFinding | undefined {
  const place = parsePlace(value, "code");
  return place && isRecord(value) && isCheckCode(value.code) ? { code: value.code, ...place } : undefined;
}

/** A report from a worker message, within the cap. */
export function parseCheckReport(value: unknown): CheckReport | undefined {
  if (!isRecord(value) || !isOffset(value.more)) return undefined;
  const findings = parseAll(value.findings, parseFinding);
  return findings && findings.length <= MOST_FINDINGS ? { findings, more: value.more } : undefined;
}
