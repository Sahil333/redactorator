import { expect, test } from "vitest";
import { passwordForms } from "./passwordForms";

const composed = "caf\u00e9";
const decomposed = "cafe\u0301";

test("a plain password has one spelling", () => {
  expect(passwordForms("Harper-2025")).toEqual(["Harper-2025"]);
});

test("a password is tried as typed first, then in the other Unicode form", () => {
  expect(passwordForms(composed)).toEqual([composed, decomposed]);
  expect(passwordForms(decomposed)).toEqual([decomposed, composed]);
});

test("spaces at the ends are tried as typed before they are left out, and spaces inside stay", () => {
  expect(passwordForms(" two words ")).toEqual([" two words ", "two words"]);
  expect(passwordForms(`${composed} `)).toEqual([`${composed} `, `${decomposed} `, composed, decomposed]);
});
