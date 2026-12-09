import type { RunRecord, Stage } from "../../../model/detection";
import type { DocumentId } from "../../../model/project";
import type { Finding, FindingChange, Hit } from "../../../model/findings";
import type { PageIndex } from "../../../model/geometry";
import type { SessionChange } from "../changes";

/**
 * A stage's open findings review: its run's hits, the characters of the pages that hold them,
 * where moved edges are searched for, the user's changes by finding key, and the resolver's findings.
 */
export interface OpenFindings {
  readonly run: string;
  readonly hits: readonly Hit[];
  readonly pages: ReadonlyMap<PageIndex, readonly string[]>;
  readonly ended: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
  readonly changes: ReadonlyMap<string, FindingChange>;
  readonly findings: readonly Finding[];
}

/** Per document with an open findings review: each stage's. */
export type FindingsPart = ReadonlyMap<DocumentId, Readonly<Partial<Record<Stage, OpenFindings>>>>;

export const firstFindings: FindingsPart = new Map();

/** `document`'s open findings review of `stage`, if it has one. */
export const reviewOf = (part: FindingsPart, document: DocumentId, stage: Stage): OpenFindings | undefined => part.get(document)?.[stage];

/** `part` with `stage`'s review of `document` replaced by `open`, or ended when it is undefined. */
function withReview(part: FindingsPart, document: DocumentId, stage: Stage, open: OpenFindings | undefined): FindingsPart {
  const { [stage]: _was, ...others } = part.get(document) ?? {};
  const reviews = open === undefined ? others : { ...others, [stage]: open };
  const next = new Map(part);
  if (Object.keys(reviews).length === 0) next.delete(document);
  else next.set(document, reviews);
  return next;
}

/**
 * Findings reviews, one per document and stage: opened on a stage's hits, changed by the user,
 * resolved again as the document's marks change, and ended when confirmed, closed, or nothing is
 * left to offer.
 */
export function findings(part: FindingsPart, change: SessionChange): FindingsPart {
  switch (change.type) {
    case "findingsOpened": {
      const { run, hits, pages, ended, notSearched, changes, findings: resolved } = change;
      return withReview(part, change.document, change.stage, { run, hits, pages, ended, notSearched, changes, findings: resolved });
    }
    case "findingChanged": {
      const open = reviewOf(part, change.document, change.stage);
      if (open === undefined) return part;
      const changes = new Map(open.changes);
      for (const key of change.keys) changes.set(key, { ...open.changes.get(key), ...change.change });
      return withReview(part, change.document, change.stage, { ...open, changes });
    }
    case "findingsResolved": {
      const open = reviewOf(part, change.document, change.stage);
      return open === undefined ? part : withReview(part, change.document, change.stage, { ...open, findings: change.findings });
    }
    case "findingsApplied":
    case "findingsClosed":
      return reviewOf(part, change.document, change.stage) === undefined ? part : withReview(part, change.document, change.stage, undefined);
    default:
      return part;
  }
}
