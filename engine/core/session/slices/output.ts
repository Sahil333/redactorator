import type { DocumentHandle } from "../../../api/state";
import type { Mode, WrittenStandIn } from "../../../model/document";
import type { OutputTag, SessionChange } from "../changes";

/** The cleaned file of the open document, and what it was written from. */
export interface OutputPart {
  readonly tag: OutputTag;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** What the state shows of it while it is valid. */
  readonly shown: DocumentHandle;
  /** The stand-ins it holds. */
  readonly written: readonly WrittenStandIn[];
}

/** The mode files are made in: Redact when a project opens, and never stored. */
export const mode = (part: Mode, change: SessionChange): Mode => (change.type === "modeSet" ? change.mode : part);

/**
 * The latest cleaned file; another document opening, a new apply, or preparing
 * the documents again, which can change the working copy it was written from, drops it.
 */
export function output(part: OutputPart | undefined, change: SessionChange): OutputPart | undefined {
  switch (change.type) {
    case "applied":
      return { tag: change.tag, bytes: change.bytes, shown: change.shown, written: change.written };
    case "opening":
    case "applyStarted":
    case "updateStarted":
      return undefined;
    default:
      return part;
  }
}
