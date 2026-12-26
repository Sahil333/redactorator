import { describe, expect, test } from "vitest";
import { cutAt, cutKey, findAll, keptSpan, keyOf } from "./match";

/** Finds `value` in one page of text, and returns each place as the text it covers. */
function places(page: string, value: string): string[] {
  const chars = [...page];
  return findAll([chars], [keyOf(value)]).map(({ start, end }) => chars.slice(start, end).join(""));
}

describe("keyOf", () => {
  test("folds case, collapses spacing and drops punctuation at the ends", () => {
    expect(keyOf("  Jane \n  ROE, ")).toBe("jane roe");
  });

  test("drops the spaces, dashes and dots inside a number, but not those between words", () => {
    expect(keyOf("1234 5678")).toBe("12345678");
    expect(keyOf("1234-5678")).toBe("12345678");
    expect(keyOf("12.34.56")).toBe("123456");
    expect(keyOf("Smith-Jones")).toBe("smith-jones");
  });

  test("reads a ligature as its letters", () => {
    expect(keyOf("ﬁle")).toBe("file");
  });

  test("is empty for a value with no letters or digits", () => {
    expect(keyOf(" , ")).toBe("");
  });
});

/** `value` without the characters at its two ends that `keptSpan` drops. */
function keptText(value: string): string {
  const chars = [...value];
  const { start, end } = keptSpan(chars);
  return chars.slice(start, end).join("");
}

describe("a bracket at a value's end (decision 56)", () => {
  test.each([
    ["(555) 123-4567", "(555) 123-4567", "(555) 1234567"],
    ["(555) 123-4567,", "(555) 123-4567", "(555) 1234567"],
    ["Acme (UK)", "Acme (UK)", "acme (uk)"],
    ["Acme (UK),", "Acme (UK)", "acme (uk)"],
    ["Jane Roe (Ltd.),", "Jane Roe (Ltd.)", "jane roe (ltd.)"],
    ["(Jane Roe)", "Jane Roe", "jane roe"],
    ["((555) 123-4567)", "(555) 123-4567", "(555) 1234567"],
    ["[(555) 987-6543]", "(555) 987-6543", "(555) 9876543"],
    ["{AB-12} [x]", "{AB-12} [x]", "{ab-12} [x]"],
    ["555) 123-4567", "555) 123-4567", "555) 1234567"],
    ["(Ext 12", "Ext 12", "ext 12"],
    ["(555] 123", "555] 123", "555] 123"],
    ["(a) b (c)", "(a) b (c)", "(a) b (c)"],
    ["（555） 123", "（555） 123", "(555) 123"],
    ["Jane Roe,", "Jane Roe", "jane roe"],
  ])("%j keeps %j, keyed %j", (value, text, key) => {
    expect(keptText(value)).toBe(text);
    expect(keyOf(value)).toBe(key);
  });

  test("the key of the kept text is the key of the whole text, for any mix of brackets, punctuation and letters", () => {
    const alphabet = ["a", "1", " ", ",", ".", "-", "(", ")", "[", "]", "{", "}", "（", "）", "\u2474", "\u249c", "e", "\u0301", "\n"];
    let seed = 1;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed;
    };
    for (let round = 0; round < 20000; round++) {
      const value = Array.from({ length: next() % 9 }, () => alphabet[next() % alphabet.length]).join("");
      expect(keyOf(keptText(value)), JSON.stringify(value)).toBe(keyOf(value));
    }
  });
});

describe("findAll", () => {
  test("matches across case, spacing and line ends", () => {
    expect(places("Statement by JANE  ROE about it, signed by Jane\nRoe.", "Jane Roe")).toEqual(["JANE  ROE", "Jane\nRoe"]);
  });

  test("matches a number however its groups are written", () => {
    expect(places("Account 1234-5678, also 1234.5678 and 12345678.", "1234 5678")).toEqual(["1234-5678", "1234.5678", "12345678"]);
  });

  test("matches whole words only", () => {
    expect(places("Monroe met Roe and Roebuck; Roe's.", "Roe")).toEqual(["Roe", "Roe"]);
  });

  test("matches inside words at the ends a hand selection cut, and there alone", () => {
    const text = [..."Monroe met Roe and Roebuck; roebucks."];
    const found = (key: string) => findAll([text], [key]).map(({ start }) => start);
    expect(cutAt(text, 3, text, 6)).toBe("start");
    expect(cutAt(text, 19, text, 22)).toBe("end");
    expect(cutAt(text, 1, text, 4)).toBe("both");
    expect(cutAt(text, 11, text, 14)).toBeUndefined();
    expect(found(cutKey("roe", "start"))).toEqual([3, 11]);
    expect(found(cutKey("roe", "end"))).toEqual([11, 19, 28]);
    expect(found(cutKey("roe", "both"))).toEqual([3, 11, 19, 28]);
  });

  test("checks a word boundary only at an end of the key that is a letter or a digit", () => {
    expect(places("Tel(555) 123-4567; Call (555) 123-4567x and 1(555) 123-4567", "(555) 123-4567")).toEqual(["(555) 123-4567", "(555) 123-4567"]);
    expect(places("Acme (UK)s and Acme (UK).", "Acme (UK)")).toEqual(["Acme (UK)", "Acme (UK)"]);
  });

  test("finds a number alone on its line, between figures on the lines around it", () => {
    const chars = [..."10", "\n", ..."2026", "\n", ..."15"];
    expect(findAll([chars], [keyOf("2026")])).toEqual([{ key: 0, page: 0, start: 3, end: 7 }]);
  });

  test("never matches part of a longer number", () => {
    expect(places("Ref 91234 5678 and 1234 5678", "1234 5678")).toEqual(["1234 5678"]);
  });

  test("finds each key on each page, and never across a page break", () => {
    const pages = [[..."one Jane"], [..."Roe two Jane Roe"]];
    expect(findAll(pages, ["roe", keyOf("Jane Roe")])).toEqual([
      { key: 0, page: 1, start: 0, end: 3 },
      { key: 0, page: 1, start: 13, end: 16 },
      { key: 1, page: 1, start: 8, end: 16 },
    ]);
  });

  test("gives offsets into the page's characters, where a line end is one character", () => {
    const chars = ["D", "r", "\n", "J", "o", "\n", "\n"];
    expect(findAll([chars], [keyOf("Dr Jo")])).toEqual([{ key: 0, page: 0, start: 0, end: 5 }]);
  });
});
