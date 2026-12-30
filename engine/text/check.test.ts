import { describe, expect, test } from "vitest";
import { checkText } from "./check";
import { writeText } from "./write";

const encoder = new TextEncoder();
const SOURCE = "Dear Rajesh, PAN ABCPS1234F. Regards";
const CUTS = [
  { from: 5, to: 11, put: "PERSON_1" },
  { from: 17, to: 27, put: "PAN_1" },
];
const check = (output: string) => checkText(SOURCE, CUTS, encoder.encode(output)).map(({ code }) => code);

describe("checkText", () => {
  test("finds nothing in the text as it is written", () => {
    expect(writeText({ source: SOURCE }, CUTS)).toBe("Dear PERSON_1, PAN PAN_1. Regards");
    expect(check("Dear PERSON_1, PAN PAN_1. Regards")).toEqual([]);
  });

  test.each([
    ["the source itself", SOURCE],
    ["a value left before its stand-in", "Dear Rajesh PERSON_1, PAN PAN_1. Regards"],
    ["a value left after its stand-in", "Dear PERSON_1Rajesh, PAN PAN_1. Regards"],
    ["the end of the last value left", "Dear PERSON_1, PAN PAN_14F. Regards"],
    ["a stand-in missing", "Dear PERSON_1, PAN . Regards"],
    ["another stand-in", "Dear PERSON_2, PAN PAN_1. Regards"],
    ["a value left in text that changed too", "Bear Rajesh PERSON_1, PAN PAN_1. Regards"],
    ["nothing at all", ""],
  ])("%s: something hidden may still be there", (_name, output) => {
    expect(check(output)).toContain("check-failed");
  });

  test.each([
    ["a letter changed at the start", "Bear PERSON_1, PAN PAN_1. Regards"],
    ["a letter changed between two values", "Dear PERSON_1, PIN PAN_1. Regards"],
    ["the end changed", "Dear PERSON_1, PAN PAN_1. Regard$"],
    ["the end cut off", "Dear PERSON_1, PAN PAN_1. Reg"],
  ])("%s: the text that is not hidden changed", (_name, output) => {
    expect(check(output)).toEqual(["text-differs"]);
  });

  test("a text that can't be read back fails", () => {
    expect(checkText("a", [], Uint8Array.from([0xff]))).toEqual([{ code: "check-failed" }]);
  });

  test("a text with nothing hidden is the source, a byte-order mark included", () => {
    expect(checkText("\ufeffa", [], encoder.encode("\ufeffa"))).toEqual([]);
    expect(checkText("\ufeffa", [], encoder.encode("a"))).toEqual([{ code: "text-differs" }]);
  });
});
