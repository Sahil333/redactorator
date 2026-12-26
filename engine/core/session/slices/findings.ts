import { stages, type RunRecord, type Stage } from "../../../model/detection";
import type { MarkSource } from "../../../model/marks";
import type { MarkType } from "../../../model/markTypes";
import type { DocumentId } from "../../../model/project";
import { stageSources } from "../../../model/settle";
import { agreed, type Finding, type FindingChange, type Hit } from "../../../model/findings";
import type { PageText } from "../../../model/document";
import type { PageIndex } from "../../../model/geometry";
import type { PageChars } from "../../../model/edges";
import type { KeyPlaces } from "../../../model/match";
import type { Owned } from "../../../model/resolver";
import type { ReviewStep } from "../../../api/state";
import type { FindingEdit, ReviewEdits, SessionChange } from "../changes";
import type { Keeping } from "./history";
import { without } from "./maps";

/** The stored page texts a document's findings stand in, and where each value stands in them, searched as it is first asked for. */
export interface SearchedText {
  readonly pages: readonly PageText[];
  /** Their characters, where moved edges are searched for. */
  readonly chars: PageChars;
  readonly others: KeyPlaces;
}

/**
 * A stage's open findings review: its run's hits, the document's text, the user's changes by finding key, and the resolver's findings.
 */
export interface OpenFindings {
  readonly run: string;
  readonly hits: readonly Hit[];
  readonly text: SearchedText;
  /** Absent while the model stage still reads. */
  readonly ended?: RunRecord["ended"];
  readonly notSearched: readonly PageIndex[];
  readonly changes: ReadonlyMap<string, FindingChange>;
  readonly findings: readonly Finding[];
  /** The model stage's: the values the pattern stage of its run owns, which it leaves out. */
  readonly owned?: Owned;
}

/** A document's open findings reviews, by stage. */
export type OpenReviews = Readonly<Partial<Record<Stage, OpenFindings>>>;

/** Per document with an open findings review: each stage's. */
export type FindingsPart = ReadonlyMap<DocumentId, OpenReviews>;

export const firstFindings: FindingsPart = new Map();

// The state is built again on every change of any part, so each document's reviews agree once.
const agreedOnce = new WeakMap<OpenReviews, OpenReviews>();

/** `reviews` as the user sees them: a place has one tick, whichever rows of either stage list it (`agreed`). */
export function agreedReviews(reviews: OpenReviews): OpenReviews {
  const known = agreedOnce.get(reviews);
  if (known !== undefined) return known;
  const every = stages.flatMap((stage) => reviews[stage]?.findings ?? []);
  const rows = agreed(every);
  let from = 0;
  const shown: Partial<Record<Stage, OpenFindings>> = {};
  for (const stage of stages) {
    const open = reviews[stage];
    if (open === undefined) continue;
    shown[stage] = { ...open, findings: rows.slice(from, from + open.findings.length) };
    from += open.findings.length;
  }
  const made = rows === every ? reviews : shown;
  agreedOnce.set(reviews, made);
  return made;
}

/** The values the open reviews of a document have rows of, as found and as their places read with their edges moved: what found each, and its type. */
export const foundRows = (reviews: OpenReviews | undefined): ReadonlyMap<string, FoundRow> =>
  new Map(
    stages.flatMap((stage) =>
      (reviews?.[stage]?.findings ?? []).flatMap(({ key, type, reads, moreSpans }) =>
        [...reads, ...moreSpans.map((span) => span.key), key].map((value): [string, FoundRow] => [value, { source: stageSources[stage], type }]),
      ),
    ),
  );

/** What found a value with an open finding, and the type its row has. */
export interface FoundRow {
  readonly source: MarkSource;
  readonly type: MarkType;
}

/** `part` with `stage`'s review of `document` replaced by `open`, or ended when it is undefined. */
function withReview(part: FindingsPart, document: DocumentId, stage: Stage, open: OpenFindings | undefined): FindingsPart {
  const { [stage]: _was, ...others } = part.get(document) ?? {};
  const reviews = open === undefined ? others : { ...others, [stage]: open };
  const next = new Map(part);
  if (Object.keys(reviews).length === 0) next.delete(document);
  else next.set(document, reviews);
  return next;
}

