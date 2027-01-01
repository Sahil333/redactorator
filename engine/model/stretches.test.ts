import { describe, expect, test } from "vitest";
import type { PageChar, PageText } from "./document";
import { isPageIndex, pointBox, type Box, type PageIndex } from "./geometry";
import type { Mark, TextPiece } from "./marks";
import { customMarkType } from "./markTypes";
import { rangeBoxes, rangeText } from "./pageText";
import type { Merges } from "./acrossFiles";
import type { OneValue } from "./oneValues";
import type { Texts } from "./selection";
import { emptyTable, give } from "./standIns";
import { keyOf } from "./match";
import { needsPageText, stretchesOf, stretchValues, type DocumentStretches } from "./stretches";

function pageIndex(n: number): PageIndex {
  if (!isPageIndex(n)) throw new Error("Not a page index");
  return n;
}

function boxAt(x: number): Box {
  const box = pointBox(72 + x * 6, 80, 78 + x * 6, 96);
  if (box === undefined) throw new Error("Not a box");
  return box;
}

/** A page of 6 pt letters; each "\n" ends a line and has no box, as `PageText` keeps line ends. */
const pageOf = (letters: string): PageText => ({
  chars: [...letters].map((c, at): PageChar => (c === "\n" ? { c, box: undefined } : { c, box: boxAt(at) })),
});

const [first, second] = [pageIndex(0), pageIndex(1)];

/** A text mark of `type` over [start, end) of each page named, with the letters `rangeText` reads there. */
function textMark(id: number, type: string, texts: Texts, ...ranges: readonly [PageIndex, number, number][]): Mark {
  const pieces = ranges.map(([page, start, end]): TextPiece => {
    const text = texts.get(page);
    if (text === undefined) throw new Error("No such page");
    return { page, start, end, boxes: rangeBoxes(text, start, end), text: rangeText(text, start, end) };
  });
  const [one, ...more] = pieces;
  if (one === undefined) throw new Error("No range");
  return { id, type, linkId: "", isNew: false, target: { kind: "text", text: pieces.map((piece) => piece.text).join(" "), pieces: [one, ...more] } };
}

const onePage = (letters: string): Texts => new Map([[first, pageOf(letters)]]);

/** The stretches as their texts, types and ranges, which must have been worked out. */
const noMerges: Merges = { own: [], others: [] };

function stretched(marks: readonly Mark[], texts: Texts, oneValues: readonly OneValue[] = []): DocumentStretches {
  const found = stretchesOf(marks, { own: oneValues, others: [] }, texts);
  if (typeof found === "string") throw new Error(found);
  return found;
}

const summary = (marks: readonly Mark[], texts: Texts) =>
  stretched(marks, texts).stretches.map(({ text, type, key, ranges }) => ({ text, type, key, ranges: ranges.map(({ page, start, end }) => [page, start, end]) }));

