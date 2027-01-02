import type { EditStep, ProposalStep, ReviewStep } from "../../../api/state";
import type { Mode } from "../../../model/document";
import { byPlace, rowKey, type Mark } from "../../../model/marks";
import { sharedValues } from "../../../model/acrossFiles";
import { mainText, oneValueOf } from "../../../model/oneValues";
import { everyDocument, phaseOf, type DocumentId, type Project } from "../../../model/project";
import { withOfferedAgain } from "../../../model/removals";
import { spreadHere } from "../../../model/spread";
import type { StandInTable } from "../../../model/standIns";
import type { Edits, ReviewEdits, SessionChange } from "../changes";
import { approval, type ApprovalPart } from "./approval";
import { autoQueue, firstAutoQueue, type AutoQueuePart } from "./autoQueue";
import { detection, firstDetection, type DetectionPart } from "./detection";
import { documents, firstDocuments, type DocumentsPart } from "./documents";
import { findings, firstFindings, reviewKeeping, type FindingsPart } from "./findings";
import { history, withNoHistory, withoutRedo, withWholeSteps, type HistoryPart, type Keeping } from "./history";
import { answerKind, firstMarks, marks, type MarksPart } from "./marks";
import { firstOperation, operation, type OperationPart } from "./operation";
import { firstOcr, ocr, type OcrPart } from "./ocr";
import { firstProposals, proposals, type ProposalsPart } from "./proposals";
import { firstReviewed, kept, mode, output, reviewed, shownVersion, warnings, type KeptPart, type OutputPart, type ReviewedPart, type ShownVersionPart, type WarningsPart } from "./output";
import { firstStandIns, standIns, type StandInsPart } from "./standIns";
import { firstUndoOrder, undoOrder, type UndoOrderPart } from "./undoOrder";
import { firstViewer, viewer, type ViewerPart } from "./viewer";
import { waiting, type WaitingPart } from "./waiting";

export interface SessionParts {
  /** The project record and its edit counters, with each document's undo and redo. */
  readonly record: HistoryPart<MarksPart, Edits, MarkStep>;
  readonly operation: OperationPart;
  readonly viewer: ViewerPart;
  readonly output: OutputPart | undefined;
  /** A version's kept file the PDF worker holds as its output, to draw. */
  readonly shownVersion: ShownVersionPart;
  readonly kept: KeptPart;
  readonly reviewed: ReviewedPart;
  readonly warnings: WarningsPart;
  readonly mode: Mode;
  readonly approval: ApprovalPart | undefined;
  readonly documents: DocumentsPart;
  readonly detection: DetectionPart;
  readonly autoQueue: AutoQueuePart;
  /** Each document's open findings reviews, with the undo and redo of each document's reviews. */
  readonly findings: HistoryPart<FindingsPart, ReviewEdits, ReviewStep>;
  /** The order of the steps in `record` and `findings`. */
  readonly undoOrder: UndoOrderPart;
  readonly standIns: StandInsPart;
  readonly ocr: OcrPart;
  readonly proposals: ProposalsPart;
  readonly waiting: WaitingPart;
}

export const firstParts = (project: Project, table: StandInTable | "unreadable", waiting: WaitingPart): SessionParts => ({
  record: withNoHistory(firstMarks(project)),
  operation: firstOperation,
  viewer: firstViewer,
  output: undefined,
  shownVersion: undefined,
  kept: new Map(),
  reviewed: firstReviewed,
  warnings: new Map(),
  mode: "redact",
  approval: undefined,
  documents: firstDocuments,
  detection: firstDetection,
  autoQueue: firstAutoQueue,
  findings: withNoHistory(firstFindings),
  undoOrder: firstUndoOrder,
  standIns: firstStandIns(table),
  ocr: firstOcr,
  proposals: firstProposals,
  waiting,
});

/** What a step of a document's marks undoes: a change of them by the user, or an answer to its proposals. */
type MarkStep = EditStep | ProposalStep;

const documentIn = ({ project }: MarksPart, id: DocumentId) => everyDocument(project).find((each) => each.id === id);

