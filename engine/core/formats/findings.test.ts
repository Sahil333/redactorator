import { describe, expect, test } from "vitest";
import { isPageIndex } from "../../model/geometry";
import { parseState, stateJson, type FindingsState } from "./findings";

const page = 0;
if (!isPageIndex(page)) throw new Error("No page");

describe("findings state", () => {
  test("reads back what slice 4 fills, a change's reach, places unticked and more places, and calls another value damaged", () => {
    const state: FindingsState = {
      kind: "open",
      run: "r1",
      changes: new Map([
        ["jane roe", { ticked: true, reach: "here", unticked: [{ page, start: 4, end: 12 }], removed: [{ page, start: 20, end: 28, key: "jane roe" }], more: false }],
        ["123", { type: "phone" }],
      ]),
    };
    const written = stateJson(state);
    expect(parseState(written)).toEqual(state);
    expect(parseState(written.replace('"reach":"here"', '"reach":"all"'))).toBeUndefined();
    expect(parseState(written.replace('"more":false', '"more":true'))).toBeUndefined();
    expect(parseState(written.replace('"start":4', '"start":40'))).toBeUndefined();
  });
});
