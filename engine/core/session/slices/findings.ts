import type { RunRecord, Stage } from "../../../model/detection";
import type { DocumentId } from "../../../model/project";
import type { Finding, FindingChange, Hit } from "../../../model/findings";
import type { PageIndex } from "../../../model/geometry";
import type { Owned } from "../../../model/resolver";
import type { SessionChange } from "../changes";
import { without } from "./maps";

/**
 * A stage's open findings review: its run's hits, the characters of the pages that hold them,
 * where moved edges are searched for, the user's changes by finding key, and the resolver's findings.
 */
export interface OpenFindings {
  readonly run: string;
  readonly hits: readonly Hit[];
  readonly pages: ReadonlyMap<PageIndex, readonly string[]>;
  /** Absent while the model stage still reads. */
  readonly ended?: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
  readonly changes: ReadonlyMap<string, FindingChange>;
  readonly findings: readonly Finding[];
  /** The model stage's: the values the pattern stage of its run owns, which it leaves out. */
  readonly owned?: Owned;
}

/** Per document with an open findings review: each stage's. */
export type FindingsPart = ReadonlyMap<DocumentId, Readonly<Partial<Record<Stage, OpenFindings>>>>;

export const firstFindings: FindingsPart = new Map();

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
 * resolved again as the document's marks change, and ended when confirmed or closed, every stage's
 * together, or when nothing is left to offer, or when the document is removed.
 */
export function findings(part: FindingsPart, change: SessionChange): FindingsPart {
  switch (change.type) {
    case "findingsOpened": {
      const { run, hits, pages, ended, notSearched, changes, findings: resolved, owned } = change;
      const open = { run, hits, pages, notSearched, changes, findings: resolved, ...(ended !== undefined && { ended }), ...(owned !== undefined && { owned }) };
      return withReview(part, change.document, change.stage, open);
    }
    case "findingChanged": {
      const open = part.get(change.document)?.[change.stage];
      if (open === undefined) return part;
      const changes = new Map(open.changes);
      for (const key of change.keys) changes.set(key, { ...open.changes.get(key), ...change.change });
      return withReview(part, change.document, change.stage, { ...open, changes });
    }
    case "findingsResolved": {
      const open = part.get(change.document)?.[change.stage];
      return open === undefined ? part : withReview(part, change.document, change.stage, { ...open, findings: change.findings });
    }
    case "findingsApplied":
    case "findingsClosed":
      return change.stages.reduce((ended, stage) => (ended.get(change.document)?.[stage] === undefined ? ended : withReview(ended, change.document, stage, undefined)), part);
    case "documentRemoved":
      return without(part, change.document);
    default:
      return part;
  }
}
