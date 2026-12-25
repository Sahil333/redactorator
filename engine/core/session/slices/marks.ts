import { itemKey, markKey, type Mark } from "../../../model/marks";
import { everyDocument, withDocuments, withoutDocument, type DocumentId, type Project, type ProjectDocument } from "../../../model/project";
import { spreadHere } from "../../../model/spread";
import type { ProposalAnswer } from "../../../model/proposals";
import type { Edits, SessionChange } from "../changes";

export interface MarksPart {
  /** The project record, as it is saved. */
  readonly project: Project;
  /** Per document, how many changes its marks or kept-visible list have had; none yet is 0. */
  readonly edits: ReadonlyMap<DocumentId, number>;
}

export const firstMarks = (project: Project): MarksPart => ({ project, edits: new Map() });

/**
 * How a change to a document is kept. An `edit` alters what an apply would write: it can be
 * undone, and puts the document in review. A `note` alters nothing an apply writes: labelling
 * data, or rejected values alone.
 */
type EditKind = "edit" | "note";

/** A document's marks and kept-visible list after a change, the kind of change, and the keys of values it accepts and rejects. */
interface Edited {
  readonly edits: Edits;
  readonly kind: EditKind;
  readonly accepted?: readonly string[];
  readonly rejected?: readonly string[];
}

function withEdits(project: Project, id: DocumentId, { edits: { marks, shown }, kind, accepted = [], rejected = [] }: Edited): Project {
  // A value marked again is no longer one the user keeps visible here.
  const keep = shown.filter((key) => !marks.some((mark) => markKey(mark) === key));
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    // A value ticked at an Accept starts ticked again in a later run.
    const stays = document.rejected.filter((key) => !accepted.includes(key));
    const changed = { ...document, marks, shown: keep, rejected: [...stays, ...rejected.filter((key) => !stays.includes(key))] };
    if (kind === "note") return changed;
    return { ...changed, review: "in-review" };
  });
  return { ...project, documents };
}

function counted(edits: ReadonlyMap<DocumentId, number>, documents: readonly DocumentId[]): ReadonlyMap<DocumentId, number> {
  const next = new Map(edits);
  for (const document of documents) next.set(document, (next.get(document) ?? 0) + 1);
  return next;
}

/** Restores a document's marks and kept-visible list; each mark keeps its latest link id, which is labelling data undo does not track. */
function restored(project: Project, id: DocumentId, { marks, shown }: Edits): Project {
  const now = everyDocument(project).find((document) => document.id === id)?.marks ?? [];
  const linkIds = new Map(now.map((mark) => [mark.id, mark.linkId]));
  return withEdits(project, id, { edits: { marks: marks.map((mark) => ({ ...mark, linkId: linkIds.get(mark.id) ?? mark.linkId })), shown }, kind: "edit" });
}

/**
 * How an answer to proposals is kept. Hide is an edit. Keep visible changes nothing a file is
 * written from: in a document in review it is an edit, a step of undo, and elsewhere a note, so an
 * approved document stays approved and one not started stays so.
 */
export const answerKind = (answer: ProposalAnswer, review: ProjectDocument["review"] | undefined): EditKind =>
  answer === "hide" || review === "in-review" ? "edit" : "note";

/** A document's marks and kept-visible list after an answer to its proposals. */
function answered({ marks, shown, review }: ProjectDocument, { answer, keys, marks: made }: Extract<SessionChange, { readonly type: "proposalsAnswered" }>): Edited {
  const kind = answerKind(answer, review);
  if (answer === "hide") return { edits: { marks: [...marks, ...made], shown }, kind };
  return { edits: { marks, shown: [...shown, ...keys.filter((key) => !shown.includes(key))] }, kind };
}

