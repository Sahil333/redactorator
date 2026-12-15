import { describe, expect, test } from "vitest";
import { isFinal, loadingJson, ocrPageJson, parseLoading, parseOcrPage, withUnplaced, type OcrPage, type PageOutcome } from "./ocr";

const read: OcrPage = {
  stamp: { engine: "paddleocr-pp-ocrv5", detector: "ab12", recognizer: "cd34", maxSide: 3300 },
  outcome: "read",
  words: [
    {
      text: "Claim",
      quad: [
        [72, 100],
        [110.5, 100],
        [110.5, 112],
        [72, 112],
      ],
      line: 0,
      score: 0.97,
    },
    {
      text: "𝑢nit",
      quad: [
        [120, 100],
        [150, 100],
        [150, 112],
        [120, 112],
      ],
      line: 0,
      score: 0.5,
      unplaced: true,
    },
  ],
};

describe("a page's stored words", () => {
  test("reads back what it writes, each outcome and the loading mark included", () => {
    expect(parseOcrPage(ocrPageJson(read))).toEqual(read);
    for (const outcome of ["none", { progress: 1 }, { progress: 2 }, { failed: "interrupted" }, { failed: "picture-too-large" }] as const) {
      expect(parseOcrPage(ocrPageJson({ outcome, words: [] }))).toEqual({ outcome, words: [] });
    }
    expect(parseLoading(loadingJson(2))).toBe(2);
  });

  test("calls only a page with progress not final", () => {
    const outcomes: PageOutcome[] = ["none", "read", { failed: "engine-error" }, { progress: 1 }, { progress: 2 }];
    expect(outcomes.map((outcome) => isFinal(outcome))).toEqual([true, true, true, false, false]);
  });

  test("marks exactly the words the layer left out, and leaves a page that needs no change as it is", () => {
    expect(withUnplaced(read, new Set([1]))).toBe(read);
    expect(withUnplaced(read, new Set([0])).words.map(({ unplaced }) => unplaced)).toEqual([true, undefined]);
  });

  test("reads a damaged file, a newer one, or one with an unknown outcome or a third attempt as none at all", () => {
    const text = ocrPageJson(read);
    for (const broken of [
      "not json",
      text.replace('"version":1', '"version":2'),
      text.replace('"outcome":"read"', '"outcome":"lost"'),
      text.replace('"outcome":"read"', '"outcome":{"progress":3}'),
      text.replace('"outcome":"read"', '"outcome":{"failed":"tired"}'),
      text.replace('"unplaced":true', '"unplaced":false'),
      text.replace('"engine":"paddleocr-pp-ocrv5"', '"engine":""'),
      text.replace('"line":0', '"line":-1'),
    ]) {
      expect(parseOcrPage(broken)).toBeUndefined();
    }
    expect(parseLoading(loadingJson(1).replace('"attempt":1', '"attempt":3'))).toBeUndefined();
    expect(parseLoading("{}")).toBeUndefined();
  });
});
