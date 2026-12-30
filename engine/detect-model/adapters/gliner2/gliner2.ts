// The GLiNER2 adapter, ported from `gliner2` 2.2.0, the entity path only (docs/designs/model-stage.md,
// Technical Plan, section 6): a page's string cut into windows (step 1), and each window read
// (steps 2 to 10).
import { decode, type GraphOutputs, type ReadSoFar, type Span } from "./decode";
import { graphInputs, type GraphInputs } from "./tensors";
import type { Tokenize } from "./tokens";
import { windows } from "./windows";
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

/**
 * The spans of a page's string, with their start and end in it: each window of up to
 * `windowTokens` tokens read in turn. `onPart` hears, for a page of several, of those so far before each is read. Throws
 * when a window's answer cannot be used.
 */
export async function readPage(model: Gliner2, text: string, windowTokens: number, onPart?: (soFar: ReadSoFar) => void): Promise<Span[]> {
  const spans: Span[] = [];
  const all = windows(text, model, windowTokens);
  for (const [read, { start, end }] of all.entries()) {
    if (all.length > 1) onPart?.({ read, of: all.length, spans });
    for (const span of await readWindow(model, text.slice(start, end))) spans.push({ ...span, start: span.start + start, end: span.end + start });
  }
  return spans;
}
