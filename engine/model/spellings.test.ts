import { describe, expect, test } from "vitest";
import { allAlike, mainOffered, readsAlike, typesOffered } from "./spellings";

describe("readsAlike", () => {
  test.each([
    ["N O R A O K A F O R", "NORA OKAFOR"],
    ["Nora Okafor", "NORA OKAFOR"],
    ["O'Kafor", "OKAFOR"],
    ["NORA 0KAFOR", "NORA OKAFOR"],
    ["Nora Okafor", "Nora Okaford"],
    ["Renata", "Renate"],
    ["12-3456-789", "123 456 789"],
    ["+1 555 010 0199", "1 (555) 010-0199"],
  ])("%s and %s are likely one value", (one, other) => {
    expect([readsAlike(one, other), readsAlike(other, one)]).toEqual([true, true]);
  });

  test.each([
    ["123456789", "123456788"],
    ["123456789", "1234567890"],
    ["Flat 21, Rose Court", "Flat 22, Rose Court"],
    ["Flat 2, Rose Court", "Flat 21, Rose Court"],
    ["AB12 3CD", "AB12 3CE"],
    ["Dana", "Dena"],
    ["Nora Okafor", "Tomas Berg"],
    ["Nora", "Nora Okafor"],
    ["—", "Nora"],
  ])("%s and %s are not", (one, other) => {
    expect([readsAlike(one, other), readsAlike(other, one)]).toEqual([false, false]);
  });

  test("a value alone is alike to nothing, and one that differs is enough", () => {
    expect([allAlike(["Nora"]), allAlike(["Nora Okafor", "NORA OKAFOR"]), allAlike(["Nora Okafor", "NORA OKAFOR", "Tomas Berg"])]).toEqual([false, true, false]);
  });
});

test.each([
  [["N O R A O K A F O R", "NORA OKAFOR"], 1],
  [["NORA 0KAFOR", "N O R A O K A F O R", "NORA OKAFOR"], 2],
  [["N O R A", "NORA 0KAFOR"], 1],
  [["Nora Okafor", "NORA OKAFOR"], 0],
  [["Flat 2", "Rose Court"], 0],
  [["N O R A", "O K A F O R"], 0],
])("of %j the main spelling offered is number %i", (texts, main) => {
  expect(mainOffered(texts)).toBe(main);
});

test("Person is offered first wherever one of the values is a person, else the type picked first", () => {
  expect([typesOffered(["address", "person", "address"]), typesOffered(["address", "company"])]).toEqual([["person", "address"], ["address", "company"]]);
});
