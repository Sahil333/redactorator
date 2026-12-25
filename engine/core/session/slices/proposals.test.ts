// An update prepares documents again, so the places a search found may sit at offsets the new
// reader does not read: Hide must not mark them (found by review of slice 1).
import { describe, expect, test } from "vitest";
import { isPageIndex, pointBox } from "../../../model/geometry";
import { newDocumentId } from "../../../model/project";
import type { Standing } from "../../../model/proposals";
import { firstProposals, proposals } from "./proposals";

const page = 0;
if (!isPageIndex(page)) throw new Error("Not a page index");
const box = pointBox(72, 80, 96, 96);
if (box === undefined) throw new Error("Not a box");

describe("proposals", () => {
  test("forget every place found once an update starts, until the next search lands", () => {
    const document = newDocumentId();
    const standing: Standing = new Map([["dana", [{ target: { kind: "box", page, box }, letters: [] }]]]);
    const found = proposals(firstProposals, { type: "proposalsSearched", found: new Map([[document, standing]]) });
    expect(found.get(document)).toEqual({ search: "done", standing });

    const updating = proposals(found, { type: "updateStarted" });
    expect(updating.get(document)).toEqual({ search: "searching", standing: new Map() });
    expect(proposals(firstProposals, { type: "updateStarted" })).toBe(firstProposals);
  });
});
