// The cleaned pages: the check on a written file warning of what it found, with a reason the user can
// act on, and giving the file out (docs/designs/warn-never-refuse.md); the writer refusing a file it
// could not write; and a document with no marks downloading as its working copy
// (docs/designs/pdf-leak-suite.md, part 6).
import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { warningText } from "../../app/errors";
import { isPageIndex } from "../../engine/model/geometry";
import {
  applyAndDownload,
  drawBox,
  expectFound,
  eyeButton,
  firstProject,
  fixturePath,
  inPoints,
  janeRoe,
  markText,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  saved,
  show,
  showCleaned,
  showOriginal,
  warnedPlaces,
  workingCopy,
  type PointBox,
  approveAndDownload,
  proposalGate,
} from "./app";
import { test } from "./coverage";
import { refuseApply, warnApply } from "./fakes";
import { judge } from "./oracle";

const hiddenContent = fixturePath("fixtures/hidden-content.pdf");
const tallLetterBoxes = fixturePath("fixtures/tall-letter-boxes.pdf");
const signatureStroke = fixturePath("fixtures/signature-stroke.pdf");
const refused = (page: Page, pageNumber: number) => page.locator(`#page-${pageNumber} [data-refused]`);

test("a document with no marks downloads as its working copy, with what preparation removed gone (CUJ 4)", async ({ page }) => {
  await openApp(page);
  await openPdf(page, hiddenContent);
  await saved(page);

  await showCleaned(page);
  await expect(notifications(page).getByRole("listitem")).toHaveText(/^Checked: nothing is marked, and the file's metadata is gone\./);
  const output = await approveAndDownload(page);
  const working = await workingCopy(page, firstProject, "hidden-content.pdf");
  expect(await readFile(output)).toEqual(await readFile(working));
  await judge(hiddenContent, output, [{ check: "absent", values: ["4400 9401", "4400 9402", "4400 9403", "4400 9404"] }, { check: "structure" }, { check: "rendered" }]);
});

// tall-letter-boxes.pdf: "Jane" on the second line, in the app's box convention; its font's letter
// boxes reach the line above (tests/oracle/README.md).
const tallJane: PointBox = [101.3, 106, 127.4, 110];

test("a mark that also removes unmarked letters next to it gives out the file with a warning, and they are highlighted, on both pages, until it is dismissed (CUJ 8)", async ({ page }) => {
  await openApp(page);
  await openPdf(page, tallLetterBoxes);
  await markText(page, 1, tallJane, "Person");

  await eyeButton(page).click();

  if (!(await expectFound(page, "extra-text-removed", 1, "Redact"))) return;
  await expect(warnedPlaces(page, 1)).not.toHaveCount(0);
  // The line that every check passed is not said of this file, and the download needs no other click.
  await expect(notifications(page)).not.toContainText("Checked:");
  const output = await approveAndDownload(page);
  expect((await readFile(output)).subarray(0, 5).toString()).toBe("%PDF-");

  await showOriginal(page);
  await expect(warnedPlaces(page, 1)).not.toHaveCount(0);
  // The warning's own Dismiss: the approval's line has one too.
  await notifications(page).getByRole("listitem").filter({ has: page.getByRole("alert") }).getByRole("button", { name: "Dismiss" }).click();
  await expect(warnedPlaces(page, 1)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// signature-stroke.pdf's signature on page 2, drawn as one stroke over x 100-300, y 102-232 in the
// app's box convention: one box over most of it, and one over all of it with room for its line.
const mostOfSignature: PointBox = [95, 125, 260, 240];
const allOfSignature: PointBox = [80, 80, 330, 260];

test("a box over part of a drawing gives out the file with a warning that stays with its document until it covers the whole drawing (CUJ 3)", async ({ page }) => {
  await openApp(page);
  await openPdf(page, signatureStroke, oneWordPdf);
  await show(page, "signature-stroke.pdf");
  await drawBox(page, 2, mostOfSignature, "Signature");

  await eyeButton(page).click();

  if (!(await expectFound(page, "partly-covered-drawing", 2, "Redact"))) return;
  await expect(warnedPlaces(page, 2)).toHaveCount(1);
  await showOriginal(page);

  // The warning is the document's own: another document shows none, and its file is checked as ever.
  await show(page, "one-word.pdf");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await markText(page, 1, janeRoe, "Person");
  await judge(oneWordPdf, await applyAndDownload(page), [{ check: "absent", values: ["Jane Roe"] }]);
  await showOriginal(page);

  // Back on its document, it shows again, and stays while the marks change.
  const second = 1;
  if (!isPageIndex(second)) throw new Error("Not a page");
  const warning = warningText({ code: "partly-covered-drawing", page: second }, "redact");
  await show(page, "signature-stroke.pdf");
  await expect(page.getByRole("alert")).toHaveText([warning]);
  // one-word.pdf's approval asks here about its value, which stays visible, so this document can be approved.
  await proposalGate(page).getByRole("button", { name: /^Keep .+ visible$/ }).click();
  await expect(proposalGate(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Remove mark Box on page 2" }).click();
  await drawBox(page, 2, allOfSignature, "Signature");
  await expect(page.getByRole("alert")).toHaveText([warning]);
  await expect(warnedPlaces(page, 2)).toHaveCount(1);

  // A new file, which the check finds nothing in, takes it away.
  const output = await applyAndDownload(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(warnedPlaces(page, 2)).toHaveCount(0);
  await judge(signatureStroke, output, [
    { check: "absent", values: ["Signed"] },
    { check: "structure" },
    { check: "drawings", boxes: [{ page: 2, box: [80, 532, 330, 712] }] },
    { check: "rendered", exceptions: [{ page: 2, box: [80, 532, 330, 712] }] },
  ]);
});

// The area a box must cover to remove the signature: its control points (x 100–300, y 102–232) with
// 15 pt for its stroke's mitred joins (1.5 pt × the miter limit 10) and 1 pt more, in the app's box
// convention (docs/designs/pdf-leak-suite.md, Appendix B).
const signatureReach: PointBox = [84, 86, 316, 248];

test("a box over part of a drawing outlines the area a box must cover, and a box drawn over that outline removes the drawing with no warning (CUJ 3)", async ({ page }) => {
  await openApp(page);
  await openPdf(page, signatureStroke);
  await show(page, "signature-stroke.pdf");
  await drawBox(page, 2, mostOfSignature, "Signature");
  await eyeButton(page).click();
  if (!(await expectFound(page, "partly-covered-drawing", 2, "Redact"))) return;
  await showOriginal(page);

  await expect(warnedPlaces(page, 2)).toHaveCount(1);
  const outline = await inPoints(page, 2, warnedPlaces(page, 2));
  outline.forEach((edge, index) => expect(edge).toBeCloseTo(signatureReach[index] ?? NaN, 0));

  // The user draws over the outline, edge to edge, in place of the partial box.
  await page.getByRole("button", { name: "Remove mark Box on page 2" }).click();
  await drawBox(page, 2, outline, "Signature");
  const output = await applyAndDownload(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(warnedPlaces(page, 2)).toHaveCount(0);
  const [x0, y0, x1, y1] = outline;
  await judge(signatureStroke, output, [
    { check: "absent", values: ["Signed"] },
    { check: "structure" },
    { check: "drawings", boxes: [{ page: 2, box: [x0, 792 - y1, x1, 792 - y0] }] },
    { check: "rendered", exceptions: [{ page: 2, box: [x0 - 2, 790 - y1, x1 + 2, 794 - y0] }] },
  ]);
});

test("each refusal of the cleaned file, by a rule switched to refuse or with no file written, says why in the app's own words, naming the page counted from 1", async ({ page }) => {
  const refusals = [
    { error: { code: "text-moved", data: { page: 0 } }, says: "Other text on page 1 would move in the cleaned file. This file can't be cleaned here yet." },
    { error: { code: "check-failed", data: { page: 0 } }, says: "The cleaned file failed a check on page 1. This file can't be cleaned here yet." },
    { error: { code: "check-failed" }, says: "The cleaned file failed a check. This file can't be cleaned here yet." },
    { error: { code: "apply-failed" }, says: "The marks could not be applied. Try again." },
    {
      error: { code: "drawing-under-value", data: { page: 0 } },
      says: "A marked value on page 1 lies on a drawing, so the value could still show. A pseudonymised file cannot be made. Draw a box over the whole drawing.",
    },
    {
      error: { code: "stand-in-missing", data: { page: 0 } },
      says: "A marked value on page 1 is written in a way that cannot take a stand-in. A pseudonymised file cannot be made. Switch to Redact, or change the mark's type to Redacted.",
    },
  ] as const;
  await refuseApply(page, refusals.map(({ error }) => error));
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  for (const { says } of refusals) {
    await eyeButton(page).click();
    await expect(page.getByRole("alert")).toHaveText(says);
    await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "false");
  }
});

test("a refusal by the stand-in rules shows the page and the value's box, as other refusals do", async ({ page }) => {
  await refuseApply(page, [{ code: "stand-in-missing", data: { page: 0, boxes: [{ x0: 101.3, y0: 99.1, x1: 152.7, y1: 115.6 }] } }]);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  await expect(page.getByRole("alert")).toContainText("cannot take a stand-in");
  await expect(refused(page, 1)).toHaveCount(1);
});

test("each warning of the check says that the file was made, what was found on which page counted from 1, and what to do; past twenty, how many more were found", async ({ page }) => {
  const findings: Parameters<typeof warnApply>[1][number]["findings"] = [
    { code: "extra-text-removed", page: 0, boxes: [{ x0: 101.3, y0: 99.1, x1: 110, y1: 115.6 }] },
    { code: "text-moved", page: 1 },
    { code: "check-failed", page: 0 },
    { code: "check-failed" },
    { code: "partly-covered-drawing", page: 0 },
    { code: "drawing-under-value", page: 2 },
    { code: "stand-in-missing", page: 0 },
  ];
  await warnApply(page, [{ findings, more: 3 }]);
  await openApp(page);
  await openPdf(page, oneWordPdf);
  await markText(page, 1, janeRoe, "Person");
  await eyeButton(page).click();
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");
  await notifications(page).locator("..").getByRole("button", { name: /more$/ }).click();
  await expect(page.getByRole("alert")).toHaveText([
    "The cleaned file was made, but unmarked text next to a mark on page 1 was removed too. The removed letters are highlighted. Check the page before you share the file.",
    "The cleaned file was made, but other text on page 2 moved in it. Check the page before you share the file.",
    "The cleaned file was made, but it failed a check on page 1, so something you marked may still be there. Check the page before you share the file.",
    "The cleaned file was made, but it failed a check, so something you marked may still be in it. Check the whole file before you share it.",
    "The cleaned file was made, but a box on page 1 covers only part of a drawing, so the drawing stays in the file, under the box too. Draw a box over the whole outlined area, or remove the box.",
    "The cleaned file was made, but a marked value on page 3 lies on a drawing that stays in the file, so the value could still show. Draw a box over the whole drawing.",
    "The cleaned file was made, but a letter other than the stand-in's is still where a marked value was on page 1. Check the page before you share the file. To remove it, switch to Redact, or change the mark's type to Redacted.",
    "The check found 3 more problems in this file. Check the whole file before you share it.",
  ]);
  await expect(warnedPlaces(page, 1)).toHaveCount(1);
  await expect(notifications(page)).not.toContainText("Checked:");
});
