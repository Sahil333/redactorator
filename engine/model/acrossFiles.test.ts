import { describe, expect, test } from "vitest";
import { writtenAs } from "./acrossFiles";
import type { OneValue } from "./oneValues";

// "ann" stands for a value whose text is its key.
const value = (key: string, type = "person") => ({ key, type, text: key });
const merge = (main: string, ...others: readonly string[]): OneValue => ({ main, type: "person", rows: [main, ...others].map((key) => value(key)) });

describe("a value is written by the merges of every document", () => {
  const written = (key: string, own: readonly OneValue[], others: readonly OneValue[], type?: string) => writtenAs({ own, others }, value(key, type)).text;

  test("its own document's first, then on through the others'", () => {
    expect(written("ann", [merge("bea", "ann")], [merge("cat", "bea"), merge("dee", "ann")])).toBe("cat");
  });

  test("where the others disagree it follows none of them, and where they agree it follows them", () => {
    expect(written("ann", [], [merge("bea", "ann"), merge("cat", "ann")])).toBe("ann");
    expect(written("ann", [], [merge("bea", "ann"), merge("bea", "ann", "cat")])).toBe("bea");
  });

  test("two documents that merge the same values, each by another main spelling, write one", () => {
    const [one, other] = [merge("ann", "bea"), merge("bea", "ann")];
    const all = ["ann", "bea"].flatMap((key) => [written(key, [one], [other]), written(key, [other], [one]), written(key, [], [one, other])]);
    expect(new Set(all).size).toBe(1);
  });

  test("a value of another type is another value, but for the type it had before the merge", () => {
    const merged: OneValue = { main: "ann", type: "person", rows: [value("ann"), value("ann ltd", "company")] };
    expect([written("ann ltd", [], [merged], "company"), written("ann ltd", [], [merged]), written("ann ltd", [], [merged], "phone")]).toEqual(["ann", "ann", "ann ltd"]);
  });
});
