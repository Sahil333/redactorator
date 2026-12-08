// The messages between the engine core and the model worker (docs/designs/model-stage.md,
// Technical Plan, section 7, and Detailed Implementation Plan, P3). A page goes as the pattern
// protocol sends it: its characters only.
import type { RunNumber } from "../model/detection";
import type { ModelStageErrorCode } from "../model/errors";
import type { Hit } from "../model/findings";
import type { PageIndex } from "../model/geometry";
import type { MarkType } from "../model/markTypes";

export type ModelRequest =
  /** `kinds`: the ids of the kinds that are switched on. */
  | { readonly type: "load"; readonly run: RunNumber; readonly kinds: readonly MarkType[] }
  | { readonly type: "page"; readonly run: RunNumber; readonly page: PageIndex; readonly chars: readonly string[] };

export type ModelReply =
  /** `threads`: how many threads the runtime started with. */
  | { readonly type: "ready"; readonly run: RunNumber; readonly specId: string; readonly threads: number }
  /** `dropped`: how many spans the guards dropped on the page. */
  | { readonly type: "hits"; readonly run: RunNumber; readonly page: PageIndex; readonly hits: readonly Hit[]; readonly dropped: number }
  /** `threads` is there when the runtime had started. */
  | { readonly type: "failed"; readonly run: RunNumber; readonly code: ModelStageErrorCode; readonly threads?: number };
