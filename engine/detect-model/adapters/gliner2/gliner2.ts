// The GLiNER2 adapter, ported from `gliner2` 2.2.0, the entity path only (docs/designs/model-stage.md,
// Technical Plan, section 6): steps 2 to 10 for one window. Cutting a page into windows, step 1,
// is not here yet.
import { decode, type GraphOutputs, type Span } from "./decode";
import { graphInputs, type GraphInputs } from "./tensors";
import type { Tokenize } from "./tokens";
import { words } from "./words";

/** The loaded model, as the adapter uses it. */
export interface Gliner2 {
  /** The labels asked, in the order asked, which changes the prompt. */
  readonly labels: readonly string[];
  readonly tokenize: Tokenize;
  /** Runs the graph once. */
  readonly run: (inputs: GraphInputs) => Promise<GraphOutputs>;
}

/** The spans the library gives for `text` read as one window, each at or above the floor. */
export async function readWindow(model: Gliner2, text: string): Promise<Span[]> {
  const read = words(text);
  const outputs = await model.run(graphInputs(model.labels, read.map(({ text: word }) => word), model.tokenize));
  return decode(model.labels, read, outputs);
}
