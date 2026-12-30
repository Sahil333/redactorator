import { describe, expect, test } from "vitest";
import { decodeSource, readSource } from "./source";

const ZERO_WIDTH_SPACE = "\u200b";
const BYTE_ORDER_MARK = "\ufeff";

/** Each entry of `source`, with the part of the source it stands for. */
const read = (source: string) => readSource(source).entries.map(({ c, from, to }) => [c, source.slice(from, to)]);
const charsOf = (source: string) =>
  readSource(source)
    .entries.map(({ c }) => c)
    .join("");

describe("readSource", () => {
  test("gives each character an entry, one outside the basic plane included", () => {
    expect(read("a \u{1F64F}\tb")).toEqual([["a", "a"], [" ", " "], ["\u{1F64F}", "\u{1F64F}"], ["\t", "\t"], ["b", "b"]]);
  });

  test.each([["LF", "\n"], ["CRLF", "\r\n"], ["CR", "\r"], ["a line separator", "\u2028"], ["a paragraph separator", "\u2029"]])("reads %s as one line end", (_name, end) => {
    expect(read(`a${end}b`)).toEqual([["a", "a"], ["\n", end], ["b", "b"]]);
    expect(charsOf(`a${end}${end}b`)).toBe("a\n\nb");
  });

  test("reads a line end after a carriage return and a line end as two", () => {
    expect(read("\r\n\n\r")).toEqual([["\n", "\r\n"], ["\n", "\n"], ["\n", "\r"]]);
  });

  test.each([["> "], [">"], [">> "], ["> > "], [" > "], [">  >> "]])("puts the marks %j of a quoted line with the line end before them", (marks) => {
    const { entries, quotes } = readSource(`a\n${marks}b`);
    expect(read(`a\n${marks}b`)).toEqual([["a", "a"], ["\n", `\n${marks}`], ["b", "b"]]);
    expect(quotes).toEqual([{ start: 2, text: marks }]);
    expect(entries).toHaveLength(3);
  });

  test("takes one space after the last mark, and leaves the rest of the line's", () => {
    expect(charsOf("a\n>  b")).toBe("a\n b");
    expect(charsOf("a\n  b > c")).toBe("a\n  b > c");
  });

  test("gives the marks of the first line no entry, also after a byte-order mark", () => {
    expect(read("> Rajesh")).toHaveLength(6);
    expect(readSource("> Rajesh").quotes).toEqual([{ start: 0, text: "> " }]);
    expect(readSource("> Rajesh").entries[0]).toEqual({ c: "R", from: 2, to: 3 });
    expect(charsOf(`${BYTE_ORDER_MARK}> Rajesh`)).toBe("Rajesh");
  });

  test("reads a line of marks alone, and a value over a quoted line, as the lines they are", () => {
    expect(charsOf("a\n>\n> b\n>> c")).toBe("a\n\nb\nc");
  });

  test("reads a character with the accents after it as one, composed, over all of them", () => {
    expect(read("Jose\u0301.")).toEqual([["J", "J"], ["o", "o"], ["s", "s"], ["\u00e9", "e\u0301"], [".", "."]]);
    expect(read("\u0915\u094d\u0937")).toEqual([["\u0915\u094d", "\u0915\u094d"], ["\u0937", "\u0937"]]);
  });

  test("keeps an accent with nothing before it to stand on as an entry of its own", () => {
    expect(charsOf("\u0301a")).toBe("\u0301a");
    expect(charsOf("a \u0301b")).toBe("a \u0301b");
    expect(charsOf("a\n\u0301b")).toBe("a\n\u0301b");
  });

  test.each([
    ["a soft hyphen", "\u00ad"],
    ["a zero-width space", ZERO_WIDTH_SPACE],
    ["a joiner", "\u200d"],
    ["a non-joiner", "\u200c"],
    ["a word joiner", "\u2060"],
    ["a direction mark", "\u200f"],
    ["a direction isolate", "\u2066"],
    ["a byte-order mark", BYTE_ORDER_MARK],
    ["a variation selector", "\ufe0f"],
    ["a grapheme joiner", "\u034f"],
    ["a filler", "\u3164"],
  ])("gives %s no entry, and notes where it stood", (_name, invisible) => {
    expect(charsOf(`Ra${invisible}jesh`)).toBe("Rajesh");
    expect(readSource(`Ra${invisible}jesh`).gaps).toEqual([2]);
    expect(readSource(`Ra${invisible}${invisible}jesh`).gaps).toEqual([2]);
  });

  test("notes no gap where a space, a line end or the text's own end stands beside the invisible character", () => {
    const beside = [`${BYTE_ORDER_MARK}a`, `a ${ZERO_WIDTH_SPACE}b`, `a${ZERO_WIDTH_SPACE} b`, `a${ZERO_WIDTH_SPACE}\nb`, `a\n${ZERO_WIDTH_SPACE}b`, `a${ZERO_WIDTH_SPACE}`];
    for (const source of beside) expect(readSource(source).gaps, JSON.stringify(source)).toEqual([]);
  });

  test("what picks an emoji's look, or is drawn around a sign, is read as invisible", () => {
    expect(read("\u2764\ufe0fRa")).toEqual([["\u2764", "\u2764"], ["R", "R"], ["a", "a"]]);
    expect(readSource("1\ufe0f\u20e3Ra")).toMatchObject({ entries: [{ c: "1" }, { c: "R" }, { c: "a" }], gaps: [1] });
  });

  test("an accent after an invisible character still belongs to the character before both", () => {
    expect(read(`e${ZERO_WIDTH_SPACE}\u0301a`)).toEqual([["\u00e9", `e${ZERO_WIDTH_SPACE}\u0301`], ["a", "a"]]);
    expect(readSource(`e${ZERO_WIDTH_SPACE}\u0301a`).gaps).toEqual([]);
  });

  test("an empty text has no entries", () => {
    expect(readSource("")).toEqual({ source: "", entries: [], quotes: [], gaps: [], looks: [] });
  });
});

describe("decodeSource", () => {
  const encoder = new TextEncoder();

  test("keeps a byte-order mark", () => {
    expect(decodeSource(encoder.encode(`${BYTE_ORDER_MARK}Dear`))).toBe(`${BYTE_ORDER_MARK}Dear`);
  });

  test("takes no text that is not UTF-8, or that holds a NUL, as one in UTF-16 does", () => {
    expect(decodeSource(Uint8Array.from([0x52, 0xe9]))).toBeUndefined();
    expect(decodeSource(encoder.encode("R\0a\0"))).toBeUndefined();
  });

  test("notes what is drawn for an emoji, and leaves a character that turns the text's direction out", () => {
    expect(readSource("1\ufe0f\u20e3 a\u202eb\u200bc").looks).toEqual([{ at: 0, text: "1\ufe0f\u20e3" }]);
  });
});
