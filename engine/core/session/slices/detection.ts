import type { DocumentDetection } from "../../../api/state";
import type { Stage } from "../../../model/detection";
import type { DocumentId } from "../../../model/project";
import type { SessionChange } from "../changes";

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
 * Runs of Auto mode: the stage running and the page it is on, counted from 1, and the notice per
 * stage that a stage which opened no findings review leaves, or a dropped findings review. A new
 * run clears every stage's notice; dismissing one clears that stage's.
 */
export function detection(part: DetectionPart, change: SessionChange): DetectionPart {
  switch (change.type) {
    case "runStarted":
      return new Map(part).set(change.document, { run: { state: "running", stage: change.stage, page: 1, pages: change.pages }, notices: {} });
    case "pageSearched": {
      const entry = part.get(change.document);
      if (entry?.run.state !== "running" || entry.run.stage !== change.stage) return part;
      // Pages are searched one at a time, in order: the next is being searched now.
      return new Map(part).set(change.document, { ...entry, run: { ...entry.run, page: Math.min(change.page + 2, entry.run.pages) } });
    }
    case "runEnded": {
      const entry = part.get(change.document);
      if (entry === undefined) return part;
      const next = new Map(part);
      if (Object.keys(entry.notices).length === 0) next.delete(change.document);
      else next.set(change.document, { ...entry, run: { state: "idle" } });
      return next;
    }
    case "noticeDismissed":
      return withoutNotice(part, change.document, change.stage);
    case "noticeSet": {
      const entry = part.get(change.document);
      return new Map(part).set(change.document, { run: entry?.run ?? { state: "idle" }, notices: { ...entry?.notices, [change.stage]: change.notice } });
    }
    default:
      return part;
  }
}