describe("the nine overlap cases", () => {
  const texts = onePage("Dear Jane Roe Smith, at 1 High Street");

  test("A. one mark inside another: the stretch is the outer mark", () => {
    const marks = [textMark(1, "person", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 10, 13])];
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 5, 13]] }]);
  });

  test("B. the same characters with two types: one stretch, of the type that comes first", () => {
    const address = [textMark(1, "address", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 5, 13])];
    expect(summary(address, texts)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 5, 13]] }]);
    const custom = [textMark(1, customMarkType("Client").id, texts, [first, 5, 13]), textMark(2, "us-ssn", texts, [first, 5, 13])];
    expect(summary(custom, texts)[0]?.type).toBe("us-ssn");
    const customs = [textMark(1, customMarkType("b").id, texts, [first, 5, 13]), textMark(2, customMarkType("a").id, texts, [first, 5, 13])];
    expect(summary(customs, texts)[0]?.type).toBe(customMarkType("a").id);
    const prefix = [textMark(1, customMarkType("ab").id, texts, [first, 5, 13]), textMark(2, customMarkType("a").id, texts, [first, 5, 13])];
    expect(summary(prefix, texts)[0]?.type).toBe(customMarkType("a").id);
    // By UTF-16 units U+1F600 would come first; by code points U+FFFD does.
    const points = [textMark(1, customMarkType("\u{1F600}").id, texts, [first, 5, 13]), textMark(2, customMarkType("�").id, texts, [first, 5, 13])];
    expect(summary(points, texts)[0]?.type).toBe(customMarkType("�").id);
  });

  test("C. partial overlap of one type: one stretch with the joined text", () => {
    const marks = [textMark(1, "person", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 10, 19])];
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe Smith", type: "person", key: "jane roe smith", ranges: [[0, 5, 19]] }]);
  });

  test("D. partial overlap of two types: the mark with the most characters gives the type", () => {
    const marks = [textMark(1, "person", texts, [first, 5, 13]), textMark(2, "address", texts, [first, 10, 37])];
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe Smith, at 1 High Street", type: "address", key: "jane roe smith, at 1 high street", ranges: [[0, 5, 37]] }]);
    const even = [textMark(1, "address", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 10, 18])];
    expect(summary(even, texts)[0]?.type).toBe("person");
  });

  test("E. a chain: one stretch", () => {
    const marks = [textMark(1, "person", texts, [first, 5, 10]), textMark(2, "person", texts, [first, 8, 15]), textMark(3, "person", texts, [first, 14, 19])];
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe Smith", type: "person", key: "jane roe smith", ranges: [[0, 5, 19]] }]);
  });

  test("F. a removal over part of a stretch: the removal stays one, and the stretch keeps its whole text", () => {
    const redacted = textMark(2, "other", texts, [first, 10, 13]);
    const box: Mark = { id: 3, type: "other", linkId: "", isNew: false, target: { kind: "box", page: first, box: boxAt(11) } };
    const marks = [textMark(1, "person", texts, [first, 5, 13]), redacted, box];
    expect(stretched(marks, texts).removals).toEqual([redacted, box]);
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 5, 13]] }]);
  });

  test("G. over a line break or a page break: one stretch", () => {
    const lines = onePage("Dear Jane\nRoe Smith");
    expect(summary([textMark(1, "person", lines, [first, 5, 13])], lines)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 5, 13]] }]);
    const pages: Texts = new Map([
      [first, pageOf("Dear Jane")],
      [second, pageOf("Roe, hello")],
    ]);
    const across = [textMark(1, "person", pages, [first, 5, 9], [second, 0, 4])];
    expect(summary(across, pages)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 5, 9], [1, 0, 3]] }]);
  });

  test("H. overlap in one document only: each document has its own stretches", () => {
    const overlapping = [textMark(1, "person", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 10, 19])];
    const apart = [textMark(1, "person", texts, [first, 5, 9]), textMark(2, "person", texts, [first, 10, 19])];
    expect(summary(overlapping, texts).map(({ text }) => text)).toEqual(["Jane Roe Smith"]);
    expect(summary(apart, texts).map(({ text }) => text)).toEqual(["Jane", "Roe Smith"]);
  });

  test("I. a value only inside stretches makes no stretch of its own, so it is given no record", () => {
    const marks = [textMark(1, "person", texts, [first, 5, 13]), textMark(2, "person", texts, [first, 10, 13])];
    const { stretches } = stretched(marks, texts);
    expect(stretches.map(({ key }) => key)).toEqual(["jane roe"]);
    expect(give(emptyTable, stretches).given.map(({ key }) => key)).toEqual(["jane roe"]);
  });
});

