// The model worker's pipeline (docs/designs/model-stage.md, Technical Plan, sections 5 and 6, and
// Detailed Implementation Plan, A3), as the worker answers: the real cutting into windows, the
// real tokenizer and decoding, the guards, the rules and the hits, with a stand-in for the graph.
// No browser test reaches this code, since the browser tests replace the model worker past its
// probe (T19).
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import { modelSpec, type KindId, type ModelSpec } from "../model/modelSpec";
import type { ModelReply, ModelRequest } from "../model-protocol/messages";
import { parseModelRequest } from "../model-protocol/parse";
import { adapterFor, type Files, type Graph } from "./adapter";
import { graphInputs, maxWidth, type Int64Tensor } from "./adapters/gliner2/tensors";
import { tokenizer } from "./adapters/gliner2/tokens";
import { windows, type Window } from "./adapters/gliner2/windows";
import { words } from "./adapters/gliner2/words";
import { modelHandler, type Loaded } from "./handler";
import { passesSelfTest } from "./selfTest";

const fixture = (name: string) => readFileSync(new URL(`adapters/gliner2/fixtures/${name}`, import.meta.url));
const files: Files = new Map([
  ["tokenizer.json", fixture("tokenizer.json")],
  ["tokenizer_config.json", fixture("tokenizer_config.json")],
]);
const tokenize = tokenizer(JSON.parse(fixture("tokenizer.json").toString("utf8")), JSON.parse(fixture("tokenizer_config.json").toString("utf8")));
const limit = modelSpec.windowTokens;
/** The real adapter, its tokenizer made once, given a graph. */
const adapterOver = adapterFor(modelSpec, files);

/** A text's tokens as the graph is given them: the label list, then its words, the added full stop included. */
const tokensOf = (text: string) => graphInputs(modelSpec.labels, words(text).map(({ text: word }) => word), tokenize).input_ids.data.length;

/** What the stand-in graph finds: every place `text`'s words appear in a window, as `label`, at `score`. */
interface Found {
  readonly label: string;
  readonly text: string;
  readonly score: number;
}

/** How the stand-in answers: as a graph does, or a broken answer. */
type Answer = "right" | "wrong-size" | "not-a-number" | "not-floats" | "throws";

const logit = (score: number) => Math.log(score / (1 - score));

/** Each of the window's words as its token ids, read off the graph's inputs. */
function windowWords(ids: Int64Tensor | undefined, firsts: Int64Tensor | undefined): string[] {
  if (ids === undefined || firsts === undefined) throw new Error("The graph was not given the inputs the adapter makes");
  const at = Array.from(firsts.data, Number);
  return at.map((first, word) => Array.from(ids.data.subarray(first, at[word + 1] ?? ids.data.length), String).join(" "));
}

/** A graph that finds `found`, and records the tokens of each window it is given. */
function standIn(found: readonly Found[], answer: () => Answer, windowTokens: number[]): Graph {
  return async (inputs) => {
    const read = windowWords(inputs.input_ids, inputs.word_index);
    windowTokens.push(inputs.input_ids?.data.length ?? 0);
    const how = answer();
    if (how === "throws") throw new Error("The stand-in graph fails");
    const spans = new Float32Array(modelSpec.labels.length * read.length * maxWidth).fill(-20);
    let any = false;
    for (const { label, text, score } of found) {
      const phrase = words(text)
        .filter(({ start }) => start < text.length)
        .map(({ text: word }) => tokenize(word).join(" "));
      for (let first = 0; first + phrase.length <= read.length; first++) {
        if (phrase.every((word, at) => read[first + at] === word)) {
          spans[(modelSpec.labels.indexOf(label) * read.length + first) * maxWidth + phrase.length - 1] = logit(score);
          any = true;
        }
      }
    }
    const count = new Float32Array(20).fill(-20);
    count[any ? 1 : 0] = 20;
    if (how === "wrong-size") return { span_logits: spans.subarray(1), count_logits: count };
    if (how === "not-a-number") return { span_logits: spans.fill(Number.NaN, 0, 1), count_logits: count };
    if (how === "not-floats") return { span_logits: Array.from(spans), count_logits: count };
    return { span_logits: spans, count_logits: count };
  };
}

/** What the stand-in finds in the spec's self-test text, so that the self-test passes. */
const selfTestFound: readonly Found[] = modelSpec.selfTest.spans.map(({ label, start, end }) => ({ label, text: modelSpec.selfTest.text.slice(start, end), score: 0.95 }));

