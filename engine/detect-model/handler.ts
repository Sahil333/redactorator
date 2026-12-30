// What the model worker answers (docs/designs/model-stage.md, Technical Plan, sections 5 and 7):
// `load` with the self-test after the model is loaded, and each `page` through the adapter, the
// guards, the rules and the hits. Plain functions: loading is handed in.
import type { RunNumber } from "../model/detection";
import type { ModelStageErrorCode } from "../model/errors";
import type { KindId, ModelSpec } from "../model/modelSpec";
import { textView } from "../model/textView";
import type { ModelReply, ModelRequest } from "../model-protocol/messages";
import type { Adapter } from "./adapter";
import type { Span } from "./adapters/gliner2/decode";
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

type PageRequest = Extract<ModelRequest, { type: "page" }>;

/** Reads a page, telling `onPart` what is found in it so far where it takes several windows. */
async function readPage(spec: ModelSpec, { run, kinds, adapter, threads }: Ready, { page, chars }: PageRequest, onPart: (reply: ModelReply) => void): Promise<ModelReply> {
  const view = textView(chars);
  const foundIn = (spans: readonly Span[]) => {
    const { kept, dropped } = guarded(view, chars, spans);
    return { run, page, hits: hitsOf(spec, page, chars, shown(spec, kinds, chars, kept)), dropped };
  };
  const spans = await adapter(view.text, ({ read, of, spans: soFar }) => onPart({ type: "part", read, of, ...foundIn(soFar) })).catch(() => undefined);
  // The stage fails at this page; the pages before keep their hits.
  if (spans === undefined) return { type: "failed", run, code: "inference-failed", threads };
  return { type: "hits", ...foundIn(spans) };
}

/**
 * The model worker's answers for `spec`, with `load` loading the model. A `page` for a run whose
 * model is not loaded is a fault: it throws at once, before it answers anything. `onPart` is told
 * how far a page of several windows has been read, before its answer.
 */
export function modelHandler(spec: ModelSpec, load: () => Promise<Loaded>): (request: ModelRequest, onPart?: (reply: ModelReply) => void) => Promise<ModelReply> {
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

  return (request, onPart = () => undefined) => {
    if (request.type === "load") return loadFor(request.run, request.kinds);
    if (ready?.run !== request.run) throw new Error("The model worker was sent a page for a run whose model it has not loaded");
    return readPage(spec, ready, request, onPart);
  };
}
