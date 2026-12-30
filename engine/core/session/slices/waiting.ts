import type { WaitingFile } from "../../../api/state";
import type { SessionChange } from "../changes";

/** The project's waiting files, in the order they were added, those of one add by path (docs/designs/password-protected-pdfs.md). */
export type WaitingPart = readonly WaitingFile[];

export function waiting(part: WaitingPart, change: SessionChange): WaitingPart {
  switch (change.type) {
    case "waitingListed":
      return [...part, ...change.files];
    case "waitingRemoved":
      return part.filter(({ id }) => id !== change.id);
    default:
      return part;
  }
}
