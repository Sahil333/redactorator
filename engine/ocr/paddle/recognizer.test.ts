import { expect, test } from "vitest";
import { decode } from "./recognizer";

// Classes: blank, "a", "b", "c", and the space last, as `charsOf` orders them.
const chars = ["<blank>", "a", "b", "c", " "];
const BLANK = 0;
const SPACE = 4;

/** A crop's steps from each step's class, every one read with probability 1. */
const steps = (classes: readonly number[]) => ({ best: Uint16Array.from(classes), probability: Float32Array.from(classes, () => 1) });

test("each edge between two letters lies halfway between their steps and half a step on, a fraction of the word's length (T47)", () => {
  // "abc" read at steps 2, 6 and 8; a space at 12; "ca" at 14 and 19. Twenty steps over a crop as
  // wide as the batch: a step is a twentieth of it.
  const classes = Array.from({ length: 20 }, () => BLANK);
  for (const [at, c] of [[2, 1], [6, 2], [8, 3], [12, SPACE], [14, 3], [19, 1]] as const) classes[at] = c;
  const { text, spans } = decode(steps(classes), chars, 20, 20);
  expect(text).toBe("abc ca");
  const [abc, ca] = spans;
  if (abc === undefined || ca === undefined) throw new Error("Two words expected");
  // "abc" runs from step 1.5 to 9.5: its edges at 4.5 and 7.5.
  expect(abc[0]).toBe("abc");
  expect(abc[1]).toBeCloseTo(1.5 / 20);
  expect(abc[2]).toBeCloseTo(9.5 / 20);
  expect(abc[3]?.[0]).toBeCloseTo(3 / 8);
  expect(abc[3]?.[1]).toBeCloseTo(6 / 8);
  // "ca" runs from step 13.5 to 20.5, held at the crop's end, 20: its edge at 17.
  expect(ca[1]).toBeCloseTo(13.5 / 20);
  expect(ca[2]).toBe(1);
  expect(ca[3]?.[0]).toBeCloseTo(3.5 / 6.5);
});

test("a word of one letter has no edges", () => {
  const classes = [BLANK, 1, BLANK, BLANK];
  const [only] = decode(steps(classes), chars, 4, 4).spans;
  expect(only?.[0]).toBe("a");
  expect(only).toHaveLength(3);
});