/** A document's marks and kept-visible list after a mark command or a confirmed findings review. */
function edited(document: ProjectDocument, change: SessionChange): Edited | undefined {
  const { marks, shown } = document;
  const item = (markId: number) => {
    const mark = marks.find((each) => each.id === markId);
    return mark && itemKey(mark);
  };
  const onItem = (markId: number, update: (mark: Mark) => Mark) => {
    const key = item(markId);
    return marks.map((each) => (itemKey(each) === key ? update(each) : each));
  };
  switch (change.type) {
    case "markAdded": {
      const replaced = new Set(change.replaces);
      return { edits: { marks: [...marks.filter((each) => !replaced.has(each.id)), ...change.marks], shown }, kind: "edit" };
    }
    case "markSpread": {
      const spread = spreadHere(marks, change);
      return spread && { edits: { marks: spread, shown }, kind: "edit" };
    }
    case "markRetyped":
      return { edits: { marks: onItem(change.markId, (each) => ({ ...each, type: change.markType })), shown }, kind: "edit" };
    case "markRemoved": {
      const key = item(change.markId);
      const kept = change.keep === undefined || shown.includes(change.keep) ? shown : [...shown, change.keep];
      return { edits: { marks: marks.filter((each) => itemKey(each) !== key), shown: kept }, kind: "edit" };
    }
    case "proposalsAnswered":
      return answered(document, change);
    case "linked":
      return { edits: { marks: onItem(change.markId, (each) => ({ ...each, linkId: change.linkId })), shown }, kind: "note" };
    case "findingsApplied": {
      const kept = marks.filter((each) => !change.replaces.includes(each.id));
      return { edits: { marks: [...kept, ...change.marks], shown }, kind: change.marks.length > 0 ? "edit" : "note", accepted: change.accepted, rejected: change.rejected };
    }
    default:
      return undefined;
  }
}

function markCommand(part: MarksPart, change: Extract<SessionChange, { readonly document: DocumentId }>): MarksPart {
  const document = everyDocument(part.project).find((each) => each.id === change.document);
  const result = document && edited(document, change);
  if (result === undefined) return part;
  return {
    project: withEdits(part.project, change.document, result),
    edits: result.kind === "edit" ? counted(part.edits, [change.document]) : part.edits,
  };
}

/**
 * A document's marks placed again, which is not an edit: its edit count stays.
 * An approved document whose marks or working copy changed goes back to review.
 */
function reanchored(project: Project, { document: id, marks, visible, start, workingChanged }: Extract<SessionChange, { readonly type: "reanchored" }>): Project {
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    const changed = workingChanged || marks !== document.marks;
    const draft = start && document.draft && { ...document.draft, start };
    return { ...document, marks, visible, ...(draft && { draft }), review: changed && document.review === "approved" ? "in-review" : document.review };
  });
  return { ...project, documents };
}

/** The document still being read, joined: no longer `ocr`. */
function joined(project: Project, { document: id }: Extract<SessionChange, { readonly type: "documentJoined" }>): Project {
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    const { ocr: _pending, ...rest } = document;
    return rest;
  });
  return { ...project, documents };
}

/** The project record and its documents' edit counters. */
export function marks(part: MarksPart, change: SessionChange): MarksPart {
  switch (change.type) {
    case "markAdded":
    case "markSpread":
    case "markRetyped":
    case "markRemoved":
    case "proposalsAnswered":
    case "linked":
    case "findingsApplied":
      return markCommand(part, change);
    case "restored":
      return { project: restored(part.project, change.document, change), edits: counted(part.edits, [change.document]) };
    case "approved":
      return { project: change.project, edits: counted(part.edits, [change.document]) };
    case "documentsAdded":
      return {
        project: withDocuments(part.project, change.documents),
        edits: counted(
          part.edits,
          change.documents.map(({ id }) => id),
        ),
      };
    case "reanchored":
      return { ...part, project: reanchored(part.project, change) };
    case "documentJoined":
      return { project: joined(part.project, change), edits: counted(part.edits, [change.document]) };
    case "documentRemoved": {
      const edits = new Map(part.edits);
      edits.delete(change.document);
      return { project: withoutDocument(part.project, change.held), edits };
    }
    case "profileSet":
      return { ...part, project: { ...part.project, profile: change.profile } };
    case "projectRenamed":
      return { ...part, project: { ...part.project, name: change.name } };
    default:
      return part;
  }
}