describe("the ends of a stretch", () => {
  test("leave out punctuation at both ends, which stays in the file", () => {
    const texts = onePage("To Jane Roe, call (555) 123-4567.");
    const marks = [textMark(1, "person", texts, [first, 3, 12]), textMark(2, "phone", texts, [first, 18, 33])];
    expect(summary(marks, texts)).toEqual([
      { text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 3, 11]] },
      { text: "(555) 123-4567", type: "phone", key: "(555) 1234567", ranges: [[0, 18, 32]] },
    ]);
  });

  test("keep a bracket at an end whose partner is inside, and leave out a pair around the whole value (decision 56)", () => {
    const texts = onePage("Fax [(555) 987-6543], or (Jane Roe).");
    const marks = [textMark(1, "phone", texts, [first, 4, 21]), textMark(2, "person", texts, [first, 25, 36])];
    expect(summary(marks, texts)).toEqual([
      { text: "(555) 987-6543", type: "phone", key: "(555) 9876543", ranges: [[0, 5, 19]] },
      { text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 26, 34]] },
    ]);
  });

  test("leave out white space that a mark's text does not show, and line ends in the part left out", () => {
    const texts = onePage("Dear  Jane Roe -\n (x");
    const marks = [textMark(1, "person", texts, [first, 4, 19])];
    expect(marks[0]?.target).toMatchObject({ text: "Jane Roe - (" });
    expect(summary(marks, texts)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[0, 6, 14]] }]);
  });

  test("drop a part on a page that has no letter or digit", () => {
    const pages: Texts = new Map([
      [first, pageOf("Dear —")],
      [second, pageOf("Jane Roe")],
    ]);
    expect(summary([textMark(1, "person", pages, [first, 5, 6], [second, 0, 8])], pages)).toEqual([{ text: "Jane Roe", type: "person", key: "jane roe", ranges: [[1, 0, 8]] }]);
  });
});

describe("removals", () => {
  const texts = onePage("Ref: --- and Jane");

  test("are drawn boxes, marks of the type Redacted, and marks with no letter or digit", () => {
    const dashes = textMark(1, "person", texts, [first, 5, 8]);
    const redacted = textMark(2, "other", texts, [first, 13, 17]);
    const { removals, stretches } = stretched([dashes, redacted], texts);
    expect(removals).toEqual([dashes, redacted]);
    expect(stretches).toEqual([]);
    expect(needsPageText([dashes, redacted])).toBe(false);
  });

  test("leave stretches apart: a removal never joins two stretches", () => {
    const marks = [textMark(1, "person", texts, [first, 0, 3]), textMark(2, "other", texts, [first, 2, 15]), textMark(3, "person", texts, [first, 13, 17])];
    expect(summary(marks, texts).map(({ text }) => text)).toEqual(["Ref", "Jane"]);
  });
});

describe("working out stretches", () => {
  test("orders them by page, then by start", () => {
    const pages: Texts = new Map([
      [first, pageOf("Ann and Bob")],
      [second, pageOf("Cy")],
    ]);
    const marks = [textMark(1, "person", pages, [second, 0, 2]), textMark(2, "person", pages, [first, 8, 11]), textMark(3, "person", pages, [first, 0, 3])];
    expect(summary(marks, pages).map(({ text }) => text)).toEqual(["Ann", "Bob", "Cy"]);
  });

  test("needs the page text of every page a stretch is on", () => {
    const texts = onePage("Jane");
    expect(stretchesOf([textMark(1, "person", texts, [first, 0, 4])], noMerges, new Map())).toBe("page-text-missing");
  });

  test("fails a document with a mark whose letters are not at its offsets", () => {
    const texts = onePage("Jane");
    const marks = [textMark(1, "person", texts, [first, 0, 4])];
    expect(stretchesOf(marks, noMerges, onePage("Joan"))).toBe("mark-lost");
  });
});

describe("the ends of a stretch and its key", () => {
  test("keep a combining accent that follows the last letter, with the key the mark's text has", () => {
    const texts = onePage("Dear Rene\u0301, hi");
    const mark = textMark(1, "person", texts, [first, 5, 11]);
    const [stretch] = summary([mark], texts);
    expect(stretch).toEqual({ text: "Rene\u0301", type: "person", key: keyOf("Rene\u0301"), ranges: [[0, 5, 10]] });
    expect(stretch?.key).toBe(keyOf(mark.target.kind === "text" ? mark.target.text : ""));
    // `keyOf` reads each character on its own, so the accent is not part of the key.
    expect(stretch?.key).toBe("rene");
  });

  test("keep a sign whose compatibility form holds letters, as the mark's key does", () => {
    const texts = onePage("Acme\u2122 Ltd");
    const mark = textMark(1, "person", texts, [first, 0, 5]);
    expect(summary([mark], texts)).toEqual([{ text: "Acme\u2122", type: "person", key: "acmetm", ranges: [[0, 0, 5]] }]);
    expect(keyOf("Acme\u2122")).toBe("acmetm");
  });
});

