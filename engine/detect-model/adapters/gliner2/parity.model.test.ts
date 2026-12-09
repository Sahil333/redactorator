// The second parity tier (docs/designs/model-stage.md, Technical Plan, section 14): the adapter on
// ONNX Runtime Web under Node, with the published model file, against the spans the `gliner2`
// library gave for each text of parity.fixture.json on Python ONNX Runtime. It loads 649 MB, so it
// runs only when the variable PARITY is set (`pnpm parity`).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import { beforeAll, describe, expect, test } from "vitest";
import { isOffset, isRecord, isText, parseAll } from "../../../model/guards";
import { modelSpec } from "../../../model/modelSpec";
import { floor, type GraphOutputs, type Span } from "./decode";
import { readWindow, type Gliner2 } from "./gliner2";
import type { GraphInputs } from "./tensors";
import { tokenizer } from "./tokens";

/** A span matches when its label, start and end are equal and its score is within this. */
const scoreTolerance = 0.01;
/** A reference span this close to the floor can fall either side of it, so it is left out on both sides. */
const nearFloor = 0.02;
/**
 * The library reads this text as one input, and the adapter will cut it into windows (step 1), so
 * their spans cannot match (owner, 9 December). Its words, tokens and tensors are compared in the
 * first tier.
 */
const longerThanAWindow = "one-line-longer-than-a-window";

const json = (path: URL | string): unknown => JSON.parse(readFileSync(path, "utf8"));
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

function parseSpan(value: unknown): Span | undefined {
  if (!isRecord(value) || !isText(value.label) || typeof value.score !== "number" || !isOffset(value.start) || !isOffset(value.end)) return undefined;
  return { label: value.label, score: value.score, start: value.start, end: value.end };
}

function parseText(value: unknown) {
  if (!isRecord(value) || !isText(value.name) || !isText(value.text)) return undefined;
  const spans = parseAll(value.spans, parseSpan);
  return spans && { name: value.name, text: value.text, spans };
}

function parseReference(value: unknown) {
  if (!isRecord(value) || !isRecord(value.model) || !isText(value.model.sha256)) return undefined;
  const texts = parseAll(value.texts, parseText);
  return texts && typeof value.floor === "number" ? { floor: value.floor, modelSha256: value.model.sha256, texts } : undefined;
}

const reference = parseReference(json(new URL("parity.fixture.json", import.meta.url)));
if (reference === undefined) throw new Error("parity.fixture.json is not a file tools/model/reference.py wrote: make it again");

/** The model file, joined from the pieces tools/model/publish.py wrote into the data folder, as the app stores them. */
function publishedModel(): Uint8Array {
  const file = modelSpec.files.find(({ name }) => name === "model.onnx");
  if (file === undefined) throw new Error("The spec lists no model.onnx: paste the files field tools/model/publish.py prints");
  const published = join(process.env.REDACTORATOR_DATA ?? join(homedir(), "redactorator-data", "phase-6"), "models", "published", file.sha256);
  const fix = "run tools/model/publish.py (tools/model/README.md), or set REDACTORATOR_DATA to the data folder";
  if (!existsSync(published)) throw new Error(`PARITY is set, but the model's pieces are not in ${published}: ${fix}`);
  const bytes = new Uint8Array(file.size);
  const problems: string[] = [];
  let at = 0;
  file.pieces.forEach(({ size }, piece) => {
    const path = join(published, String(piece));
    const read = existsSync(path) ? readFileSync(path) : undefined;
    if (read === undefined) problems.push(`piece ${piece} is missing`);
    else if (read.length !== size) problems.push(`piece ${piece} is ${read.length} bytes, not ${size}`);
    else bytes.set(read, at);
    at += size;
  });
  if (problems.length > 0) {
    throw new Error(`PARITY is set, but in ${published} ${problems.join(", ")}: ${fix}`);
  }
  return bytes;
}

/** A tokenizer file committed beside this test; the first tier checks it is the one the spec names. */
function fixture(name: string): Record<string, unknown> {
  const value = json(new URL(`fixtures/${name}`, import.meta.url));
  if (!isRecord(value)) throw new Error(`fixtures/${name} does not hold a JSON object`);
  return value;
}

const int64 = ({ data, dims }: GraphInputs[keyof GraphInputs]) => new ort.Tensor("int64", data, dims);

function float32(output: ort.Tensor | undefined): Float32Array {
  if (!(output?.data instanceof Float32Array)) throw new Error("The graph did not answer with 32-bit floats");
  return output.data;
}

async function loadModel(bytes: Uint8Array): Promise<Gliner2> {
  // The runtime's web build starts threads only from a loader it can reach at its own origin, and
  // under Node every file's origin is "null", so it would fetch the loader into a `blob:` URL,
  // which Node cannot import. One thread, then; the app runs four.
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(bytes);
  return {
    labels: modelSpec.labels,
    tokenize: tokenizer(fixture("tokenizer.json"), fixture("tokenizer_config.json")),
    run: async (inputs): Promise<GraphOutputs> => {
      const outputs = await session.run(Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, int64(input)])));
      return { span_logits: float32(outputs.span_logits), count_logits: float32(outputs.count_logits) };
    },
  };
}

const key = ({ label, start, end }: Span) => `${label} ${start}–${end}`;

const scores = (spans: readonly Span[], leftOut: ReadonlySet<string>) =>
  new Map(spans.filter((span) => !leftOut.has(key(span))).map((span) => [key(span), span.score]));

/** How the adapter's spans for one text compare with the library's: each span with the library's score and ours, either absent when that side lacks it. */
function compare(found: readonly Span[], expected: readonly Span[]) {
  const leftOut = new Set(expected.filter(({ score }) => score - floor <= nearFloor).map(key));
  const ours = scores(found, leftOut);
  const theirs = scores(expected, leftOut);
  const spans = [...new Set([...theirs.keys(), ...ours.keys()])].map((span) => ({ span, library: theirs.get(span), adapter: ours.get(span) }));
  const difference = ({ library, adapter }: (typeof spans)[number]) => (library === undefined || adapter === undefined ? Infinity : Math.abs(library - adapter));
  return {
    compared: theirs.size,
    leftOut: [...leftOut],
    largestDifference: Math.max(0, ...spans.map(difference).filter(Number.isFinite)),
    unmatched: spans.filter((span) => difference(span) > scoreTolerance),
  };
}

describe.runIf(process.env.PARITY !== undefined)("the adapter on the published model", () => {
  let model: Gliner2;

  beforeAll(async () => {
    const bytes = publishedModel();
    expect(sha256(bytes), "the model file is not the one the references were made with: make them again (tools/model/README.md)").toBe(reference.modelSha256);
    model = await loadModel(bytes);
  }, 120_000);

  test("asks the floor the references were made with", () => {
    expect(floor).toBe(reference.floor);
  });

  test.each(reference.texts.filter(({ name }) => name !== longerThanAWindow))("$name", async ({ text, spans }) => {
    const result = compare(await readWindow(model, text), spans);
    console.info(JSON.stringify(result));
    expect(result.unmatched).toEqual([]);
  }, 60_000);
});
