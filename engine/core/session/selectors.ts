import type { DocumentDetection, DocumentStatus, SessionState, StageReview, StandInRow, ToApprove, UndoStep } from "../../api/state";
import { stages, type Stage } from "../../model/detection";
import { everyDocument, joined, type DocumentId, type ProjectDocument } from "../../model/project";
import { rowKey, type Mark } from "../../model/marks";
import { keyOf } from "../../model/match";
import { isRemoved } from "../../model/removals";
import { sharedValues } from "../../model/acrossFiles";
import { mainSpelling, type OneValue } from "../../model/oneValues";
import { listedFindings } from "../../model/rows";
import { spellings, writtenWith, type StandIn, type StandInTable } from "../../model/standIns";
import { markedValues, type StretchValue } from "../../model/stretches";
import { hidingValues } from "../../model/versions";
import { gate, type SessionView } from "./gate";
import type { OutputTag } from "./changes";
import { settledDocument } from "./settled";
import { agreedReviews, type OpenReviews } from "./slices/findings";
import type { OutputPart } from "./slices/output";
import { stepsOf, type HistoryPart } from "./slices/history";
import { proposalsIn } from "./slices/proposals";

/**
 * The number undo and redo stop at in `document`: while a run goes on it, steps with that number or
 * a lower one, from before the run, are out of reach (docs/designs/phased-workbench.md, section 6).
 */
function limitOn({ parts }: SessionView, document: DocumentId): number {
  return parts.detection.get(document)?.run.state === "running" ? (parts.undoOrder.limits.get(document) ?? 0) : 0;
}

/**
 * The step undo, or redo, on `document` acts on next, the marks' or the findings review's, with the
 * gate's command for it: undo takes the higher number of the two histories' next ones, redo the
 * lower. A step of a row with marks and findings has a half in each, of one number: the marks' names
 * it, and `isBoth` says that the review's goes with it. Undefined when there is none, or none above the limit.
 */
export function nextStep(view: SessionView, document: DocumentId, direction: "undo" | "redo"): { readonly command: "history" | "reviewHistory"; readonly tag: UndoStep; readonly number: number; readonly isBoth?: true } | undefined {
  const limit = limitOn(view, document);
  const nextIn = <T>(part: HistoryPart<unknown, unknown, T>) => {
    const { past, future } = stepsOf(part, document);
    const step = (direction === "undo" ? past : future).at(-1);
    return step !== undefined && step.number > limit ? step : undefined;
  };
  const marked = nextIn(view.parts.record);
  const reviewed = nextIn(view.parts.findings);
  if (reviewed !== undefined && marked !== undefined && reviewed.number === marked.number) return { command: "history", tag: marked.tag, number: marked.number, isBoth: true };
  const isReviews = reviewed !== undefined && (marked === undefined || (reviewed.number > marked.number) === (direction === "undo"));
  if (isReviews) return { command: "reviewHistory", tag: reviewed.tag, number: reviewed.number };
  return marked && { command: "history", tag: marked.tag, number: marked.number };
}

/** The table of stand-ins' revision a file made now in the Session's mode depends on: none in Redact. */
const outputRevision = ({ mode, standIns }: SessionView["parts"]): number => (mode === "pseudonymise" ? standIns.revision : 0);

const isSameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((each, at) => each === b[at]);

/** The one value merges a file of `document` made now in the Session's mode goes by: none in Redact. */
function outputMerges({ mode, record }: SessionView["parts"], document: DocumentId): OutputTag["merges"] {
  const { project } = record.present;
  return mode === "pseudonymise" ? sharedValues(project, everyDocument(project).find(({ id }) => id === document)) : [];
}

/**
 * Whether a file made from `tag` is what would be made now: for the open document, from its marks
 * and kept-visible list (by its edit count) and its findings (by their count), the appearance (by identity, so choosing one again
 * does not match), the mode, and in Pseudonymise the table's revision and the merges that hold in it. Once the PDF worker stops,
 * no file can be trusted.
 */
