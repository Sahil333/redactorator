import { describe, expect, test } from "vitest";
import type { Finding, FindingPlace } from "./findings";
import { isPageIndex, pointBox } from "./geometry";
import type { Mark } from "./marks";
import { mergedKey } from "./merges";
import { coveredPlaces, hidingRows, listedFindings } from "./rows";

const page = 0;
const box = pointBox(72, 100, 80, 110);
if (!isPageIndex(page) || box === undefined) throw new Error("A bad page");

const at = (start: number, end: number): FindingPlace => ({ page, start, end });
const mark = (id: number, text: string, start: number, more: Partial<Mark> = {}): Mark => ({
  id, type: "person", linkId: "", isNew: false, target: { kind: "text", text, pieces: [{ ...at(start, start + text.length), boxes: [box], text }] }, ...more,
});
/** A value found at `places`, each ticked as `ticks` says. */
const found = (key: string, places: readonly FindingPlace[], ticks: readonly boolean[] = places.map(() => true), type = "person"): Finding => ({
  key, text: key, places, spans: places, reads: places.map(() => key), candidates: [{ identifier: type, level: "format", reasons: [] }], type, reasons: [], ticked: ticks.some(Boolean), ticks, parts: places.map(() => []), more: [], moreSpans: [], moreTicks: [],
});

// "SHAJI P. here, SHAJI there"
const longer = mark(1, "SHAJI P.", 0);
const shorter = [mark(2, "SHAJI", 0), mark(3, "SHAJI", 15)];

describe("a place wholly inside a longer one", () => {
  test("is the longer one's while that is hidden, if of its type", () => {
    expect([...coveredPlaces({ marks: [longer, ...shorter], visible: [] })]).toEqual([2]);
    expect([...coveredPlaces({ marks: shorter, visible: [longer] })]).toEqual([]);
    expect([...coveredPlaces({ marks: [{ ...longer, type: "company" }, ...shorter], visible: [] })]).toEqual([]);
    // One left visible under it is not listed either.
    expect([...coveredPlaces({ marks: [longer], visible: shorter })]).toEqual([2]);
    expect([...coveredPlaces({ marks: [longer, ...shorter], visible: [], lost: new Set([1]) })]).toEqual([]);
  });

  test("is a merged one's whatever its type", () => {
    expect([...coveredPlaces({ marks: [{ ...longer, type: "company", merged: true }, ...shorter], visible: [] })]).toEqual([2]);
  });

  test("is not listed as found, under a mark or a finding, and a value with no place left is no row", () => {
    const shaji = found("shaji", [at(0, 5), at(15, 20)]);
    expect(listedFindings([shaji, found("shaji p", [at(0, 8)])], { marks: [] }).map(({ key, places }) => [key, places.length])).toEqual([["shaji", 1], ["shaji p", 1]]);
    expect(listedFindings([shaji, found("shaji p", [at(0, 8)], [false])], { marks: [] })[0]?.places).toHaveLength(2);
    expect(listedFindings([found("shaji", [at(0, 5)])], { marks: [longer] })).toEqual([]);
    expect(listedFindings([found("shaji", [at(0, 5)], [true], "company")], { marks: [longer] })).toHaveLength(1);
    expect(coveredPlaces({ marks: shorter, visible: [], findings: [found("shaji p", [at(0, 8)])] }).size).toBe(1);
  });
});

test("the rows that hide something are one for each value listed, and one for the values of a merge", () => {
  const marks = [longer, ...shorter, mark(4, "Rao", 30)];
  expect([...hidingRows({ marks, merges: [] }).keys()]).toEqual(["shaji p", "shaji", "rao"]);
  const merges = [{ parts: ["shaji", "rao"].map((key) => ({ key, text: key, type: "person" })) }];
  expect([...hidingRows({ marks, merges }).keys()]).toEqual(["shaji p", mergedKey(["shaji", "rao"])]);
  expect([...hidingRows({ marks: [longer, shorter[0] ?? longer], merges: [] }).keys()]).toEqual(["shaji p"]);
});

test("5,000 places on one page are gone through in 100 ms", () => {
  const marks = Array.from({ length: 5000 }, (_, id) => mark(id, id % 2 === 0 ? "SHAJI P." : "SHAJI", Math.floor(id / 2) * 10));
  const began = performance.now();
  expect(coveredPlaces({ marks, visible: [] }).size).toBe(2500);
  expect(performance.now() - began).toBeLessThan(100);
});
