// The entries in tests/oracle/leak-vectors.json. One that makes a mark is one test in each mode,
// Redact and Pseudonymise: the fixture is added, marked, written and judged, in Pseudonymise by the
// entry's `pseudonymise` field where it has one, and otherwise by the same checks as in Redact. Those that make none are what preparation alone must clean,
// or keep as it is by decision, so each fixture's are one test that judges the working copy
// preparation stored: what the app shows, marks and writes from, and what a document with no marks
// downloads as. Each also checks that preparing it recorded the entry's kind, which the app reports
// as removed. A refusal entry is one test: the file is refused with its sentence when it is added,
// and nothing is downloaded. A warning entry is one test in each mode: on Preview the check finds its
// code, and while that code's rule warns the file is written, the warning shows with its place
// highlighted, and the file downloads, with the structure and metadata the outside checker judges;
// while it refuses, the refusal's sentence shows and the cleaned
// pages do not (docs/designs/warn-never-refuse.md). An entry with `since` is skipped until its slice
// has merged (leakVectors.ts).
// A scan's entry is read with OCR on, the fake engine giving its words, and an entry of phase 7 with
// no mark is judged on the file downloaded in each mode, as the app writes our layer out of it
// (docs/designs/ocr-and-images.md, T34).
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import { errorText } from "../../app/errors";
import type { ErrorCode } from "../../engine/api/errors";
import { checkCodes, type CheckCode } from "../../engine/model/check";
import { readerErrorCodes, writerErrorCodes } from "../../engine/model/errors";
import {
  downloadButton,
  downloadIn,
  expectNotAdded,
  expectFound,
  eyeButton,
  firstProject,
  fixturePath,
  openApp,
  openPdf,
  removedKinds,
  saved,
  saveFile,
  setMode,
  workingCopy,
  warnedPlaces,
  type PointBox,
} from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, runs, vectors, type Mode } from "./leakVectors";
import { judgeListed } from "./oracle";

// The reader's own sentences, which it sends with these refusals (engine/pdf/read.ts); `open-failed`
// here is its no-pages sentence, the one refused-no-pages reaches.
const readerSentences: Partial<Record<ErrorCode, string>> = {
  encrypted: "This PDF is encrypted. Remove its password in the app that made it, then open it again.",
  "open-failed": "This PDF has no pages. Choose another file.",
};

/** The sentence the app shows for refusal `refusal`, on the 1-based `page` where it has one. */
function refusalSentence(refusal: string, page: number | undefined): string {
  const code = [...readerErrorCodes, ...writerErrorCodes].find((each) => each === refusal);
  if (code === undefined) throw new Error(`${refusal} is not a refusal code`);
  const sentence = readerSentences[code] ?? errorText({ code, ...(page === undefined ? {} : { data: { page: page - 1 } }) });
  if (sentence === undefined) throw new Error(`no sentence for ${code}`);
  return sentence;
}

type Expected = (typeof vectors)[number]["expect"];

/** The check code a warning entry names. */
function checkCode(warning: string): CheckCode {
  const code = checkCodes.find((each) => each === warning);
  if (code === undefined) throw new Error(`${warning} is not a code of the check`);
  return code;
}

/**
 * How an entry is judged in `mode`: in Redact by its `expect` and `checks`; in Pseudonymise by its
 * `pseudonymise` field where it has one, a text mark that takes a stand-in, and otherwise by the
 * same, as a box or a mark of the type Redacted is removed in both modes.
 */
function judgedIn(vector: (typeof vectors)[number], mode: Mode): { readonly expect: Expected; readonly checks: readonly unknown[] } {
  if (mode === "Pseudonymise" && "pseudonymise" in vector && vector.pseudonymise !== undefined) return vector.pseudonymise;
  return vector;
}