function request(data: unknown): ModelRequest {
  const parsed = parseModelRequest(data);
  if (parsed === undefined) throw new Error("A test sent a request the protocol does not have");
  return parsed;
}

const allKinds = modelSpec.kinds.map(({ id }) => id);

/** The worker's answers over the stand-in, with what each page's windows were given. */
function worker(found: readonly Found[], given: { readonly spec?: ModelSpec; readonly loaded?: Loaded } = {}) {
  let answer: Answer = "right";
  const windowTokens: number[] = [];
  const spec = given.spec ?? modelSpec;
  const handle = modelHandler(spec, async () => given.loaded ?? { adapter: adapterOver(standIn([...selfTestFound, ...found], () => answer, windowTokens)), threads: 4 });
  return {
    windowTokens,
    load: (kinds: readonly KindId[] = allKinds) => handle(request({ type: "load", run: 1, kinds })),
    /** Sends a page whose characters are each code point of `text`: "\n" ends a line, "\n\n" a block. */
    page(text: string, index = 0, onPart?: (part: ModelReply) => void): Promise<ModelReply> {
      windowTokens.length = 0;
      return handle(request({ type: "page", run: 1, page: index, chars: [...text] }), onPart);
    },
    answerFromNowOn(how: Answer) {
      answer = how;
    },
  };
}

/** The page's hits as the user is offered them: the text read, its type, the label and how strong. */
async function offered(page: Promise<ModelReply>) {
  const reply = await page;
  if (reply.type !== "hits") throw new Error(`The worker answered ${reply.type}, not hits`);
  return reply.hits.map(({ text, identifier, rule, evidence }) => ({ text, identifier, rule, strong: evidence.some(({ level }) => level === "labelled") }));
}

async function readOn(found: readonly Found[], text: string, kinds: readonly KindId[] = allKinds) {
  const model = worker(found);
  await model.load(kinds);
  return offered(model.page(text));
}

/** The lines of a long made-up page: about twelve words each. */
const lines = (count: number) => Array.from({ length: count }, (_, line) => `Line ${line}: the quarterly ledger lists payments, refunds and transfers for account ${1000 + line}.`);

const textOf = (text: string, { start, end }: Window) => text.slice(start, end);

