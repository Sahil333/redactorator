// The report of the check on a written file (docs/designs/warn-never-refuse.md): its cap, which loses
// no finding without counting it, and its parser, which lets no document text ride along.
import { describe, expect, test } from "vitest";
import { isPageIndex } from "./geometry";
import { checkRules, noFindings, parseCheckReport, refusing, withFindings, type CheckFinding } from "./check";

function finding(page: number): CheckFinding {
  if (!isPageIndex(page)) throw new Error("Not a page");
  return { code: "stand-in-missing", page };
}

describe("a report of the check", () => {
  test("lists the first 20 findings, in order, and counts the rest, also when more are added to it", () => {
    const report = withFindings(noFindings, Array.from({ length: 25 }, (_, at) => finding(at)));
    expect(report.findings.map(({ page }) => page)).toEqual(Array.from({ length: 20 }, (_, at) => at));
    expect(report.more).toBe(5);
    expect(withFindings(report, [{ code: "check-failed" }]).more).toBe(6);
    expect(withFindings(withFindings(noFindings, [finding(0)]), [{ code: "check-failed" }])).toEqual({ findings: [finding(0), { code: "check-failed" }], more: 0 });
  });

  test("refuses by the first finding whose rule refuses, and by none while every rule warns", () => {
    const findings: CheckFinding[] = [{ code: "text-moved" }, finding(1), finding(2)];
    expect(refusing(findings, checkRules)).toBeUndefined();
    expect(refusing(findings, { ...checkRules, "stand-in-missing": "refuse" })).toEqual(finding(1));
  });

  test("is read from a worker's message with only codes, pages and boxes", () => {
    const box = { x0: 1, y0: 2, x1: 3, y1: 4 };
    expect(parseCheckReport({ findings: [{ code: "text-moved", page: 0, boxes: [box] }, { code: "check-failed" }], more: 2 })).toEqual({
      findings: [{ code: "text-moved", page: 0, boxes: [box] }, { code: "check-failed" }],
      more: 2,
    });
    expect(parseCheckReport({ findings: [{ code: "text-moved", text: "Jane Roe" }], more: 0 })).toBeUndefined();
    expect(parseCheckReport({ findings: [{ code: "apply-failed" }], more: 0 })).toBeUndefined();
    expect(parseCheckReport({ findings: [{ code: "text-moved", page: -1 }], more: 0 })).toBeUndefined();
    expect(parseCheckReport({ findings: Array.from({ length: 21 }, () => ({ code: "text-moved" })), more: 0 })).toBeUndefined();
    expect(parseCheckReport({ findings: [] })).toBeUndefined();
  });
});
