import type { ReviewStep, UndoStep } from "../../../api/state";
import type { Mode } from "../../../model/document";
import { everyDocument, type Project } from "../../../model/project";
import { spreadHere } from "../../../model/spread";
import type { StandInTable } from "../../../model/standIns";
import type { Edits, ReviewEdits, SessionChange } from "../changes";
import { approval, type ApprovalPart } from "./approval";
import { detection, firstDetection, type DetectionPart } from "./detection";
import { documents, firstDocuments, type DocumentsPart } from "./documents";
import { findings, firstFindings, reviewKeeping, type FindingsPart } from "./findings";
import { history, withNoHistory, type HistoryPart, type Keeping } from "./history";
import { firstMarks, marks, type MarksPart } from "./marks";
import { firstOperation, operation, type OperationPart } from "./operation";
import { firstOcr, ocr, type OcrPart } from "./ocr";
import { kept, mode, output, warnings, type KeptPart, type OutputPart, type WarningsPart } from "./output";
import { firstStandIns, standIns, type StandInsPart } from "./standIns";
import { firstViewer, viewer, type ViewerPart } from "./viewer";

export interface SessionParts {
  /** The project record and its edit counters, with each document's undo and redo. */
  readonly record: HistoryPart<MarksPart, Edits, MarkStep>;
  readonly operation: OperationPart;
  readonly viewer: ViewerPart;
  readonly output: OutputPart | undefined;
  readonly kept: KeptPart;
  readonly warnings: WarningsPart;
  readonly mode: Mode;
  readonly approval: ApprovalPart | undefined;
  readonly documents: DocumentsPart;
  readonly detection: DetectionPart;
  /** Each document's open findings reviews, with the undo and redo of each document's reviews. */
  readonly findings: HistoryPart<FindingsPart, ReviewEdits, ReviewStep>;
  readonly standIns: StandInsPart;
  readonly ocr: OcrPart;
}

export const firstParts = (project: Project, table: StandInTable | "unreadable"): SessionParts => ({
  record: withNoHistory(firstMarks(project)),
  operation: firstOperation,
  viewer: firstViewer,
  output: undefined,
  kept: new Map(),
  warnings: new Map(),
  mode: "redact",
  approval: undefined,
  documents: firstDocuments,
  detection: firstDetection,
  findings: withNoHistory(firstFindings),
  standIns: firstStandIns(table),
  ocr: firstOcr,
});

/** What a step of a document's marks undoes: an edit, or the marks a run's Accept made, with its counts. */
type MarkStep = Exclude<UndoStep, ReviewStep>;

/**
 * How a document's marks keep their undo and redo: a step keeps its `marks` and `shown`. A label
 * change, and a confirm that only rejects, are not undone. An approval can't be undone, so it ends
 * the history of every document it changed; placing a document's marks again, or removing it, ends
 * its history too: snapshots from before would bring back marks at offsets this build no longer
 * reads, or, for a removed document, the marks of a document gone; a file added again under its id
 * starts afresh.
 */
const marksKeeping: Keeping<MarksPart, Edits, MarkStep> = {
  stepping: (change) => (change.type === "undo" || change.type === "redo" ? { document: change.document, direction: change.type } : undefined),
  undoable(change) {
    switch (change.type) {
      case "markAdded":
      case "markRetyped":
      case "markRemoved":
      case "keptHere":
        return { document: change.document, tag: { kind: "edit" } };
      case "findingsApplied":
        return change.marks.length === 0
          ? undefined
          : { document: change.document, tag: { kind: "findings", run: change.run, values: change.accepted.length, marks: change.marks.length } };
      default:
        return undefined;
    }
  },
  snapshot({ project }, id) {
    const document = everyDocument(project).find((each) => each.id === id);
    return { marks: document?.marks ?? [], shown: document?.shown ?? [] };
  },
  restored: (document, edits) => ({ type: "restored", document, ...edits }),
  // A new mark's other places are found after it lands: they belong to its step, whatever was done since.
  amended: (change) => (change.type === "markSpread" ? { document: change.document, amend: (edits) => ({ ...edits, marks: spreadHere(edits.marks, change) ?? edits.marks }) } : undefined),
  ends(change) {
    if (change.type === "approved") return change.changedDocuments;
    return change.type === "reanchored" || change.type === "documentRemoved" ? [change.document] : [];
  },
};

const record = history(marks, marksKeeping);
const review = history(findings, reviewKeeping);

export function session(parts: SessionParts, change: SessionChange): SessionParts {
  const next = {
    record: record(parts.record, change),
    operation: operation(parts.operation, change),
    viewer: viewer(parts.viewer, change),
    output: output(parts.output, change),
    kept: kept(parts.kept, change),
    warnings: warnings(parts.warnings, change),
    mode: mode(parts.mode, change),
    approval: approval(parts.approval, change),
    documents: documents(parts.documents, change),
    detection: detection(parts.detection, change),
    findings: review(parts.findings, change),
    standIns: standIns(parts.standIns, change),
    ocr: ocr(parts.ocr, change),
  };
  const same =
    next.record === parts.record &&
    next.operation === parts.operation &&
    next.viewer === parts.viewer &&
    next.output === parts.output &&
    next.kept === parts.kept &&
    next.warnings === parts.warnings &&
    next.mode === parts.mode &&
    next.approval === parts.approval &&
    next.documents === parts.documents &&
    next.detection === parts.detection &&
    next.findings === parts.findings &&
    next.standIns === parts.standIns &&
    next.ocr === parts.ocr;
  return same ? parts : next;
}
