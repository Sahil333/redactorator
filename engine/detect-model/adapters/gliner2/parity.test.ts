// The first parity tier (docs/designs/model-stage.md, Technical Plan, section 14): for every text
// of tools/model/texts.json, the words, their positions, their tokens and the graph's inputs,
// compared exactly with what the `gliner2` library gave. parity.fixture.json is made by
// tools/model/reference.py.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { isOffset, isRecord, isText, parseAll } from "../../../model/guards";
import { modelSpec } from "../../../model/modelSpec";
import { layout } from "./prompt";
import { graphInputs, type Int64Tensor } from "./tensors";
import { tokenizer } from "./tokens";
import { words } from "./words";

const bytes = (name: string) => readFileSync(new URL(name, import.meta.url));
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function json(name: string): Record<string, unknown> {
  const value: unknown = JSON.parse(bytes(name).toString("utf8"));
  if (!isRecord(value)) throw new Error(`${name} does not hold a JSON object`);
  return value;
}

// The reference also holds each token's piece, for a reader; the ids are what the model is given.
interface ReferenceWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly ids: readonly number[];
}

const isTexts = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);
const isIds = (value: unknown): value is readonly number[] => Array.isArray(value) && value.every(isOffset);

function parseWord(value: unknown): ReferenceWord | undefined {
  if (!isRecord(value) || !isText(value.text) || !isOffset(value.start) || !isOffset(value.end) || !isIds(value.ids)) return undefined;
  return { text: value.text, start: value.start, end: value.end, ids: value.ids };
}

function parseText(value: unknown) {
  if (!isRecord(value) || !isText(value.name) || !isText(value.text)) return undefined;
  const parsed = parseAll(value.words, parseWord);
  return parsed && isRecord(value.tensors) ? { name: value.name, text: value.text, words: parsed, tensors: value.tensors } : undefined;
}

function parseReference(value: Record<string, unknown>) {
  if (!isTexts(value.labels) || !isRecord(value.tokenizer)) return undefined;
  const { size, sha256: hash } = value.tokenizer;
  const texts = parseAll(value.texts, parseText);
  if (!isOffset(size) || !isText(hash) || !isRecord(value.prompt) || !isIds(value.prompt.ids) || texts === undefined) return undefined;
  return { labels: value.labels, tokenizer: { size, sha256: hash }, promptIds: value.prompt.ids, texts };
}

const reference = parseReference(json("parity.fixture.json"));
if (reference === undefined) throw new Error("parity.fixture.json is not a file tools/model/reference.py wrote: make it again");
const tokenize = tokenizer(json("fixtures/tokenizer.json"), json("fixtures/tokenizer_config.json"));

/** A tensor as the reference writes it: a list of rows for a batch axis, a list for one axis. */
function asLists({ data, dims }: Int64Tensor): number[] | number[][] {
  const values = Array.from(data, Number);
  return dims.length === 2 ? [values] : values;
}

const specFile = (name: string) => {
  const file = modelSpec.files.find((listed) => listed.name === name);
  return file && { size: file.size, sha256: file.sha256 };
};

test("the tokenizer files are the ones the spec names and the references were made with", () => {
  const tokenizerJson = bytes("fixtures/tokenizer.json");
  const tokenizerConfig = bytes("fixtures/tokenizer_config.json");
  expect({ size: tokenizerJson.length, sha256: sha256(tokenizerJson) }).toStrictEqual(reference.tokenizer);
  expect(specFile("tokenizer.json")).toStrictEqual(reference.tokenizer);
  expect(specFile("tokenizer_config.json")).toStrictEqual({ size: tokenizerConfig.length, sha256: sha256(tokenizerConfig) });
});

test("the prompt asks the spec's labels, in its order, and gives the library's tokens", () => {
  expect(modelSpec.labels).toStrictEqual(reference.labels);
  expect(layout(modelSpec.labels, []).flatMap(tokenize)).toStrictEqual(reference.promptIds);
});

describe.each(reference.texts)("$name", ({ text, words: expected, tensors }) => {
  test("words and their positions", () => {
    expect(words(text)).toStrictEqual(expected.map(({ text: word, start, end }) => ({ text: word, start, end })));
  });

  // Each of the library's words, so that a word the splitter got wrong does not hide its tokens.
  test("tokens", () => {
    expect(expected.map(({ text: word }) => tokenize(word))).toStrictEqual(expected.map(({ ids }) => ids));
  });

  test("the graph's inputs", () => {
    const inputs = graphInputs(modelSpec.labels, words(text).map(({ text: word }) => word), tokenize);
    expect(Object.fromEntries(Object.entries(inputs).map(([name, tensor]) => [name, asLists(tensor)]))).toStrictEqual(tensors);
  });
});
