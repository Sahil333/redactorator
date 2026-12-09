// The first parity tier (docs/designs/model-stage.md, Technical Plan, section 14): for every text
// of tools/model/texts.json, the words, their positions and their tokens, compared exactly with
// what the `gliner2` library gave. parity.fixture.json is made by tools/model/reference.py.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { isOffset, isRecord, isText, parseAll } from "../../../model/guards";
import { modelSpec } from "../../../model/modelSpec";
import { layout } from "./prompt";
import { tokenizer } from "./tokens";
import { words } from "./words";

// The SHA-256 that tools/model/publish.py published tokenizer_config.json under (pull request 115).
const tokenizerConfigSha256 = "233beed1f1095cccfc7907cde31a8d90a0c6aa4fdfaf6493f8e55fd162e81ae6";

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
  return parsed && { name: value.name, text: value.text, words: parsed };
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

test("the tokenizer files are the ones the references were made with", () => {
  const tokenizerJson = bytes("fixtures/tokenizer.json");
  expect({ size: tokenizerJson.length, sha256: sha256(tokenizerJson) }).toStrictEqual(reference.tokenizer);
  expect(sha256(bytes("fixtures/tokenizer_config.json"))).toBe(tokenizerConfigSha256);
});

test("the prompt asks the spec's labels, in its order, and gives the library's tokens", () => {
  expect(modelSpec.labels).toStrictEqual(reference.labels);
  expect(layout(modelSpec.labels, []).flatMap(tokenize)).toStrictEqual(reference.promptIds);
});

describe.each(reference.texts)("$name", ({ text, words: expected }) => {
  test("words and their positions", () => {
    expect(words(text)).toStrictEqual(expected.map(({ text: word, start, end }) => ({ text: word, start, end })));
  });

  // Each of the library's words, so that a word the splitter got wrong does not hide its tokens.
  test("tokens", () => {
    expect(expected.map(({ text: word }) => tokenize(word))).toStrictEqual(expected.map(({ ids }) => ids));
  });
});
