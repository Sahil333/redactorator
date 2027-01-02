import type { DocumentProposals } from "../../../api/state";
import { everyDocument, type DocumentId, type Project, type ProjectDocument } from "../../../model/project";
import type { OneValue } from "../../../model/oneValues";
import { sharedValues } from "../../../model/acrossFiles";
import { proposalsOf, type Proposal, type Standing } from "../../../model/proposals";
import type { SessionChange } from "../changes";
import { without } from "./maps";

/** A document's search for where the project's hidden values stand in it, and what the last one that landed found. */
interface DocumentSearch {
  readonly search: DocumentProposals["search"];
  readonly standing: Standing;
}

/** Per joined document, once its first search started, until it is removed (docs/designs/phased-workbench.md, section 9). */
export type ProposalsPart = ReadonlyMap<DocumentId, DocumentSearch>;

export const firstProposals: ProposalsPart = new Map();

const nothingFound: Standing = new Map();

/** `part` with each of `documents` searching or failed, keeping what its last search found. */
function marked(part: ProposalsPart, documents: readonly DocumentId[], search: "searching" | "failed"): ProposalsPart {
  const next = new Map(part);
  for (const document of documents) next.set(document, { search, standing: part.get(document)?.standing ?? nothingFound });
  return next;
}

/**
 * Each document's search: `proposalsSearching` starts it, `proposalsSearched` lands what it found,
 * `proposalsFailed` ends it unchecked, and `updateStarted` forgets every place found.
 */
export function proposals(part: ProposalsPart, change: SessionChange): ProposalsPart {
  switch (change.type) {
    case "proposalsSearching":
      return marked(part, change.documents, "searching");
    case "proposalsFailed":
      return marked(part, change.documents, "failed");
    case "proposalsSearched": {
      const next = new Map(part);
      for (const [document, standing] of change.found) next.set(document, { search: "done", standing });
      return next;
    }
    case "documentRemoved":
      return without(part, change.document);
    // Documents are prepared again, so where the values stood is at offsets this build may no
    // longer read: nothing is proposed, or answered, until the search after the update lands.
    case "updateStarted":
      return part.size === 0 ? part : new Map([...part.keys()].map((document) => [document, { search: "searching", standing: nothingFound }]));
    default:
      return part;
  }
}

// A document is a new object whenever its marks or kept-visible list change, and the state is
// built again on every change of any part, so each document's proposals are worked out once for
// its record, its search, the project's hidden values, the one value merges that hold in it and how many documents
// it has: a removal or an add can change who hides a value.
interface Known {
  readonly merges: readonly OneValue[];
  readonly search: DocumentSearch;
  readonly hidden: Project["hidden"];
  readonly count: number;
  readonly values: readonly Proposal[];
  readonly inVersion: readonly Proposal[] | undefined;
}
const known = new WeakMap<ProjectDocument, Known>();

/** `document`'s proposals, as its last search found where the hidden values stand; none before its first search. */
export function proposalsIn(project: Project, document: ProjectDocument, part: ProposalsPart): DocumentProposals | undefined {
  const search = part.get(document.id);
  if (search === undefined) return undefined;
  const count = everyDocument(project).length;
  const merges = sharedValues(project, document);
  const last = known.get(document);
  const isSame = last?.merges.length === merges.length && merges.every((merge, at) => merge === last.merges[at]);
  const shown = (values: readonly Proposal[], inVersion: readonly Proposal[] | undefined): DocumentProposals => ({ search: search.search, values, ...(inVersion && { inVersion }) });
  if (isSame && last.search === search && last.hidden === project.hidden && last.count === count) return shown(last.values, last.inVersion);
  const values = proposalsOf(project, document, search.standing);
  // A draft of a later version began with what its last version holds, so that version's file shows what its start does.
  const start = document.draft?.from === undefined ? undefined : document.draft.start;
  const inVersion = start && proposalsOf(project, { ...document, ...start }, search.standing);
  known.set(document, { merges, search, hidden: project.hidden, count, values, inVersion });
  return shown(values, inVersion);
}