describe("windows", () => {
  const model = { labels: modelSpec.labels, tokenize };

  test("whole lines are packed into a window until the next line would pass the limit", () => {
    const text = lines(400).join("\n");
    const found = windows(text, model, limit);

    expect(found.length).toBeGreaterThan(1);
    expect(found.map((window) => textOf(text, window)).join("\n")).toBe(text);
    for (const [at, window] of found.entries()) {
      expect(tokensOf(textOf(text, window))).toBeLessThanOrEqual(limit);
      const next = found[at + 1];
      if (next === undefined) continue;
      const nextLineEnd = text.indexOf("\n", next.start);
      expect(tokensOf(text.slice(window.start, nextLineEnd === -1 ? text.length : nextLineEnd))).toBeGreaterThan(limit);
    }
  });

  test("a line longer than a window is cut at a space", () => {
    const text = lines(400).join(" ");
    const found = windows(text, model, limit);

    expect(found.length).toBeGreaterThan(1);
    expect(found.map((window) => textOf(text, window)).join(" ")).toBe(text);
    for (const [at, window] of found.entries()) {
      expect(tokensOf(textOf(text, window))).toBeLessThanOrEqual(limit);
      if (found[at + 1] === undefined) continue;
      expect(text[window.end]).toBe(" ");
      const nextSpace = text.indexOf(" ", window.end + 1);
      expect(tokensOf(text.slice(window.start, nextSpace === -1 ? text.length : nextSpace))).toBeGreaterThan(limit);
    }
  });

  test("a line with no space is cut between words at the limit, and a word longer than a window inside it", () => {
    const parts = Array.from({ length: 3000 }, (_, part) => `w${part}`).join("/");
    const word = "abcdefghij".repeat(1500);
    const text = `${parts}/${word}`;
    const found = windows(text, model, limit);

    expect(found.map((window) => textOf(text, window)).join("")).toBe(text);
    for (const [at, window] of found.entries()) {
      const read = textOf(text, window);
      expect(tokensOf(read)).toBeLessThanOrEqual(limit);
      const next = found[at + 1];
      if (next === undefined) continue;
      expect(next.start).toBe(window.end);
      // With the next word, or inside the long word with one character more, it would pass.
      const more = window.start > parts.length ? 1 : (words(text.slice(window.end))[0]?.end ?? 0);
      expect(tokensOf(text.slice(window.start, window.end + more))).toBeGreaterThan(limit);
    }
    expect(found.filter(({ start }) => start > parts.length).length).toBeGreaterThan(1);
  });

  test("a page with no word has no window, and asks the graph nothing", async () => {
    const model = worker([]);
    await model.load();

    expect(windows(" \n\n \t", { labels: modelSpec.labels, tokenize }, limit)).toEqual([]);
    expect(await offered(model.page(" \n\n "))).toEqual([]);
    expect(model.windowTokens).toEqual([]);
  });

  test("a span in a later window is placed in the page", async () => {
    const model = worker([{ label: "full_name", text: "Priya Raman", score: 0.95 }]);
    await model.load(["person"]);
    const text = [...lines(300), "Signed by Priya Raman.", ...lines(10)].join("\n");

    const reply = await model.page(text);

    expect(model.windowTokens.length).toBeGreaterThan(1);
    expect(Math.max(...model.windowTokens)).toBeLessThanOrEqual(limit);
    // Every character of this page is one UTF-16 unit, so its indexes are the string's.
    const start = text.indexOf("Priya Raman");
    expect(reply).toMatchObject({ type: "hits", hits: [{ start, end: start + "Priya Raman".length, text: "Priya Raman" }] });
  });

  test("a page of several windows tells what is found so far before each, and its answer holds all of it", async () => {
    const text = ["Read by Asha Rao.", ...lines(300), "Written by Meera Nair."].join("\n");
    const parts: ModelReply[] = [];
    const model = worker([{ label: "full_name", text: "Asha Rao", score: 0.95 }, { label: "full_name", text: "Meera Nair", score: 0.95 }]);
    await model.load();

    const answer = await model.page(text, 0, (part) => parts.push(part));

    const found = (reply: ModelReply) => ("hits" in reply ? reply.hits.map((hit) => hit.text) : []);
    expect(parts.length).toBe(model.windowTokens.length);
    expect(parts.map((part) => part.type === "part" && [part.read, part.of])).toEqual(parts.map((_, read) => [read, parts.length]));
    expect(parts.map(found)).toEqual(parts.map((_, read) => (read === 0 ? [] : ["Asha Rao"])));
    expect(found(answer)).toEqual(["Asha Rao", "Meera Nair"]);
  });
});

describe("guards", () => {
  test("a span whose edge falls inside a word of the page is dropped and counted", async () => {
    // The word splitter reads a handle's letters as Latin only, so "@josé" is "@jos" and "é".
    const model = worker([{ label: "username", text: "@jos", score: 0.95 }]);
    await model.load(["account-id"]);

    expect(await model.page("Posted by @josé today.")).toMatchObject({ type: "hits", hits: [], dropped: 1 });
    expect(await model.page("Posted by @jos today.")).toMatchObject({ type: "hits", hits: [{ text: "@jos" }], dropped: 0 });
  });

  test("a span that ends where a window cut a word longer than a window is dropped and counted", async () => {
    const text = "abcdefghij".repeat(1500);
    const [first] = windows(text, { labels: modelSpec.labels, tokenize }, limit);
    const model = worker([{ label: "username", text: text.slice(0, first?.end), score: 0.95 }]);
    await model.load(["account-id"]);

    expect(first?.end).toBeLessThan(text.length);
    expect(await model.page(text)).toMatchObject({ type: "hits", hits: [], dropped: 1 });
  });

  test("a span that holds no letter or digit is dropped and counted", async () => {
    const model = worker([{ label: "account_id", text: "#-#", score: 0.95 }]);
    await model.load(["account-id"]);

    expect(await model.page("Account #-# closed.")).toMatchObject({ type: "hits", hits: [], dropped: 1 });
  });
});

