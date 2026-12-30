import type { DocumentDetection, RunNotice } from "../../../api/state";
import { foundNothing, stages, type Stage } from "../../../model/detection";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";
import { without } from "./maps";

/** Per document with a run under way or a notice: the run, and each stage's notice about its last run or its dropped findings review. */
export type DetectionPart = ReadonlyMap<DocumentId, Pick<DocumentDetection, "run" | "notices">>;

export const firstDetection: DetectionPart = new Map();

/** `part` with no notice of `stage` on `document`, and no entry once its run is idle and it has no notice left. */
function withoutNotice(part: DetectionPart, document: DocumentId, stage: Stage): DetectionPart {
  const entry = part.get(document);
  if (entry?.notices[stage] === undefined) return part;
  const { [stage]: _gone, ...notices } = entry.notices;
  const next = new Map(part);
  if (entry.run.state === "idle" && Object.keys(notices).length === 0) next.delete(document);
  else next.set(document, { run: entry.run, notices });
  return next;
}

/**
 * `part` once a findings review of `document` has ended: the run found something, so a stage's
 * notice that it read every page and found nothing would say something untrue once the panel is
 * gone, and goes. A notice of pages not read, of a failure or of a dropped review stays.
 */
function withoutFoundNothing(part: DetectionPart, document: DocumentId): DetectionPart {
  const entry = part.get(document);
  if (entry === undefined || !Object.values(entry.notices).some(foundNothing)) return part;
  const notices: Partial<Record<Stage, RunNotice>> = {};
  for (const stage of stages) {
    const notice = entry.notices[stage];
    if (notice !== undefined && !foundNothing(notice)) notices[stage] = notice;
  }
  const next = new Map(part);
  if (entry.run.state === "idle" && Object.keys(notices).length === 0) next.delete(document);
  else next.set(document, { run: entry.run, notices });
  return next;
}

/** `part` with the run on `document`, while `stage` runs there, on the page `pageOf` gives. */
function onPage(part: DetectionPart, document: DocumentId, stage: Stage, pageOf: (pages: number) => number): DetectionPart {
  const entry = part.get(document);
  if (entry?.run.state !== "running" || entry.run.stage !== stage) return part;
  return new Map(part).set(document, { ...entry, run: { ...entry.run, page: pageOf(entry.run.pages) } });
}

/** `part` once `change`'s stage ended: the run goes idle, or passes to the model stage, which starts before its first page. */
function stageEnded(part: DetectionPart, change: Extract<SessionChange, { readonly type: "runEnded" }>): DetectionPart {
  const entry = part.get(change.document);
  if (entry === undefined) return part;
  if (change.stage === "patterns" && change.next === "model" && entry.run.state === "running") {
    return new Map(part).set(change.document, { ...entry, run: { ...entry.run, stage: "model", page: 0 } });
  }
  const next = new Map(part);
  if (Object.keys(entry.notices).length === 0) next.delete(change.document);
  else next.set(change.document, { ...entry, run: { state: "idle" } });
  return next;
}

/**
 * Runs of Auto mode: the stage running and the page it is on, counted from 1 (0 while the model
 * stage starts), how much of a text the model has read, and the notice per stage that a stage which opened no findings review leaves, or
 * a dropped findings review. A new run clears every stage's notice; dismissing one clears that
 * stage's; a findings review that ends clears the notices that a stage found nothing. A pattern
 * stage the model stage follows hands the run on to it. A removed document's entry goes.
 */
export function detection(part: DetectionPart, change: SessionChange): DetectionPart {
  switch (change.type) {
    case "runStarted":
      return new Map(part).set(change.document, { run: { state: "running", stage: change.stage, page: 1, pages: change.pages, stages: change.stages }, notices: {} });
    case "modelLoaded":
      return onPage(part, change.document, "model", () => 1);
    case "partRead": {
      const entry = part.get(change.document);
      return entry?.run.state === "running" ? new Map(part).set(change.document, { ...entry, run: { ...entry.run, parts: change.parts } }) : part;
    }
    case "pageSearched":
      // Pages are searched one at a time, in order: the next is being searched now.
      return onPage(part, change.document, change.stage, (pages) => Math.min(change.page + 2, pages));
    case "runEnded":
      return stageEnded(part, change);
    case "noticeDismissed":
      return withoutNotice(part, change.document, change.stage);
    case "findingsSettled":
    case "approved":
    case "findingsClosed":
      return withoutFoundNothing(part, change.document);
    case "documentRemoved":
      return without(part, change.document);
    case "noticeSet": {
      const entry = part.get(change.document);
      return new Map(part).set(change.document, { run: entry?.run ?? { state: "idle" }, notices: { ...entry?.notices, [change.stage]: change.notice } });
    }
    default:
      return part;
  }
}