function matches(tag: OutputTag, { worker, settings, parts }: SessionView): boolean {
  const { document, edits, reviewed, appearance, mode, revision, merges } = tag;
  return (
    worker.status !== "stopped" &&
    parts.viewer.handle?.document === document &&
    (parts.record.present.edits.get(document) ?? 0) === edits &&
    (parts.reviewed.get(document) ?? 0) === reviewed &&
    settings.appearance === appearance &&
    parts.mode === mode &&
    outputRevision(parts) === revision &&
    isSameList(outputMerges(parts, document), merges)
  );
}

/** The output while it still matches what it was written from. */
export function validOutput(view: SessionView): OutputPart | undefined {
  const { output } = view.parts;
  return output !== undefined && matches(output.tag, view) ? output : undefined;
}

/** The file kept for the open document while it still matches what it was written from, so it need not be made again. */
export function keptFile(view: SessionView): OutputPart | undefined {
  const document = view.parts.viewer.handle?.document;
  const file = document === undefined ? undefined : view.parts.kept.get(document);
  return file !== undefined && matches(file.tag, view) ? file : undefined;
}

/** The documents undo, or redo, can act on now: there is a step to take and the gate allows it. */
function steppable(view: SessionView, direction: "undo" | "redo"): ReadonlySet<DocumentId> {
  const documents = new Set<DocumentId>();
  for (const document of new Set([...view.parts.record.steps.keys(), ...view.parts.findings.steps.keys()])) {
    const next = nextStep(view, document, direction);
    if (next !== undefined && gate(view, next.command, document) === undefined) documents.add(document);
  }
  return documents;
}

/** What the gate allows now: for the open document, and for undo and redo per document, since they need none open. */
function can(view: SessionView): SessionState["can"] {
  const document = view.parts.viewer.handle?.document;
  const allows = (command: Parameters<typeof gate>[1]) => gate(view, command, document) === undefined;
  const opened = document !== undefined;
  return {
    mark: opened && allows("add"),
    answer: opened && allows("answer"),
    undo: steppable(view, "undo"),
    redo: steppable(view, "redo"),
    apply: allows("apply"),
    approve: opened && allows("approve"),
    add: allows("addDocuments"),
    switchDocument: allows("open"),
    restore: allows("restore"),
  };
}

/** The ids of a document's places in the list: hidden, or left visible and not removed. */
const listedIds = (document: Pick<ProjectDocument, "marks" | "visible"> | undefined): ReadonlySet<Mark["id"]> => new Set([...(document?.marks ?? []), ...(document?.visible.filter((mark) => !isRemoved(mark)) ?? [])].map(({ id }) => id));

/** Each document's status, with lost places only while the document's list still has them. */
function documentStatus({ parts }: SessionView): ReadonlyMap<DocumentId, DocumentStatus> {
  const documents = everyDocument(parts.record.present.project);
  return new Map(
    [...parts.documents].map(([id, status]) => {
      const marks = listedIds(documents.find((document) => document.id === id));
      const lost = status.lost.filter((mark) => marks.has(mark));
      return [id, lost.length === status.lost.length ? status : { ...status, lost }];
    }),
  );
}

/** The values of a document's stretches, as `markedValues` gives them: by the merges that hold in it, and each by itself. */
interface MarkedValues {
  readonly merged: readonly (StretchValue | undefined)[];
  readonly alone: readonly (StretchValue | undefined)[];
}

function valuesByMerges(marks: readonly Mark[], shared: readonly OneValue[]): MarkedValues {
  const merged = markedValues(marks, shared);
  return { merged, alone: shared.length === 0 ? merged : markedValues(marks, []) };
}

// A document is a new object whenever its marks change, and the state is built again on every
// change of any part, so each document's values are worked out once for it and the merges that hold in it.
const markedByDocument = new WeakMap<ProjectDocument, { readonly shared: readonly OneValue[]; readonly values: MarkedValues }>();

function valuesOfMarks(document: ProjectDocument, shared: readonly OneValue[]): MarkedValues {
  const known = markedByDocument.get(document);
  if (known !== undefined && isSameList(known.shared, shared)) return known.values;
  const values = valuesByMerges(document.marks, shared);
  markedByDocument.set(document, { shared, values });
  return values;
}