/** What the user changed in a finding, `was` before, once they changed it as `made` says. */
function withChange(was: FindingChange | undefined, { reach, ...made }: FindingEdit): FindingChange {
  const { reach: before, ...kept } = was ?? {};
  const now = reach ?? before;
  return { ...kept, ...made, ...(now === "here" && { reach: now }) };
}

/**
 * Findings reviews, one per document and stage: opened on a stage's hits, changed by the user,
 * and by undo and redo in the review, resolved again as the document's marks change, and ended,
 * every stage's together, when they settle, as a new run starts or an approval lands, and when the
 * draft is discarded or the document removed; or one stage's, when its text has changed.
 */
export function findings(part: FindingsPart, change: SessionChange): FindingsPart {
  switch (change.type) {
    case "findingsOpened": {
      const { run, hits, text, ended, notSearched, changes, findings: resolved, owned } = change;
      const open = { run, hits, text, notSearched, changes, findings: resolved, ...(ended !== undefined && { ended }), ...(owned !== undefined && { owned }) };
      return withReview(part, change.document, change.stage, open);
    }
    case "findingChanged":
      return change.changed.reduce((changed, { stage, keys, change: made }) => {
        const open = changed.get(change.document)?.[stage];
        if (open === undefined) return changed;
        const changes = new Map(open.changes);
        for (const key of keys) changes.set(key, withChange(open.changes.get(key), made));
        return withReview(changed, change.document, stage, { ...open, changes });
      }, part);
    case "reviewRestored":
      return stages.reduce((restored, stage) => {
        const open = restored.get(change.document)?.[stage];
        const changes = change.edits[stage];
        return open === undefined || changes === undefined ? restored : withReview(restored, change.document, stage, { ...open, changes });
      }, part);
    case "findingsResolved": {
      const open = part.get(change.document)?.[change.stage];
      return open === undefined ? part : withReview(part, change.document, change.stage, { ...open, findings: change.findings });
    }
    case "findingsClosed":
      return change.stages.reduce((ended, stage) => (ended.get(change.document)?.[stage] === undefined ? ended : withReview(ended, change.document, stage, undefined)), part);
    case "findingsSettled":
    case "approved":
    case "documentRemoved":
      return without(part, change.document);
    default:
      return part;
  }
}

/** What a step of a document's findings review keeps: each open stage's changes by the user. */
function editsOf(part: FindingsPart, document: DocumentId): ReviewEdits {
  const reviews = part.get(document) ?? {};
  const edits: Partial<Record<Stage, ReadonlyMap<string, FindingChange>>> = {};
  for (const stage of stages) {
    const open = reviews[stage];
    if (open !== undefined) edits[stage] = open.changes;
  }
  return edits;
}

/**
 * How a document's findings review keeps its undo and redo (docs/designs/review-undo.md): each
 * `findingChanged` is a step, unless it joins the newest one; a step keeps every open stage's
 * changes, so a stage restored is one that was open then; the history ends with the last review
 * of the document, whether its findings settled, ended with the draft or were dropped.
 */
export const reviewKeeping: Keeping<FindingsPart, ReviewEdits, ReviewStep> = {
  stepping(change) {
    if (change.type === "reviewUndo") return { document: change.document, direction: "undo" };
    return change.type === "reviewRedo" ? { document: change.document, direction: "redo" } : undefined;
  },
  undoable: (change) => (change.type === "findingChanged" ? { document: change.document, tag: change.step, isHalf: change.isHalf === true, ...(change.join !== undefined && { join: change.join }) } : undefined),
  snapshot: editsOf,
  restored: (document, edits) => ({ type: "reviewRestored", document, edits }),
  ends: (change, present) => ("document" in change && !present.has(change.document) ? [change.document] : []),
};
