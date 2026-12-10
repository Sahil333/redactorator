// What the model worker answers (docs/designs/model-stage.md, Technical Plan, sections 5 and 7):
// `load` with the self-test after the model is loaded, and each `page` through the adapter, the
// guards, the rules and the hits. Plain functions: loading is handed in.
import type { RunNumber } from "../model/detection";
import type { ModelStageErrorCode } from "../model/errors";
import type { KindId, ModelSpec } from "../model/modelSpec";
import { textView } from "../model/textView";
import type { ModelReply, ModelRequest } from "../model-protocol/messages";
import type { Adapter } from "./adapter";
import { guarded } from "./guards";
import { hitsOf } from "./hits";
import { shown } from "./rules";
import { passesSelfTest } from "./selfTest";

/** What loading the model gave: its adapter and the runtime's thread count; or why it failed, with the thread count once the runtime had started. */
export type Loaded = { readonly adapter: Adapter; readonly threads: number } | { readonly failed: ModelStageErrorCode; readonly threads?: number };

/** The model loaded for a run that passed its self-test. */
interface Ready {
  readonly run: RunNumber;
  readonly kinds: readonly KindId[];
  readonly adapter: Adapter;
  readonly threads: number;
}

async function readPage(spec: ModelSpec, { run, kinds, adapter, threads }: Ready, page: Extract<ModelRequest, { type: "page" }>): Promise<ModelReply> {
  const view = textView(page.chars);
  const spans = await adapter(view.text).catch(() => undefined);
  // The stage fails at this page; the pages before keep their hits.
  if (spans === undefined) return { type: "failed", run, code: "inference-failed", threads };
  const { kept, dropped } = guarded(view, page.chars, spans);
  return { type: "hits", run, page: page.page, hits: hitsOf(spec, page.page, page.chars, shown(spec, kinds, page.chars, kept)), dropped };
}

/**
 * The model worker's answers for `spec`, with `load` loading the model. A `page` for a run whose
 * model is not loaded is a fault: it throws at once, before it answers anything.
 */
export function modelHandler(spec: ModelSpec, load: () => Promise<Loaded>): (request: ModelRequest) => Promise<ModelReply> {
  let ready: Ready | undefined;

  async function loadFor(run: RunNumber, kinds: readonly KindId[]): Promise<ModelReply> {
    ready = undefined;
    const loaded = await load();
    if ("failed" in loaded) return { type: "failed", run, code: loaded.failed, ...(loaded.threads !== undefined && { threads: loaded.threads }) };
    const { adapter, threads } = loaded;
    if (!(await passesSelfTest(adapter, spec.selfTest).catch(() => false))) return { type: "failed", run, code: "self-test-failed", threads };
    ready = { run, kinds, adapter, threads };
    return { type: "ready", run, specId: spec.id, threads };
  }

  return (request) => {
    if (request.type === "load") return loadFor(request.run, request.kinds);
    if (ready?.run !== request.run) throw new Error("The model worker was sent a page for a run whose model it has not loaded");
    return readPage(spec, ready, request);
  };
}