describe("rules", () => {
  const people: readonly Found[] = [
    { label: "full_name", text: "Ana Ferreira", score: 0.95 },
    { label: "company", text: "Orchard Mills Ltd", score: 0.95 },
  ];

  test("a kind switched off is not shown", async () => {
    expect(await readOn(people, "Ana Ferreira of Orchard Mills Ltd.", ["person"])).toEqual([{ text: "Ana Ferreira", identifier: "person", rule: "full_name", strong: true }]);
    expect(await readOn(people, "Ana Ferreira of Orchard Mills Ltd.", ["company"])).toEqual([{ text: "Orchard Mills Ltd", identifier: "company", rule: "company", strong: true }]);
  });

  test("labels that no kind holds are never shown", async () => {
    expect(await readOn([{ label: "password", text: "hunter2", score: 0.99 }], "Password: hunter2.")).toEqual([]);
  });

  test.each(modelSpec.kinds.map(({ id, labels: [label], threshold }) => ({ id, label, threshold })))("$id is cut at $threshold", async ({ id, label, threshold }) => {
    const found = [
      { label: label ?? "", text: "Below", score: threshold - 0.02 },
      { label: label ?? "", text: "Above", score: threshold + 0.02 },
    ];

    expect((await readOn(found, "Below and Above.", [id])).map(({ text: read }) => read)).toEqual(["Above"]);
  });

  test("a span inside a longer span of its kind is dropped; two at the same place both stay", async () => {
    const found = [
      { label: "full_name", text: "John Smith", score: 0.95 },
      { label: "person", text: "John Smith", score: 0.7 },
      { label: "first_name", text: "John", score: 0.99 },
      { label: "last_name", text: "Smith", score: 0.99 },
      { label: "city", text: "Smith", score: 0.95 },
    ];

    // The same text under two labels of other kinds is not nested: "Smith" stays as a city.
    expect(await readOn(found, "Paid to John Smith.")).toEqual([
      { text: "John Smith", identifier: "person", rule: "person", strong: false },
      { text: "John Smith", identifier: "person", rule: "full_name", strong: true },
      { text: "Smith", identifier: "address", rule: "city", strong: true },
    ]);
  });

  const address: readonly Found[] = [
    { label: "street_address", text: "14 Orchard Lane", score: 0.6 },
    { label: "city", text: "Leeds", score: 0.95 },
    { label: "postal_code", text: "LS6 2QT", score: 0.7 },
  ];

  test("address parts are joined across a comma and spaces, with the highest score of the parts", async () => {
    expect(await readOn(address, "Lives at 14 Orchard Lane, Leeds  LS6 2QT today.")).toEqual([{ text: "14 Orchard Lane, Leeds LS6 2QT", identifier: "address", rule: "address", strong: true }]);
  });

  test("address parts are joined across one line end, and not across two", async () => {
    expect(await readOn(address, "14 Orchard Lane,\nLeeds LS6 2QT")).toEqual([{ text: "14 Orchard Lane, Leeds LS6 2QT", identifier: "address", rule: "address", strong: true }]);
    expect(await readOn(address, "14 Orchard Lane\n\nLeeds LS6 2QT")).toEqual([
      { text: "14 Orchard Lane", identifier: "address", rule: "street_address", strong: false },
      { text: "Leeds LS6 2QT", identifier: "address", rule: "address", strong: true },
    ]);
  });

  test("address parts that overlap are joined", async () => {
    const found = [
      { label: "street_address", text: "14 Orchard Lane", score: 0.6 },
      { label: "address", text: "Lane, Leeds", score: 0.55 },
    ];

    expect(await readOn(found, "At 14 Orchard Lane, Leeds.")).toEqual([{ text: "14 Orchard Lane, Leeds", identifier: "address", rule: "address", strong: false }]);
  });

  test("address parts are not joined across other words", async () => {
    expect(await readOn(address, "14 Orchard Lane, near Leeds.")).toEqual([
      { text: "14 Orchard Lane", identifier: "address", rule: "street_address", strong: false },
      { text: "Leeds", identifier: "address", rule: "city", strong: true },
    ]);
  });

  test("a country alone is dropped; a country joined is shown", async () => {
    const found = [
      { label: "country", text: "India", score: 0.97 },
      { label: "city", text: "Kolkata", score: 0.8 },
    ];

    expect(await readOn(found, "Nationality: India")).toEqual([]);
    expect(await readOn(found, "Born in Kolkata, India")).toEqual([{ text: "Kolkata, India", identifier: "address", rule: "address", strong: true }]);
  });

  test("a span is strong at 0.9 or more", async () => {
    const found = [
      { label: "company", text: "Orchard Mills", score: 0.91 },
      { label: "full_name", text: "Ana Ferreira", score: 0.89 },
    ];

    expect(await readOn(found, "Ana Ferreira of Orchard Mills.")).toEqual([
      { text: "Ana Ferreira", identifier: "person", rule: "full_name", strong: false },
      { text: "Orchard Mills", identifier: "company", rule: "company", strong: true },
    ]);
  });
});