/**
 * The stand-in of each of `document`'s stretches, its ticked findings' among them, leaving out its lost marks: from its
 * marks, and for marks that partly overlap, by the value found the last time stand-ins were
 * given to it, while it has as many stretches as it had then (P15). While a run goes on it, those
 * its last file was made from, as the findings grow with each page and the file does not. An approved document
 * whose kept file went out before a value was merged keeps the one that file has.
 */
function documentStandIns({ parts }: SessionView, recorded: ProjectDocument, table: StandInTable): StandIn[] {
  const found = parts.standIns.found.get(recorded.id);
  const standInOf = (value: StretchValue | undefined) => value && writtenWith(table, value);
  if (parts.detection.get(recorded.id)?.run.state === "running" && found !== undefined) return found.flatMap((value) => standInOf(value) ?? []);
  const document = settledDocument(parts, recorded);
  const shared = sharedValues(parts.record.present.project, document);
  const lost = new Set(parts.documents.get(document.id)?.lost);
  const { merged, alone } = lost.size === 0 ? valuesOfMarks(document, shared) : valuesByMerges(document.marks.filter((mark) => !lost.has(mark.id)), shared);
  const last = found?.length === merged.length ? found : [];
  const kept = new Set(recorded.draft === undefined ? parts.standIns.kept.get(recorded.id)?.get(recorded.versions.at(-1)?.number ?? 0) : []);
  return merged.flatMap((value, index) => {
    const own = standInOf(alone[index] ?? last[index]);
    return (own !== undefined && kept.has(own) ? own : standInOf(value ?? last[index])) ?? [];
  });
}

const outOfDateOnce = new WeakMap<MarkedValues, { readonly table: StandInTable; readonly kept: readonly StandIn[]; readonly isOutOfDate: boolean }>();

/** Whether an approved document's kept file has a stand-in its next one would not; not where a value of it can't be told now. */
function isOutOfDate({ parts }: SessionView, document: ProjectDocument): boolean {
  const { table } = parts.standIns;
  const kept = document.draft === undefined ? parts.standIns.kept.get(document.id)?.get(document.versions.at(-1)?.number ?? 0) : undefined;
  if (kept === undefined || table === "unreadable" || (parts.documents.get(document.id)?.lost ?? []).length > 0) return false;
  const values = valuesOfMarks(document, sharedValues(parts.record.present.project, document));
  const known = outOfDateOnce.get(values);
  if (known?.table === table && known.kept === kept) return known.isOutOfDate;
  const written = new Set(values.merged.map((value) => value && writtenWith(table, value)));
  const isOutOfDate = !values.merged.includes(undefined) && kept.some((standIn) => !written.has(standIn));
  outOfDateOnce.set(values, { table, kept, isOutOfDate });
  return isOutOfDate;
}

/** The spellings of each stand-in that a merge is written with, where some document hides them, its main one first, with those the table has. */
function withMergedSpellings({ parts }: SessionView, table: StandInTable): ReadonlyMap<StandIn, StandInRow["spellings"]> {
  const { project } = parts.record.present;
  const shared = sharedValues(project);
  const merged = new Map<StandIn, StandInRow["spellings"]>();
  if (shared.length === 0) return merged;
  const hidden = new Set(joined(project).flatMap((document) => settledDocument(parts, document).marks.map(rowKey)));
  for (const one of shared) {
    const values = one.rows.map(({ key: row, text }) => ({ row, type: one.type, key: keyOf(text), text }));
    const [first] = values;
    const standIn = first && writtenWith(table, mainSpelling([one], first));
    if (standIn === undefined) continue;
    const inMerge = new Set(values.map(({ key }) => key));
    const shown = values.filter(({ row }) => row === one.main || hidden.has(row)).toSorted((a, b) => Number(b.row === one.main) - Number(a.row === one.main));
    merged.set(standIn, [...shown.map(({ key, text }) => ({ key, text, isMerged: true as const })), ...spellings(table, standIn).filter(({ key }) => !inMerge.has(key))]);
  }
  return merged;
}

