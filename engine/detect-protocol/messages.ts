// The messages between the engine core and the detection worker (docs/designs/auto-mode.md,
// Technical Plan, section 3). A page goes as its characters only: no boxes.
import type { PackId, RunNumber } from "../model/detection";
import type { Hit } from "../model/findings";
import type { PageIndex } from "../model/geometry";

// The run number is shared with the model protocol, so it lives in the model zone.
export { isRunNumber, type RunNumber } from "../model/detection";

export type DetectRequest =
  | { readonly type: "load"; readonly run: RunNumber; readonly packs: readonly PackId[] }
  | { readonly type: "page"; readonly run: RunNumber; readonly page: PageIndex; readonly chars: readonly string[] };

export interface LoadedPack {
  readonly id: PackId;
  /** The first 12 hex digits of the SHA-256 of its compiled rules. */
  readonly version: string;
}

export type DetectReply =
  | { readonly type: "ready"; readonly run: RunNumber; readonly packs: readonly LoadedPack[] }
  /** `errors`: how many values on the page met an error in a check. */
  | { readonly type: "hits"; readonly run: RunNumber; readonly page: PageIndex; readonly hits: readonly Hit[]; readonly errors: number }
  /** The packs could not be loaded. */
  | { readonly type: "failed"; readonly run: RunNumber; readonly code: "recognizer-failed" };
