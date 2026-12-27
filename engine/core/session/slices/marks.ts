import { itemKey, rowKey, markKey, type Mark } from "../../../model/marks";
import { inOneType, rowsWith, spelledRows, valuesTyped, withOneValue, type OneValue, type SpelledRow, type ValueLists } from "../../../model/oneValues";
import { everyDocument, phaseOf, withDocuments, withDraft, withoutDocument, withoutDraft, withSkipped, type DocumentId, type Phase, type Project, type ProjectDocument, type Run } from "../../../model/project";
import { withVersion } from "../../../model/versions";
import { holds, reachesHere, reaching, withHidden, withMarked, withoutAsking, withReach, withValueTicked, type Places } from "../../../model/places";
import { onItsOwn } from "../../../model/rowEdges";
import { withSettled } from "../../../model/settle";
import { spreadHere } from "../../../model/spread";
import { valuesAsked, type ProposalAnswer } from "../../../model/proposals";
import { removalsIn, withListedBack, withMarkedAgain, withOfferedAgain } from "../../../model/removals";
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

/** A document's marks, visible places, kept-visible list and one value merges after a change, the kind of change, and its rejected values where it changes them. */
interface Edited {
  readonly edits: Edits;
  readonly kind: EditKind;
  readonly rejected?: readonly string[];
}