/** The Stand-ins tab's rows: each stand-in some document's value is written with, in the order given, with how far it reaches. */
function standInRows(view: SessionView): SessionState["standIns"] {
  const { table } = view.parts.standIns;
  if (table === "unreadable") return "unreadable";
  if (view.parts.mode === "redact") return [];
  const reach = new Map<StandIn, { readonly places: number; readonly documents: ReadonlySet<DocumentId> }>();
  const merged = withMergedSpellings(view, table);
  for (const document of joined(view.parts.record.present.project)) {
    for (const standIn of documentStandIns(view, document, table)) {
      const { places = 0, documents = new Set<DocumentId>() } = reach.get(standIn) ?? {};
      reach.set(standIn, { places: places + 1, documents: new Set([...documents, document.id]) });
    }
  }
  return table.given.flatMap(({ standIn, type }) => {
    const at = reach.get(standIn);
    return at === undefined ? [] : [{ standIn, spellings: merged.get(standIn) ?? spellings(table, standIn), type, reach: { places: at.places, documents: at.documents.size } }];
  });
}

/** Each stage's value of `of`. */
const byStage = <T>(of: (stage: Stage) => T): Record<Stage, T> => ({ patterns: of("patterns"), model: of("model") });

// The state is built again on every change of any part, so what a document's reviews list is worked out once for its record and its findings.
const listedOnce = new WeakMap<OpenReviews, { readonly marks: readonly Mark[]; readonly lost: readonly number[] | undefined; readonly reviews: DocumentDetection["reviews"] }>();

/** The published part of each stage's open findings review on `document`: its findings with the places the list has (`rows.ts`). */
function reviewsOf({ parts }: SessionView, { id, marks }: ProjectDocument): DocumentDetection["reviews"] {
  const open = parts.findings.present.get(id);
  if (open === undefined) return {};
  const lost = parts.documents.get(id)?.lost;
  const known = listedOnce.get(open);
  if (known?.marks === marks && known.lost === lost) return known.reviews;
  const shown = agreedReviews(open);
  const listed = new Map(listedFindings(stages.flatMap((stage) => shown[stage]?.findings ?? []), { marks, lost: new Set(lost) }).map((finding) => [finding.key, finding]));
  const reviews: Partial<Record<Stage, StageReview>> = {};
  for (const stage of stages) {
    const review = shown[stage];
    if (review === undefined) continue;
    const { run, findings, ended, notSearched, parts } = review;
    reviews[stage] = { run, findings: findings.flatMap(({ key }) => listed.get(key) ?? []), notSearched, ...(ended !== undefined && { ended }), ...(parts !== undefined && { parts }) };
  }
  listedOnce.set(open, { marks, lost, reviews });
  return reviews;
}

/** Auto mode on `document`: its run, each stage's findings review and notice about its last run, and what the gate allows. */
function documentDetection(view: SessionView, record: ProjectDocument): DocumentDetection {
  const document = record.id;
  const { run, notices } = view.parts.detection.get(document) ?? { run: { state: "idle" }, notices: {} };
  const nextUndo = nextStep(view, document, "undo")?.tag;
  const nextRedo = nextStep(view, document, "redo")?.tag;
  const limit = limitOn(view, document);
  const waiting = view.parts.autoQueue.waiting.findIndex((queued) => queued.document === document) + 1;
  const allows = (command: Parameters<typeof gate>[1], stage?: Stage) => gate(view, command, document, stage) === undefined;
  return {
    run,
    ...(waiting > 0 && { waiting }),
    reviews: reviewsOf(view, record),
    notices,
    ...(nextUndo === undefined ? {} : { nextUndo }),
    ...(nextRedo === undefined ? {} : { nextRedo }),
    earlierSteps: stepsOf(view.parts.record, document).past.some(({ number }) => number <= limit),
    can: {
      run: gate(view, "run", document) ?? true,
      stop: (run.state === "running" || waiting > 0) && allows("stop"),
      dismiss: byStage((stage) => allows("dismissNotice", stage)),
    },
  };
}