describe("hits", () => {
  test("a hit's text is read from the page at its characters, with its kind's type and its label as its rule", async () => {
    const model = worker([{ label: "tax_number", text: "AB123456C", score: 0.85 }]);
    await model.load();
    // "𝒜" is two UTF-16 units and one character: the hit's indexes are the page's characters.
    const reply = await model.page("𝒜 ref:\nAB123456C");

    expect(reply).toEqual({
      type: "hits",
      run: 1,
      page: 0,
      hits: [{ page: 0, start: 7, end: 16, text: "AB123456C", identifier: "tax-id", evidence: [{ kind: "model", level: "format" }], rule: "tax_number", recognizer: "model:gliner2-pii" }],
      dropped: 0,
    });
  });
});

describe("loading", () => {
  test("a model that passes the self-test is ready, with its spec's id and the thread count", async () => {
    expect(await worker([]).load()).toEqual({ type: "ready", run: 1, specId: "gliner2-pii", threads: 4 });
  });

  test("the spec's self-test is made up, short, and holds a ligature, an accented name and a name in an Indian script", () => {
    const { text, spans } = modelSpec.selfTest;
    expect(tokensOf(text)).toBeLessThan(limit);
    expect(text).toMatch(/ﬁ/u);
    expect(text).toMatch(/[À-ſ]/u);
    expect(text).toMatch(/\p{Script=Devanagari}/u);
    expect(spans.length).toBeGreaterThan(0);
  });

  test("the self-test ignores spans it does not expect", async () => {
    expect(await worker([{ label: "email", text: "Leeds", score: 0.95 }]).load()).toMatchObject({ type: "ready" });
  });

  test("the self-test fails when an expected span is missing", async () => {
    const model = worker([]);
    const [first, ...rest] = modelSpec.selfTest.spans;
    const spec = { ...modelSpec, selfTest: { ...modelSpec.selfTest, spans: [...rest, { label: "email", start: first?.start ?? 0, end: first?.end ?? 1 }] } };

    expect(await worker([], { spec }).load()).toEqual({ type: "failed", run: 1, code: "self-test-failed", threads: 4 });
    expect(await model.load()).toMatchObject({ type: "ready" });
  });

  test("the self-test fails when an expected span has moved", async () => {
    const spans = modelSpec.selfTest.spans.map((span, at) => (at === 0 ? { ...span, end: span.end + 1 } : span));
    const spec = { ...modelSpec, selfTest: { ...modelSpec.selfTest, spans } };

    expect(await worker([], { spec }).load()).toEqual({ type: "failed", run: 1, code: "self-test-failed", threads: 4 });
  });

  test("a self-test that expects nothing, or whose window fails, fails", async () => {
    const adapter = adapterOver(standIn([], () => "right", []));
    expect(await passesSelfTest(adapter, { ...modelSpec.selfTest, spans: [] })).toBe(false);

    const broken = adapterOver(standIn(selfTestFound, () => "throws", []));
    expect(await worker([], { loaded: { adapter: broken, threads: 2 } }).load()).toEqual({ type: "failed", run: 1, code: "self-test-failed", threads: 2 });
  });

  test("a load that fails is answered with its code, and the thread count once the runtime had started", async () => {
    expect(await worker([], { loaded: { failed: "runtime-failed" } }).load()).toEqual({ type: "failed", run: 1, code: "runtime-failed" });
    expect(await worker([], { loaded: { failed: "model-damaged", threads: 4 } }).load()).toEqual({ type: "failed", run: 1, code: "model-damaged", threads: 4 });
  });

  test("a page for a run whose model is not loaded is a fault", async () => {
    const model = worker([]);
    expect(() => model.page("Ana")).toThrow();

    await model.load();
    const handle = modelHandler(modelSpec, async () => ({ failed: "model-missing" }));
    await handle(request({ type: "load", run: 2, kinds: [] }));
    expect(() => handle(request({ type: "page", run: 2, page: 0, chars: ["A"] }))).toThrow();
  });
});

describe("a window whose answer cannot be used", () => {
  let model: ReturnType<typeof worker>;

  beforeEach(async () => {
    model = worker([{ label: "full_name", text: "Ana Ferreira", score: 0.95 }]);
    await model.load();
  });

  test.each<Answer>(["wrong-size", "not-a-number", "not-floats", "throws"])("%s fails the stage at that page, with the thread count", async (how) => {
    expect(await model.page("Ana Ferreira.", 0)).toMatchObject({ type: "hits", page: 0 });

    model.answerFromNowOn(how);

    expect(await model.page("Ana Ferreira.", 1)).toEqual({ type: "failed", run: 1, code: "inference-failed", threads: 4 });
  });
});
