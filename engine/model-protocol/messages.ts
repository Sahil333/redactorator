// The messages between the engine core and the model worker (docs/designs/model-stage.md,
// Technical Plan, section 7, and Detailed Implementation Plan, P3). A page goes as the pattern
// protocol sends it: its characters only.
import type { RunNumber } from "../model/detection";
import type { ModelStageErrorCode } from "../model/errors";
import type { Hit } from "../model/findings";
import type { PageIndex } from "../model/geometry";
import type { KindId } from "../model/modelSpec";

export type ModelRequest =
  /** `kinds`: the ids of the kinds that are switched on. */
  | { readonly type: "load"; readonly run: RunNumber; readonly kinds: readonly KindId[] }
  | { readonly type: "page"; readonly run: RunNumber; readonly page: PageIndex; readonly chars: readonly string[] };

export type ModelReply =
  /** `threads`: how many threads the runtime started with. */
  | { readonly type: "ready"; readonly run: RunNumber; readonly specId: string; readonly threads: number }
  /**
   * How far the page asked has been read, `read` of its `of` parts, and every hit in it so far: 0 as it starts, then after
   * each part but the last. A page read in one part has none. The page's `hits` then take the place of all of these.
   */
  | { readonly type: "part"; readonly run: RunNumber; readonly page: PageIndex; readonly read: number; readonly of: number; readonly hits: readonly Hit[]; readonly dropped: number }
  /** `dropped`: how many spans the guards dropped on the page. */
  | { readonly type: "hits"; readonly run: RunNumber; readonly page: PageIndex; readonly hits: readonly Hit[]; readonly dropped: number }
  /** `threads` is there when the runtime had started. */
  | { readonly type: "failed"; readonly run: RunNumber; readonly code: ModelStageErrorCode; readonly threads?: number };
