import { itemKey, markKey, type Mark } from "../../../model/marks";
import { everyDocument, phaseOf, withDocuments, withDraft, withoutDocument, withoutDraft, withSkipped, type DocumentId, type Phase, type Project, type ProjectDocument, type Run } from "../../../model/project";
import { withVersion } from "../../../model/versions";
import { holds, withHidden, withMarked, withReach, type Places } from "../../../model/places";
import { withSettled } from "../../../model/settle";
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

/** A document's marks, visible places and kept-visible list after a change, the kind of change, and its rejected values where it changes them. */
interface Edited {
  readonly edits: Edits;
  readonly kind: EditKind;
  readonly rejected?: readonly string[];
}

function withEdits(project: Project, id: DocumentId, { edits: { marks, visible, shown }, kind, rejected }: Edited): Project {
  // A value marked again is no longer one the user keeps visible here.
  const keep = shown.filter((key) => !marks.some((mark) => markKey(mark) === key));
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    const changed = { ...document, marks, visible, shown: keep, rejected: rejected ?? document.rejected };
    // An edit starts a draft when the document has none: a first one, or one of the next version,
    // which begins with what the document held before the edit.
    const { draft } = withDraft(document);
    return kind === "note" || draft === undefined ? changed : { ...changed, draft };
  });
  return { ...project, documents };
}

function counted(edits: ReadonlyMap<DocumentId, number>, documents: readonly DocumentId[]): ReadonlyMap<DocumentId, number> {
  const next = new Map(edits);
  for (const document of documents) next.set(document, (next.get(document) ?? 0) + 1);
  return next;
}

/** Restores a document's marks, visible places and kept-visible list; each place keeps its latest link id, which is labelling data undo does not track. */
function restored(project: Project, id: DocumentId, { marks, visible, shown }: Edits): Project {
  const now = everyDocument(project).find((document) => document.id === id);
  const linkIds = new Map([...(now?.marks ?? []), ...(now?.visible ?? [])].map((mark) => [mark.id, mark.linkId]));
  const linked = (list: readonly Mark[]) => list.map((mark) => ({ ...mark, linkId: linkIds.get(mark.id) ?? mark.linkId }));
  return withEdits(project, id, { edits: { marks: linked(marks), visible: linked(visible), shown }, kind: "edit" });
}

/**
 * How an answer to proposals is kept. Hide is an edit, which starts a draft in an approved
 * document. Keep visible changes nothing a file is written from: in a document in review it is an
 * edit, a step of undo, and elsewhere a note, so an approved document stays approved and one not
 * started stays so.
 */
export const answerKind = (answer: ProposalAnswer, phase: Phase | undefined): EditKind => (answer === "hide" || phase === "review" ? "edit" : "note");

/**
 * A document's places after an answer to its proposals: Hide ticks every place of each value,
 * those left visible before too, and its row reaches every place; Keep visible adds the
 * places made to the row their value has here, and the key of any other value to `shown`, so it
 * gets no row (docs/designs/phased-workbench.md, section 9).
 */
function answered(document: ProjectDocument, { answer, keys, marks: made }: Extract<SessionChange, { readonly type: "proposalsAnswered" }>): Edited {
  const { marks, visible, shown } = document;
  const kind = answerKind(answer, phaseOf(document));
  if (answer === "keep") {
    const listed = new Set(made.map(markKey));
    return { edits: { marks, visible: [...visible, ...made], shown: [...new Set([...shown, ...keys.filter((key) => !listed.has(key))])] }, kind };
  }
  // Every place of each value ticked, those left visible too, so none leaves the list unhidden.
  let ticked: Places = { marks, visible };
  for (const key of keys) ticked = withReach(ticked, key, "every") ?? ticked;
  const more = made.filter((mark) => !holds(ticked.marks, mark.target));
  return { edits: { marks: [...ticked.marks, ...more], visible: ticked.visible, shown }, kind };
}

/** A document's places, of `marks` and `visible`, with the item of `markId` changed by `update`; undefined when `markId` is no place of it. */
function onItem({ marks, visible }: Places, markId: number, update: (mark: Mark) => Mark): Places | undefined {
  const mark = [...marks, ...visible].find((each) => each.id === markId);
  if (mark === undefined) return undefined;
  const key = itemKey(mark);
  const changed = (list: readonly Mark[]) => list.map((each) => (itemKey(each) === key ? update(each) : each));
  return { marks: changed(marks), visible: changed(visible) };
}

/** A document's places after Remove: every place of the item `markId` belongs to goes, hidden and left visible (rule 7). */
function removed({ marks, visible }: Places, markId: number): Places | undefined {
  const mark = [...marks, ...visible].find((each) => each.id === markId);
  if (mark === undefined) return undefined;
  const key = itemKey(mark);
  return { marks: marks.filter((each) => itemKey(each) !== key), visible: visible.filter((each) => itemKey(each) !== key) };
}

/** The edit that `places` make, keeping the document's kept-visible list; none when they are undefined. */
const asEdit = (places: Places | undefined, shown: readonly string[], kind: EditKind = "edit"): Edited | undefined => places && { edits: { ...places, shown }, kind };