/** What a step on `mark`'s value in `document` says of it: the value, by its main spelling where it has several, unless it is a box, and the mark. */
function named(mark: Mark, part: MarksPart, document: DocumentId): Pick<EditStep, "kind" | "text" | "key" | "mark"> {
  const one = oneValueOf(sharedValues(part.project, documentIn(part, document)), rowKey(mark));
  return { kind: "edit", mark: mark.id, ...(mark.target.kind === "text" && { text: one === undefined ? mark.target.text : mainText(one), key: one?.main ?? rowKey(mark) }) };
}

/** The first place, in page order, hidden or left visible, of the item in `document` that `isOne` tells one of. */
function firstOf(part: MarksPart, document: DocumentId, isOne: (mark: Mark) => boolean): Mark | undefined {
  const found = documentIn(part, document);
  const places = [...(found?.marks ?? []), ...(found?.visible ?? [])];
  const one = places.find(isOne);
  return one && places.filter((mark) => rowKey(mark) === rowKey(one)).toSorted(byPlace)[0];
}

type MarkEdit = Extract<SessionChange, { readonly type: "markAdded" | "markRetyped" | "placesHidden" | "reachSet" }>;

/** The words of a tick's step: of one place, or of every row of the document. */
function tickStep({ document, places: [id], hidden, isAll }: Extract<MarkEdit, { readonly type: "placesHidden" }>, before: MarksPart): EditStep | undefined {
  const first = firstOf(before, document, (mark) => mark.id === id);
  if (first === undefined) return undefined;
  if (isAll === true) return { kind: "edit", mark: first.id, change: hidden ? "allTicked" : "allUnticked" };
  return { ...named(first, before, document), mark: id ?? first.id, change: hidden ? "ticked" : "unticked" };
}

/** The words of the step a change of `document`'s marks makes: a new mark's come from the change, the others' from the places before it. */
function editStep(change: MarkEdit, before: MarksPart): EditStep | undefined {
  switch (change.type) {
    case "markAdded": {
      const [first] = change.marks;
      return first && { ...named(first, before, change.document), change: "marked", marks: change.marks.length };
    }
    case "placesHidden":
      return tickStep(change, before);
    case "reachSet": {
      const first = firstOf(before, change.document, (mark) => change.rows.includes(rowKey(mark)));
      return first && { ...named(first, before, change.document), change: "reach", reach: change.reach };
    }
    case "markRetyped": {
      const first = firstOf(before, change.document, (mark) => change.rows.includes(rowKey(mark)));
      return first && { ...named(first, before, change.document), change: "type" };
    }
  }
}

/**
 * The step an answer to proposals makes, when it is an edit (`marks.ts:answerKind`). Its words
 * name the value when it is one and has text.
 */
function answerStep(change: Extract<SessionChange, { readonly type: "proposalsAnswered" }>, before: MarksPart): ProposalStep | undefined {
  const document = documentIn(before, change.document);
  if (answerKind(change.answer, document && phaseOf(document)) === "note") return undefined;
  const [one, ...more] = change.answered;
  const [first] = change.marks;
  return { kind: "proposal", answer: change.answer, values: change.answered.length, ...(one !== undefined && more.length === 0 && one.image === undefined && { text: one.text }), ...(first && { mark: first.id }) };
}

/**
 * How a document's marks keep their undo and redo: a step keeps its `marks`, `visible`, `shown` and `oneValues`. A label
 * change is not undone. An approval can't be undone, so it ends the document's history, and so do
 * findings that settle as a new run starts: an older step would bring back marks without the settled
 * ones. Placing a document's marks again, or removing it, ends its history too: snapshots from
 * before would bring back marks at offsets this build no longer reads, or, for a removed document, the marks of a document gone; a file added again under its id
 * starts afresh.
 */