function withEdits(project: Project, id: DocumentId, { edits, kind, rejected }: Edited): Project {
  // However it was made, a value that has a row is not removed too, and one spelled in several ways has one type.
  const { marks, visible, shown, oneValues } = inOneType({ ...edits, ...withListedBack(edits) });
  // A value marked again is no longer one the user keeps visible here.
  const keep = shown.filter((key) => !marks.some((mark) => markKey(mark) === key || rowKey(mark) === key));
  const documents = everyDocument(project).map((document): ProjectDocument => {
    if (document.id !== id) return document;
    const changed = { ...document, marks, visible, oneValues, shown: keep, rejected: rejected ?? document.rejected };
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

/** Restores a document's marks, visible places, kept-visible list and one value merges; each place keeps its latest link id, which is labelling data undo does not track. */
function restored(project: Project, id: DocumentId, { marks, visible, shown, oneValues }: Edits): Project {
  const now = everyDocument(project).find((document) => document.id === id);
  const linkIds = new Map([...(now?.marks ?? []), ...(now?.visible ?? [])].map((mark) => [mark.id, mark.linkId]));
  const linked = (list: readonly Mark[]) => list.map((mark) => ({ ...mark, linkId: linkIds.get(mark.id) ?? mark.linkId }));
  return withEdits(project, id, { edits: { marks: linked(marks), visible: linked(visible), shown, oneValues }, kind: "edit" });
}

/**
 * How an answer to proposals is kept. Hide is an edit, which starts a draft in an approved
 * document. Keep visible changes nothing a file is written from: in a document in review it is an
 * edit, a step of undo, and elsewhere a note, so an approved document stays approved and one not
 * started stays so.
 */
export const answerKind = (answer: ProposalAnswer, phase: Phase | undefined): EditKind => (answer === "hide" || phase === "review" ? "edit" : "note");

/**
 * A document's places after an answer to its proposals: Hide ticks every place of each value asked
 * about, those left visible before too, and its row reaches every place, and values that are one where they are hidden are one here; Keep visible adds the places made to the row their value has here, and the key of any other value to
 * `shown`, so it gets no row (docs/designs/phased-workbench.md, sections 5 and 9).
 */
function answered(document: ProjectDocument, { answer, answered: asked, marks: added }: Extract<SessionChange, { readonly type: "proposalsAnswered" }>): Edited {
  const { marks, visible, shown, oneValues } = document;
  // A place joins the row its value has here, also one with no place hidden, in that row's type.
  const typeOf = new Map([...visible, ...marks].map((mark) => [rowKey(mark), mark.type]));
  const made = answer === "keep" ? added.map((mark) => ({ ...mark, type: typeOf.get(rowKey(mark)) ?? mark.type })) : added;
  const proposals = valuesAsked(asked);
  const kind = answerKind(answer, phaseOf(document));
  if (answer === "keep") {
    const keys = new Set(proposals.map(({ key }) => key));
    const answers = (mark: Mark) => mark.asks === true && keys.has(itemKey(mark));
    const listed = new Set([...made, ...visible.filter(answers)].map(markKey));
    const left = visible.map((mark) => (answers(mark) ? withoutAsking(mark) : mark));
    return { edits: { marks, visible: [...left, ...made], shown: [...new Set([...shown, ...[...keys].filter((key) => !listed.has(key))])], oneValues }, kind };
  }
  // Every place of each value ticked, those left visible too, so none leaves the list unhidden.
  let rows: Places = withMarkedAgain({ marks, visible }, new Set(proposals.map(({ key }) => key)), "every");
  for (const { key } of proposals) rows = withValueTicked(rows, key);
  rows = { ...rows, marks: [...rows.marks, ...made.filter((mark) => !holds(rows.marks, mark.target))] };
  // One removed before, which comes back, was of the type it had then.
  const types = new Map(proposals.map(({ key, typeHere, type }) => [key, typeHere ?? type]));
  rows = onPlaces(rows, (mark) => types.has(rowKey(mark)), (mark) => ({ ...mark, type: types.get(rowKey(mark)) ?? mark.type })) ?? rows;
  let lists: ValueLists = { ...rows, oneValues };
  for (const { spelled, typeHere, type } of asked) if (spelled !== undefined) lists = withOneValue(lists, rowsHere(lists, spelled), spelled.main, typeHere ?? type);
  return { edits: { ...lists, shown }, kind };
}

/** The rows of `one`, a value spelled in several ways in another document, as `lists` is to have them: with what each is one value with here already. */
function rowsHere(lists: ValueLists, one: OneValue): readonly SpelledRow[] {
  const own = spelledRows(lists, one.rows.map(({ key }) => key));
  return [...one.rows.map(({ key, text, type }) => own.find((row) => row.key === key) ?? { key, text, type }), ...own.filter(({ key }) => !one.rows.some((row) => row.key === key))];
}

/** `rows` with each place that `isOne` tells of changed by `update`; undefined when there is none. */
function onPlaces(rows: Places, isOne: (mark: Mark) => boolean, update: (mark: Mark) => Mark): Places | undefined {
  if (![...rows.marks, ...rows.visible].some(isOne)) return undefined;
  const changed = (list: readonly Mark[]) => list.map((mark) => (isOne(mark) ? update(mark) : mark));
  return { marks: changed(rows.marks), visible: changed(rows.visible) };
}

/** `rows` with each row that a new mark of `made` joined of the mark's type, and reaching every place if any place of it does. */
function asOneRow(rows: Places, made: readonly Mark[]): Places {
  let one = rows;
  for (const { target, type } of made) {
    const row = rows.marks.find((mark) => mark.target === target);
    if (row === undefined) continue;
    const reach = reachesHere(rows, rowKey(row)) ? "here" : "every";
    one = onPlaces(one, (mark) => rowKey(mark) === rowKey(row), (mark) => ({ ...reaching(mark, reach), type })) ?? one;
  }
  return one;
}

/** The edit that `rows` make of `document`, keeping its kept-visible list, and its one value merges but for those given; none when they are undefined. */
const asEdit = (rows: Places | undefined, { shown, oneValues }: ProjectDocument, kind: EditKind = "edit", values: readonly OneValue[] = oneValues): Edited | undefined =>
  rows && { edits: { marks: rows.marks, visible: rows.visible, shown, oneValues: values }, kind };

/** A document's marks, visible places and kept-visible list after a mark command, or once its findings settled. */
function edited(document: ProjectDocument, change: SessionChange): Edited | undefined {
  const { marks, visible, oneValues } = document;
  switch (change.type) {
    case "markAdded": {
      const replaced = new Set(change.replaces);
      const keys = new Set(change.marks.map(itemKey));
      const before = withMarkedAgain({ marks: marks.filter((each) => !replaced.has(each.id)), visible }, keys, change.reach);
      const [first] = change.marks;
      return asEdit(asOneRow(withMarked(before, change.marks, change.reach), change.marks), document, "edit", first && valuesTyped(oneValues, keys, first.type));
    }
    case "markSpread":
      return asEdit(spreadHere(document, change), document);
    // A row the user ticks, types or spreads follows no more moves of the row it split off from.
    case "placesHidden": {
      const places = withHidden(document, change.places, change.hidden);
      const touched = new Set([...marks, ...visible].flatMap((mark) => (change.places.includes(mark.id) ? [rowKey(mark)] : [])));
      return asEdit(places && onItsOwn(places, (mark) => touched.has(rowKey(mark))), document);
    }
    case "reachSet": {
      const reached = change.rows.reduce((rows: Places, row) => withReach(rows, row, change.reach) ?? rows, { marks, visible });
      return asEdit(onItsOwn(reached, (mark) => change.rows.includes(rowKey(mark))), document);
    }
    case "markRetyped": {
      const isOne = (mark: Mark) => change.rows.includes(rowKey(mark));
      const retyped = onPlaces(document, isOne, (each) => ({ ...each, type: change.markType }));
      return asEdit(retyped && onItsOwn(retyped, isOne), document, "edit", valuesTyped(oneValues, change.rows, change.markType));
    }
    case "rowsShaped":
      return { edits: change.rows, kind: "edit", rejected: change.rows.rejected };
    case "removedFound": {
      // A value removed whole starts unticked also where the run finds it at a place no row had, or in a spelling that had none.
      const whole = removalsIn(visible).flatMap(({ by, rows }) => (change.again.has(by) ? rows.flatMap((row) => rowsWith(oneValues, row)) : []));
      const offered = asEdit(withOfferedAgain({ marks, visible }, change.again), document, "note");
      return offered && { ...offered, rejected: [...new Set([...document.rejected, ...whole])] };
    }
    case "proposalsAnswered":
      return answered(document, change);
    case "linked": {
      const linked = [...marks, ...visible].find(({ id }) => id === change.markId);
      return asEdit(linked && onPlaces(document, (mark) => itemKey(mark) === itemKey(linked), (each) => ({ ...each, linkId: change.linkId })), document, "note");
    }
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
    case "rowsShaped":
    case "removedFound":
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