/** A document's marks, visible places and kept-visible list after a mark command, or once its findings settled. */
function edited(document: ProjectDocument, change: SessionChange): Edited | undefined {
  const { marks, visible, shown } = document;
  switch (change.type) {
    case "markAdded": {
      const replaced = new Set(change.replaces);
      return asEdit(withMarked({ marks: marks.filter((each) => !replaced.has(each.id)), visible }, change.marks, change.reach), shown);
    }
    case "markSpread":
      return asEdit(spreadHere(document, change), shown);
    case "placesHidden":
      return asEdit(withHidden(document, change.places, change.hidden), shown);
    case "reachSet":
      return asEdit(withReach(document, change.key, change.reach), shown);
    case "markRetyped":
      return asEdit(onItem(document, change.markId, (each) => ({ ...each, type: change.markType })), shown);
    case "markMoved":
      return asEdit({ marks: change.marks, visible: change.visible }, shown);
    case "markRemoved":
      return asEdit(removed(document, change.markId), shown);
    case "proposalsAnswered":
      return answered(document, change);
    case "linked":
      return asEdit(onItem(document, change.markId, (each) => ({ ...each, linkId: change.linkId })), shown, "note");
    case "findingsSettled": {
      // The settled marks reach every place, so a row that reached only here reaches every place again.
      const settled = withSettled(document, change);
      return { edits: settled, kind: "edit", rejected: settled.rejected };
    }
    default:
      return undefined;
  }
}

function markCommand(part: MarksPart, change: Extract<SessionChange, { readonly document: DocumentId }>): MarksPart {
  const document = everyDocument(part.project).find((each) => each.id === change.document);
  const result = document && edited(document, change);
  if (result === undefined) return part;
  // A first mark made by hand goes on without Auto, and stays so once it is undone.
  const { project } = change.type === "markAdded" ? onDocument(part, change.document, withSkipped) : part;
  return {
    project: withEdits(project, change.document, result),
    edits: result.kind === "edit" ? counted(part.edits, [change.document]) : part.edits,
  };
}

/**
 * A document's marks, visible places and what its draft began with placed again, which is not an
 * edit: its edit count stays, and an approved document stays approved, its files kept.
 */
function reanchored(project: Project, { document: id, marks, visible, start }: Extract<SessionChange, { readonly type: "reanchored" }>): Project {
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    const draft = start && document.draft && { ...document.draft, start };
    return { ...document, marks, visible, ...(draft && { draft }) };
  });
  return { ...project, documents };
}

/** What a stage that ended did, as a draft records it: the model stage's pages not searched are those it did not read. */
const runOf = (change: Extract<SessionChange, { readonly type: "runEnded" }>): Run =>
  change.stage === "patterns" ? { stage: "patterns", ended: change.record.ended, notSearched: change.record.notSearched } : { stage: "model", ended: change.record.ended, notSearched: change.record.notRead };

/** `part` with document `id` as `change` makes it; its edit count stays. */
function onDocument(part: MarksPart, id: DocumentId, change: (document: ProjectDocument) => ProjectDocument): MarksPart {
  const documents = everyDocument(part.project).map((document) => (document.id === id ? change(document) : document));
  return { ...part, project: { ...part.project, documents } };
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

const versionChanges = ["approved", "draftStarted", "autoSkipped", "draftDiscarded", "runStarted", "runEnded", "versionFileKept"] as const;
type VersionChange = Extract<SessionChange, { readonly type: (typeof versionChanges)[number] }>;
const isVersionChange = (change: SessionChange): change is VersionChange => versionChanges.some((type) => type === change.type);

/** A change to a document's versions or draft (docs/designs/phased-workbench.md, section 2). */
function versionChange(part: MarksPart, change: VersionChange): MarksPart {
  switch (change.type) {
    case "approved": {
      const project = withVersion(part.project, change.from, change.planned, change.hidden, change.version);
      return project === undefined ? part : { project, edits: counted(part.edits, [change.document]) };
    }
    case "draftDiscarded":
      return { project: onDocument(part, change.document, withoutDraft).project, edits: counted(part.edits, [change.document]) };
    // A run started by the user makes a draft, and each stage that ends is recorded in it, for the report.
    case "draftStarted":
    case "runStarted":
      return onDocument(part, change.document, withDraft);
    case "autoSkipped":
      return onDocument(part, change.document, withSkipped);
    case "runEnded":
      return onDocument(part, change.document, (document) =>
        document.draft === undefined ? document : { ...document, draft: { ...document.draft, runs: [...document.draft.runs, runOf(change)] } },
      );
    case "versionFileKept":
      return onDocument(part, change.document, (document) => ({
        ...document,
        versions: document.versions.map((version) => (version.number === change.number ? { ...version, files: [...version.files.filter(({ kind }) => kind !== change.file.kind), change.file] } : version)),
      }));
  }
}

/** The project record and its documents' edit counters. */
export function marks(part: MarksPart, change: SessionChange): MarksPart {
  if (isVersionChange(change)) return versionChange(part, change);
  switch (change.type) {
    case "markAdded":
    case "markSpread":
    case "placesHidden":
    case "reachSet":
    case "markRetyped":
    case "markMoved":
    case "markRemoved":
    case "proposalsAnswered":
    case "linked":
    case "findingsSettled":
      return markCommand(part, change);
    case "restored":
      return { project: restored(part.project, change.document, change), edits: counted(part.edits, [change.document]) };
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
    case "choicesSaved": {
      const { profile, ...model } = change.choices;
      return { ...part, project: { ...part.project, profile, model } };
    }
    case "projectRenamed":
      return { ...part, project: { ...part.project, name: change.name } };
    default:
      return part;
  }
}
