// Reasons for a unit test: the offset fault of textView.test.ts one step later, in the hits a
// recognizer gives; a hit's text must be what rangeText reads on the stored page, or a stored
// findings review would read as stale; a card after another group of four digits was missed
// (found in review); hits on one span must come in the order the resolver
// breaks ties by; a validator that throws must cost one value, not the page; and the retry after a
// rejected match counted one faulty value more than once (found in review).
import { describe, expect, test } from "vitest";
import type { PageChar, PageText } from "../model/document";
import { isPageIndex, pointBox, type PageIndex } from "../model/geometry";
import { rangeText } from "../model/pageText";
import { loadPacks } from "./loadPacks";
import { patternRecognizer } from "./patternRecognizer";
import type { Rule } from "./recognizer";
import { jsRegexEngine } from "./regexEngine";
import { validators } from "./validators";

const page = (index: number): PageIndex => {
  if (!isPageIndex(index)) throw new Error("Not a page index");
  return index;
};

function universal() {
  const loaded = loadPacks(["universal"]);
  if (loaded === undefined) throw new Error("The universal pack does not load");
  const recognizer = patternRecognizer(jsRegexEngine, validators);
  recognizer.load(loaded.packs, loaded.lists);
  return recognizer;
}

const card = "4111 1111 1111 1111";

describe("the payment card rule", () => {
  test("finds a card number after a character of two units and a ligature, at its own characters", () => {
    const chars = [..."𝒜 ", "ﬁ", ..."le: ", ...card, "."];
    const { hits, errors } = universal().detect(page(0), chars);
    expect(errors).toBe(0);
    expect(hits).toHaveLength(1);
    const [hit] = hits;
    expect(chars.slice(hit?.start, hit?.end).join("")).toBe(card);
    expect(hit).toMatchObject({ page: 0, start: 7, end: 26, text: card, identifier: "payment-card", rule: "payment-card", recognizer: "pattern" });
    expect(hit?.evidence).toEqual([{ kind: "checksum", level: "checked" }]);
  });

  test("leaves out a number that fails the check, and one inside a longer number", () => {
    const chars = [..."4111 1111 1111 1112 and 94111111111111111"];
    expect(universal().detect(page(0), chars).hits).toEqual([]);
  });

  test("finds a card number after another group of four digits, which a longer match took in", () => {
    const chars = [..."Ref 2026 ", ...card];
    expect(universal().detect(page(0), chars).hits.map(({ text }) => text)).toEqual([card]);
  });

  test("offers a stretch of a longer number in groups that passes Luhn", () => {
    // Accepted: from the characters alone this is the case above, a card after a year, and a
    // missed card is the worse error (docs/designs/auto-mode.md, The Problem).
    expect(universal().detect(page(0), [..."1111 4000 0000 0000 1232"]).hits.map(({ text }) => text)).toEqual(["4000 0000 0000 1232"]);
  });

  test("does not join a value across a line end", () => {
    const chars = [..."4111 1111", "\n", ..."1111 1111"];
    expect(universal().detect(page(0), chars).hits).toEqual([]);
  });
});

/** The stored page text the characters came from: a real box on each character but the line ends. */
function storedPage(chars: readonly string[]): PageText {
  return {
    chars: chars.map((c, index): PageChar => {
      const box = pointBox(index * 6, 72, index * 6 + 6, 84);
      if (c === "\n" || box === undefined) return { c: "\n", box: undefined };
      return { c, box };
    }),
  };
}

describe("a hit's text", () => {
  test("is what rangeText reads on the stored page, for a value followed by a line end", () => {
    const chars = [..."Card ", ...card, "\n", ..."Next line"];
    const [hit] = universal().detect(page(0), chars).hits;
    expect(hit?.text).toBe(card);
    expect(hit?.text).toBe(rangeText(storedPage(chars), hit?.start ?? 0, hit?.end ?? 0));
  });

  test("is what rangeText reads on the stored page, for a value across a line end", () => {
    const rule: Rule = { id: "test-name", identifier: "name", pattern: "([A-Z][a-z]+\\n[A-Z][a-z]+)", valueGroup: 1, needs: "format" };
    const recognizer = patternRecognizer(jsRegexEngine, validators);
    recognizer.load([{ id: "universal", version: "000000000000", rules: [rule] }], []);
    const chars = [..."to Jane", "\n", ..."Roe."];
    const [hit] = recognizer.detect(page(0), chars).hits;
    expect(hit?.text).toBe("Jane Roe");
    expect(hit?.text).toBe(rangeText(storedPage(chars), hit?.start ?? 0, hit?.end ?? 0));
  });
});

describe("hits on one span", () => {
  test("come in pack order, then in the order of the rules in a pack, whatever order the packs are loaded in", () => {
    const rule = (id: string): Rule => ({ id, identifier: id, pattern: "(\\d{6})", valueGroup: 1, needs: "format" });
    const recognizer = patternRecognizer(jsRegexEngine, validators);
    recognizer.load([
      { id: "us", version: "000000000000", rules: [rule("us-second"), rule("us-third")] },
      { id: "universal", version: "000000000000", rules: [rule("universal-first")] },
    ], []);
    const { hits } = recognizer.detect(page(0), [..."No 123456"]);
    expect(hits.map(({ rule: id, start, end }) => [id, start, end])).toEqual([
      ["universal-first", 3, 9],
      ["us-second", 3, 9],
      ["us-third", 3, 9],
    ]);
  });
});

describe("a validator that throws", () => {
  const rule: Rule = { id: "test-number", identifier: "account-number", pattern: "(\\d{4})", valueGroup: 1, needs: "checked", validator: "faulty" };
  const faulty = (value: string) => {
    if (value === "1111") throw new Error("A fault in the check");
    return true;
  };

  test("costs that value only: it is counted, not offered, and the page goes on", () => {
    const recognizer = patternRecognizer(jsRegexEngine, { faulty });
    recognizer.load([{ id: "universal", version: "000000000000", rules: [rule] }], []);
    const { hits, errors } = recognizer.detect(page(2), [..."1111 2222"]);
    expect(errors).toBe(1);
    expect(hits.map(({ text }) => text)).toEqual(["2222"]);
  });

  test("is counted once for a value the retry after a rejected match meets again", () => {
    const grouped: Rule = { id: "test-grouped", identifier: "account-number", pattern: "(\\d{4}(?: \\d{4})*)", valueGroup: 1, needs: "checked", validator: "faulty" };
    const recognizer = patternRecognizer(jsRegexEngine, { faulty: () => { throw new Error("A fault in the check"); } });
    recognizer.load([{ id: "universal", version: "000000000000", rules: [grouped] }], []);
    expect(recognizer.detect(page(0), [..."1111 2222 3333, 4444"]).errors).toBe(2);
  });
});

describe("a label with an apostrophe", () => {
  // The fixture's font writes U+2019 only (tests/e2e/label-pairing.spec.ts); U+2018 and U+02BC
  // stand for an apostrophe in some typeset and converted text.
  test.each(["’", "‘", "ʼ", "'"])("is named as the rule writes it when the page writes the apostrophe as %s", (apostrophe) => {
    const loaded = loadPacks(["us"]);
    if (loaded === undefined) throw new Error("The us pack does not load");
    const recognizer = patternRecognizer(jsRegexEngine, validators);
    recognizer.load(loaded.packs, loaded.lists);
    const [hit] = recognizer.detect(page(0), [...`Driver${apostrophe}s License: D5938217`]).hits;
    expect(hit?.evidence).toEqual([{ kind: "label", level: "labelled", label: "Driver's License", distance: 2 }]);
  });
});
