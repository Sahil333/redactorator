import type { Mode } from "../../../model/document";
import type { DocumentId, Project } from "../../../model/project";
import type { StandInTable } from "../../../model/standIns";
import type { SessionChange } from "../changes";
import { approval, type ApprovalPart } from "./approval";
import { detection, firstDetection, type DetectionPart } from "./detection";
import { documents, firstDocuments, type DocumentsPart } from "./documents";
import { findings, firstFindings, type FindingsPart } from "./findings";
import { history, withNoHistory, type HistoryPart, type StepTag } from "./history";
import { firstMarks, marks, type MarksPart } from "./marks";
import { firstOperation, operation, type OperationPart } from "./operation";
import { firstOcr, ocr, type OcrPart } from "./ocr";
import { kept, mode, output, warnings, type KeptPart, type OutputPart, type WarningsPart } from "./output";
import { firstStandIns, standIns, type StandInsPart } from "./standIns";
import { firstViewer, viewer, type ViewerPart } from "./viewer";

export interface SessionParts {
  /** The project record and its edit counters, with each document's undo and redo. */
  readonly record: HistoryPart<MarksPart>;
  readonly operation: OperationPart;
  readonly viewer: ViewerPart;
  readonly output: OutputPart | undefined;
  readonly kept: KeptPart;
  readonly warnings: WarningsPart;
  readonly mode: Mode;
  readonly approval: ApprovalPart | undefined;
  readonly documents: DocumentsPart;
  readonly detection: DetectionPart;
  readonly findings: FindingsPart;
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
  findings: firstFindings,
  standIns: firstStandIns(table),
  ocr: firstOcr,
});

/** The document an undoable record changes, and what its step undoes. A label change, and a confirm that only rejects, are not undone. */
function isUndoable(change: SessionChange): { readonly document: DocumentId; readonly tag: StepTag } | undefined {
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
}

const record = history(marks, isUndoable);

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
    findings: findings(parts.findings, change),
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
