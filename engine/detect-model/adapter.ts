// The adapter's one function (docs/designs/model-stage.md, Technical Plan, section 5), and the
// adapter the spec names, made from the model's files.
import { isRecord } from "../model/guards";
import type { ModelFile, ModelSpec } from "../model/modelSpec";
import type { GraphOutputs, ReadSoFar, Span } from "./adapters/gliner2/decode";
import { readPage } from "./adapters/gliner2/gliner2";
import type { GraphInputs, Int64Tensor } from "./adapters/gliner2/tensors";
import { tokenizer } from "./adapters/gliner2/tokens";

/**
 * A page's string in; spans out, each with its label, its score, and its start and end in that
 * string. Every span scores at least the floor, 0.5. Throws when a window's answer cannot be used. A page of several
 * windows tells `onPart` how far it is: as it starts, and after each window but the last.
 */
export type Adapter = (text: string, onPart?: (soFar: ReadSoFar) => void) => Promise<Span[]>;

/** Runs the model's graph once: its inputs by name in; its outputs' values by name out. */
export type Graph = (inputs: Readonly<Record<string, Int64Tensor>>) => Promise<Readonly<Record<string, unknown>>>;

/** The model's files other than its graph, read whole, by name. */
export type Files = ReadonlyMap<ModelFile["name"], Uint8Array>;

function parsedJson(bytes: Uint8Array | undefined): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!isRecord(value)) throw new Error("A tokenizer file does not hold a JSON object");
  return value;
}

function float32(values: unknown): Float32Array {
  if (!(values instanceof Float32Array)) throw new Error("The graph did not answer with 32-bit floats");
  return values;
}

function gliner2(spec: ModelSpec, files: Files): (graph: Graph) => Adapter {
  // Through tokens.ts, which drops the `Strip` step the tokenizer library would get wrong.
  const tokenize = tokenizer(parsedJson(files.get("tokenizer.json")), parsedJson(files.get("tokenizer_config.json")));
  return (graph) => {
    const model = {
      labels: spec.labels,
      tokenize,
      run: async (inputs: GraphInputs): Promise<GraphOutputs> => {
        const { span_logits: spans, count_logits: count } = await graph({ ...inputs });
        return { span_logits: float32(spans), count_logits: float32(count) };
      },
    };
    return (text, onPart) => readPage(model, text, spec.windowTokens, onPart);
  };
}

const adapters: Readonly<Record<ModelSpec["adapter"], typeof gliner2>> = { gliner2 };

/**
 * The adapter `spec` names, made in two steps: from its other files first, which throws when they
 * cannot be read, and then given the graph. Neither step keeps `files`.
 */
export const adapterFor = (spec: ModelSpec, files: Files): ((graph: Graph) => Adapter) => adapters[spec.adapter](spec, files);