const marksKeeping: Keeping<MarksPart, Edits, MarkStep> = {
  stepping: (change) => (change.type === "undo" || change.type === "redo" ? { document: change.document, direction: change.type } : undefined),
  undoable(change, before) {
    switch (change.type) {
      case "markAdded":
      case "markRetyped":
      case "placesHidden":
      case "reachSet": {
        const tag = editStep(change, before);
        return tag && { document: change.document, tag };
      }
      case "rowsShaped":
        return change.step && { document: change.document, tag: change.step, ...(change.join !== undefined && { join: change.join }) };
      case "proposalsAnswered": {
        const tag = answerStep(change, before);
        return tag && { document: change.document, tag };
      }
      default:
        return undefined;
    }
  },
  snapshot(part, id) {
    const document = documentIn(part, id);
    return { marks: document?.marks ?? [], visible: document?.visible ?? [], shown: document?.shown ?? [], oneValues: document?.oneValues ?? [] };
  },
  restored: (document, edits) => ({ type: "restored", document, ...edits }),
  // A new mark's other places are found after it lands: they belong to its step, whatever was done since. And what a run found of a removed value is in the list from then on, whichever step undo goes to.
  amended(change) {
    if (change.type === "markSpread") return { document: change.document, amend: (edits) => ({ ...edits, ...spreadHere(edits, change) }) };
    return change.type === "removedFound" ? { document: change.document, amend: (edits) => withOfferedAgain(edits, change.again) } : undefined;
  },
  ends: (change) =>
    change.type === "approved" || change.type === "findingsSettled" || change.type === "draftDiscarded" || change.type === "reanchored" || change.type === "documentRemoved" ? [change.document] : [],
};

const marksHistory = history(marks, marksKeeping);
const reviewHistory = history(findings, reviewKeeping);

/** The marks, the findings reviews and the order of their steps after `change`: a new step in either history clears what could be redone in both, and no half of a step is left alone. */
function histories({ record, findings, undoOrder: order }: SessionParts, change: SessionChange): Pick<SessionParts, "record" | "findings" | "undoOrder"> {
  const marked = marksHistory(record, change, order.counter);
  const reviewing = reviewHistory(findings, change, order.counter);
  const marks = reviewing.step?.isNew ? withoutRedo(marked.part, reviewing.step.document) : marked.part;
  const reviews = marked.step?.isNew ? withoutRedo(reviewing.part, marked.step.document) : reviewing.part;
  const [wholeMarks, wholeReviews] = "document" in change ? withWholeSteps(marks, reviews, findings, change.document) : [marks, reviews];
  return {
    record: wholeMarks,
    findings: wholeReviews,
    undoOrder: undoOrder(order, change, marked.step !== undefined || (reviewing.step !== undefined && reviewing.step.isHalf !== true)),
  };
}

export function session(parts: SessionParts, change: SessionChange): SessionParts {
  const next = {
    ...histories(parts, change),
    operation: operation(parts.operation, change),
    viewer: viewer(parts.viewer, change),
    output: output(parts.output, change),
    shownVersion: shownVersion(parts.shownVersion, change),
    kept: kept(parts.kept, change),
    reviewed: reviewed(parts.reviewed, change),
    warnings: warnings(parts.warnings, change),
    mode: mode(parts.mode, change),
    approval: approval(parts.approval, change),
    documents: documents(parts.documents, change),
    detection: detection(parts.detection, change),
    autoQueue: autoQueue(parts.autoQueue, change),
    standIns: standIns(parts.standIns, change),
    ocr: ocr(parts.ocr, change),
    proposals: proposals(parts.proposals, change),
    waiting: waiting(parts.waiting, change),
  };
  const same =
    next.record === parts.record &&
    next.operation === parts.operation &&
    next.viewer === parts.viewer &&
    next.output === parts.output &&
    next.shownVersion === parts.shownVersion &&
    next.kept === parts.kept &&
    next.reviewed === parts.reviewed &&
    next.warnings === parts.warnings &&
    next.mode === parts.mode &&
    next.approval === parts.approval &&
    next.documents === parts.documents &&
    next.detection === parts.detection &&
    next.autoQueue === parts.autoQueue &&
    next.findings === parts.findings &&
    next.undoOrder === parts.undoOrder &&
    next.standIns === parts.standIns &&
    next.ocr === parts.ocr &&
    next.proposals === parts.proposals &&
    next.waiting === parts.waiting;
  return same ? parts : next;
}