describe("the values stand-ins are given to", () => {
  const texts = onePage("Dear Jane Roe Smith, at 1 High Street");
  const mark = (id: number, type: string, start: number, end: number) => textMark(id, type, texts, [first, start, end]);

  test("need the page text only where two marks partly overlap", () => {
    const covered = [[mark(1, "person", 5, 13)], [mark(1, "person", 5, 13), mark(2, "person", 10, 13)], [mark(1, "address", 5, 13), mark(2, "person", 5, 13)]];
    const overlapping = [
      [mark(1, "person", 5, 13), mark(2, "person", 10, 19)],
      [mark(1, "person", 5, 13), mark(2, "address", 10, 37)],
      [mark(1, "person", 5, 10), mark(2, "person", 8, 15), mark(3, "person", 14, 19)],
    ];
    for (const marks of covered) {
      expect(needsPageText(marks)).toBe(false);
      expect(stretchValues(marks, noMerges, new Map())).not.toBe("page-text-missing");
    }
    for (const marks of overlapping) {
      expect(needsPageText(marks)).toBe(true);
      expect(stretchValues(marks, noMerges, new Map())).toBe("page-text-missing");
      expect(stretchValues(marks, noMerges, texts)).toEqual(stretched(marks, texts).stretches.map(({ type, key, text }) => ({ type, key, text })));
    }
  });

  test("are ordered by each first mark's page and start, without page text", () => {
    const pages: Texts = new Map([
      [first, pageOf("Ann and Bob")],
      [second, pageOf("Cy")],
    ]);
    const marks = [textMark(1, "person", pages, [second, 0, 2]), textMark(2, "person", pages, [first, 8, 11]), textMark(3, "person", pages, [first, 0, 3])];
    expect(stretchValues(marks, noMerges, new Map())).toEqual([
      { type: "person", key: "ann", text: "Ann" },
      { type: "person", key: "bob", text: "Bob" },
      { type: "person", key: "cy", text: "Cy" },
    ]);
  });

  test("worked out from the marks alone agree with those read on the page", () => {
    const punctuated = onePage("To Jane Roe, call (555) 123-4567.");
    const pages: Texts = new Map([
      [first, pageOf("Dear Jane")],
      [second, pageOf("Roe, hello")],
    ]);
    const spaced = onePage("Dear  Jane Roe -\n (x");
    const commas = onePage("Jane Roe, hi");
    const accent = onePage("Dear Rene\u0301, hi");
    const sign = onePage("Acme\u2122 Ltd");
    const split: Texts = new Map([
      [first, pageOf("Dear Rene")],
      [second, pageOf("\u0301, hi")],
    ]);
    const documents: [Texts, Mark[]][] = [
      [punctuated, [textMark(1, "person", punctuated, [first, 3, 12]), textMark(2, "phone", punctuated, [first, 18, 33])]],
      [pages, [textMark(1, "person", pages, [first, 5, 9], [second, 0, 4])]],
      [spaced, [textMark(1, "person", spaced, [first, 4, 19])]],
      [spaced, [textMark(1, "person", spaced, [first, 5, 14])]],
      [commas, [textMark(1, "address", commas, [first, 0, 9]), textMark(2, "person", commas, [first, 0, 8])]],
      [commas, [textMark(1, "address", commas, [first, 0, 9]), textMark(2, "person", commas, [first, 5, 8])]],
      [texts, [mark(1, "address", 5, 13), mark(2, "person", 5, 13)]],
      [accent, [textMark(1, "person", accent, [first, 5, 11])]],
      [sign, [textMark(1, "person", sign, [first, 0, 5])]],
      [split, [textMark(1, "person", split, [first, 5, 9], [second, 0, 2])]],
    ];
    for (const [pageTexts, marks] of documents) {
      expect(needsPageText(marks)).toBe(false);
      const fromPage = stretched(marks, pageTexts).stretches.map(({ type, key, text }) => ({ type, key, text }));
      expect(stretchValues(marks, noMerges, new Map())).toEqual(fromPage);
    }
  });
});
