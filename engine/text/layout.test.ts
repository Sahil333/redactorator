import { describe, expect, test } from "vitest";
import type { Box } from "../model/geometry";
import { rangeBoxes } from "../model/pageText";
import { lines, textTarget } from "../model/selection";
import { sheetPage, textSheet } from "../model/textSheet";
import { layOut } from "./layout";
import { readSource } from "./source";

/** Ten points a character, so that a line holds 67 of them. */
const TEN = (text: string) => [...text].length * 10;
const ON_A_LINE = 67;
const laidOut = (source: string) => layOut(readSource(source), TEN);
const boxAt = (source: string, at: number): Box => {
  const box = laidOut(source).chars[at]?.box;
  if (box === undefined) throw new Error("No box there");
  return box;
};

describe("layOut", () => {
  test("puts the entries side by side from the margin, and a line end's below", () => {
    const { chars, wraps } = laidOut("ab\nc");
    expect(chars.map(({ c, box }) => [c, box?.x0, box?.y0])).toEqual([["a", 24, 24], ["b", 34, 24], ["\n", undefined, undefined], ["c", 24, 42]]);
    expect(wraps).toEqual([]);
  });

  test("keeps empty lines, and the last line with no line end", () => {
    expect(boxAt("a\n\n\nb", 4).y0).toBe(24 + 3 * textSheet.line);
    expect(laidOut("a\n\nb").size).toEqual({ width: 720, height: 48 + 3 * textSheet.line });
  });

  test("wraps before a word that runs past the margin, and notes the wrap without adding to the text", () => {
    const source = `${"a".repeat(60)} card 4111 1111`;
    const { chars, wraps } = laidOut(source);
    expect(chars.map(({ c }) => c).join("")).toBe(source);
    expect(wraps).toEqual([source.indexOf("4111")]);
    expect(boxAt(source, source.indexOf("4111")).x0).toBe(textSheet.margin);
  });

  test("keeps every box inside the margins, in a word longer than a line and in a row of spaces", () => {
    for (const source of ["a".repeat(500), " ".repeat(500), `${" ".repeat(500)}b`, "\t".repeat(100)]) {
      for (const { box } of laidOut(source).chars) {
        expect(box?.x0).toBeGreaterThanOrEqual(textSheet.margin);
        expect(box?.x1).toBeLessThanOrEqual(textSheet.width - textSheet.margin);
      }
    }
  });

  test("a word longer than a line goes on in the next", () => {
    const { wraps = [] } = laidOut("a".repeat(150));
    expect(wraps.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...[0, ...wraps].map((at, index) => (wraps[index] ?? 150) - at))).toBeLessThanOrEqual(ON_A_LINE);
  });

  test("a tab goes to the next stop", () => {
    expect(boxAt("a\tb", 2).x0).toBe(textSheet.margin + textSheet.tab);
    expect(boxAt("abcd\tb", 5).x0).toBe(textSheet.margin + 2 * textSheet.tab);
  });

  test("the marks of a quoted line stand before its first letter, and can't be marked", () => {
    const { chars, quotes } = laidOut("a\n> b");
    expect(quotes).toEqual([{ start: 2, text: "> ", box: { x0: 24, y0: 42, x1: 44, y1: 58 } }]);
    expect(chars[2]?.box?.x0).toBe(44);
    expect(laidOut("> b").quotes?.[0]?.start).toBe(0);
    // A line of marks alone, which ends the text.
    expect(laidOut("a\n>").quotes?.[0]?.start).toBe(2);
  });

  test("marks deeper than half a line leave room for its text", () => {
    expect(boxAt(`a\n${">".repeat(200)} b`, 2).x0).toBeLessThanOrEqual(textSheet.width / 2);
  });

  test("a quoted line goes on under its own text, and the next line at the margin", () => {
    const source = `a\n> ${"b".repeat(60)} Rajesh\nc`;
    expect(boxAt(source, source.indexOf("Rajesh") - 2)).toMatchObject({ x0: 44, y0: 60 });
    expect(boxAt(source, source.length - 3)).toMatchObject({ x0: 24, y0: 78 });
  });

  test("an emoji is measured as it is drawn, with what an invisible character makes of it", () => {
    const { chars, looks } = layOut(readSource("\u2764\ufe0f \u{1F468}\u200d\u{1F469}"), (text) => (text === "\u2764\ufe0f" ? 20 : 10));
    expect(looks).toEqual([{ at: 0, text: "\u2764\ufe0f" }, { at: 2, text: "\u{1F468}\u200d" }]);
    expect(chars.map(({ box }) => (box === undefined ? 0 : box.x1 - box.x0))).toEqual([20, 10, 10, 1]);
  });

  test("a letter the font sets close to the one before still has a width", () => {
    const { chars } = layOut(readSource("fi"), (text) => (text === "f" ? 10 : 9));
    expect(chars[1]?.box?.x1).toBeGreaterThan(chars[1]?.box?.x0 ?? 0);
  });

  test("a mark over a wrap has a box on each line, and its text has no line end", () => {
    const source = `${"a".repeat(55)} Rajesh Sharma, Delhi`;
    const text = laidOut(source);
    const start = source.indexOf("Rajesh");
    const target = textTarget(new Map([[sheetPage, text]]), [{ page: sheetPage, start, end: start + "Rajesh Sharma".length }]);
    if (typeof target === "string") throw new Error(target);
    expect(target.text).toBe("Rajesh Sharma");
    expect(target.pieces[0].boxes.map(({ y0 }) => y0)).toEqual([24, 42]);
    expect(rangeBoxes(text, start + 7, start + 13)).toHaveLength(1);
  });

  test("a line of the text starts at a wrap, and the last one ends with the text", () => {
    const source = `${"a".repeat(60)} card 4111\nend`;
    const text = laidOut(source);
    expect(lines(text).map(({ start, end }) => source.slice(start, end))).toEqual([`${"a".repeat(60)} card `, "4111", "end"]);
  });

  test("a word with no end is measured in pieces", () => {
    let measured = 0;
    layOut(readSource("ab".repeat(20_000)), (text) => {
      measured += text.length;
      return text.length * 7;
    });
    expect(measured).toBeLessThan(2_000_000);
  });
});