for (const vector of vectors) {
  const { expect: expected } = vector;
  if (typeof expected !== "string" && expected.at === "add") {
    (runs(vector) ? test : test.skip)(`${vector.id} is refused when added: ${vector.howItLeaks}`, async ({ page }) => {
      const fixture = fixturePath(vector.fixture);
      await openApp(page);
      await openPdf(page, fixture);
      const sentence = refusalSentence(expected.refusal, vector.mark?.page);
      await expectNotAdded(page, sentence, [basename(fixture)]);
      await expect(page.getByRole("img", { name: "Page 1" })).toHaveCount(0);
    });
    continue;
  }
  if (vector.mark === null) continue;
  for (const mode of ["Redact", "Pseudonymise"] as const) {
    const judged = judgedIn(vector, mode);
    const { expect: outcome } = judged;
    const declare = runs(vector, mode) ? test : test.skip;
    if (typeof outcome !== "string" && "warning" in outcome) {
      const code = checkCode(outcome.warning);
      declare(`${vector.id} in ${mode}: the check finds ${code} when previewed: ${vector.howItLeaks}`, async ({ page }) => {
        await openFixture(page, vector.fixture);
        await setMode(page, mode);
        await makeMark(page, vector);
        await eyeButton(page).click();
        if (!(await expectFound(page, code, vector.mark.page, mode))) return;
        await expect(warnedPlaces(page, vector.mark.page)).not.toHaveCount(0);
        // What the writer promises whatever the check found: the outside checker judges it on every such file.
        await judgeListed(fixturePath(vector.fixture), await saveFile(page, () => downloadButton(page).click()), [{ check: "structure" }, { check: "metadata" }]);
      });
      continue;
    }
    declare(`${vector.id} in ${mode}: ${vector.howItLeaks}`, async ({ page }) => {
      await openFixture(page, vector.fixture);
      await makeMark(page, vector);
      await judgeListed(fixturePath(vector.fixture), await downloadIn(page, mode), judged.checks);
    });
  }
}

const markless = vectors.filter((vector) => vector.mark === null && typeof vector.expect === "string");
for (const vector of markless.filter((each) => !runs(each))) test.skip(`${vector.id}: ${vector.howItLeaks}`, () => {});

// Phase 7's entries with no mark: the file a document with no marks downloads as, in each mode.
for (const vector of markless.filter((each) => runs(each) && "since" in each)) {
  for (const mode of ["Redact", "Pseudonymise"] as const) {
    test(`${vector.id}, downloaded in ${mode}: ${vector.howItLeaks}`, async ({ page }) => {
      await openFixture(page, vector.fixture);
      await judgeListed(fixturePath(vector.fixture), await downloadIn(page, mode), vector.checks);
    });
  }
}

const unmarked = Map.groupBy(markless.filter((vector) => runs(vector) && !("since" in vector)), (vector) => vector.fixture);

for (const [fixture, entries] of unmarked) {
  test(`preparing ${fixture} cleans it, or keeps what it keeps by decision: ${entries.map((entry) => entry.id).join(", ")}`, async ({ page }) => {
    const path = fixturePath(fixture);
    await openApp(page);
    await openPdf(page, path);
    await saved(page);
    const file = basename(path);
    const working = await workingCopy(page, firstProject, file);
    const kinds = await removedKinds(page, firstProject, file);
    for (const entry of entries) {
      await test.step(entry.id, async () => {
        await judgeListed(path, working, entry.checks);
        if (entry.kind !== null) expect(kinds).toContain(entry.kind);
      });
    }
  });
}

/** Dark pixels drawn inside `box` (points, origin top-left) on page `pageNumber`'s canvas. */
async function inkedIn(page: Page, pageNumber: number, [x0, y0, x1, y1]: PointBox): Promise<number> {
  return page.getByRole("img", { name: `Page ${pageNumber}` }).evaluate((canvas, box) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("not a canvas");
    // The page is drawn at its printed size (96/72 CSS pixels a point) at the screen's pixel ratio.
    const scale = devicePixelRatio * (96 / 72);
    const [left, top] = [Math.floor(box.x0 * scale), Math.floor(box.y0 * scale)];
    const { data } = canvas.getContext("2d")?.getImageData(left, top, Math.ceil((box.x1 - box.x0) * scale), Math.ceil((box.y1 - box.y0) * scale)) ?? { data: [] };
    let inked = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128 && (data[i + 3] ?? 0) > 128) inked++;
    return inked;
  }, { x0, y0, x1, y1 });
}

// layer-rules.pdf's page 2: "Page two" on no layer, and below it a line on a /P /AllOn rule
// whose layers are not all on (tests/oracle/README.md).
const pageTwo: PointBox = [72, 39.1, 120, 55.6];
const allOnLine: PointBox = [72, 79.1, 197.4, 95.6];

test("content on a layer rule that is not met (/AllOn with a layer off) is not drawn", async ({ page }) => {
  await openApp(page);
  await openPdf(page, fixturePath("fixtures/layer-rules.pdf"));
  await page.locator("#page-2").scrollIntoViewIfNeeded();
  await expect.poll(() => inkedIn(page, 2, pageTwo)).toBeGreaterThan(50);
  expect(await inkedIn(page, 2, allOnLine)).toBe(0);
});