/** The reading queue as the app shows it: each document in the order it is read, and why the queue stopped. */
function ocrState({ ocr }: SessionView["parts"]): SessionState["ocr"] {
  const documents = ocr.order.map((id) => {
    const { done = 0, of = 0 } = ocr.progress.get(id) ?? {};
    const state = ocr.stopped !== undefined ? "stopped" : ocr.reading !== id ? "waiting" : ocr.paused ? "paused" : "reading";
    return { id, state, page: Math.min(of, done + 1), of } as const;
  });
  if (ocr.stopped === undefined) return { documents };
  return { documents, stopped: ocr.stopped, ...(ocr.interrupted && { interrupted: ocr.interrupted }) };
}

/** Each joined document's proposals, from its first search on, as they stand with its ticked findings hidden. */
function proposalsState({ parts }: SessionView): SessionState["proposals"] {
  const { project } = parts.record.present;
  return new Map(joined(project).flatMap((document) => {
    // With nothing hidden in the project there is nothing to propose, and no need to settle at each page a run reads.
    const found = proposalsIn(project, project.hidden.length === 0 ? document : settledDocument(parts, document), parts.proposals);
    return found === undefined ? [] : [[document.id, found] as const];
  }));
}

const valuesByDocument = new WeakMap<ProjectDocument, { readonly shared: readonly OneValue[]; readonly values: number }>();

/** How many values of `document` hide a place, by the merges that hold in it. */
function valuesIn(document: ProjectDocument, shared: readonly OneValue[]): number {
  const known = valuesByDocument.get(document);
  if (known !== undefined && isSameList(known.shared, shared)) return known.values;
  const values = hidingValues({ marks: document.marks, oneValues: shared });
  valuesByDocument.set(document, { shared, values });
  return values;
}

/** What approving `document` would come to (`ToApprove`). */
function toApprove({ parts }: SessionView, document: ProjectDocument): ToApprove {
  const settled = parts.detection.get(document.id)?.run.state === "running" ? document : settledDocument(parts, document);
  const lost = parts.documents.get(document.id)?.lost ?? [];
  const listed = lost.length === 0 ? undefined : listedIds(settled);
  return { values: valuesIn(settled, sharedValues(parts.record.present.project, settled)), lost: lost.filter((id) => listed?.has(id)).length };
}

/** The open Session's part of the published state. */
export function sessionState(view: SessionView, folder: string): SessionState {
  const { project } = view.parts.record.present;
  const { handle } = view.parts.viewer;
  const document = handle && joined(project).find(({ id }) => id === handle.document);
  const valid = validOutput(view);
  const { approval } = view.parts;
  const approveRefused = document === undefined ? undefined : gate(view, "approve", document.id);
  return {
    project,
    folder,
    waiting: view.parts.waiting,
    save: view.parts.operation.save,
    operation: view.parts.operation.operation,
    adding: view.parts.operation.adding,
    ...(approval === undefined ? {} : { approval: approval.plan }),
    ...(handle === undefined ? {} : { open: handle }),
    mode: view.parts.mode,
    ...(valid === undefined ? {} : { output: valid.shown, writtenMarks: valid.marks, writtenStandIns: valid.written }),
    ...(view.parts.shownVersion === undefined ? {} : { shownVersion: view.parts.shownVersion }),
    warnings: view.parts.warnings,
    standIns: standInRows(view),
    outOfDate: new Set(joined(project).flatMap((each) => (isOutOfDate(view, each) ? [each.id] : []))),
    can: can(view),
    proposals: proposalsState(view),
    toApprove: new Map(joined(project).map((each) => [each.id, toApprove(view, each)])),
    ...(approveRefused === undefined ? {} : { approveRefused }),
    documentStatus: documentStatus(view),
    detection: new Map(joined(project).map((each) => [each.id, documentDetection(view, each)])),
    notRun: view.parts.autoQueue.notRun,
    ocr: ocrState(view.parts),
    unread: [...view.parts.ocr.unread.values()],
  };
}
