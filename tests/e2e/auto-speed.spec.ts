// Goal G4: with every pack loaded, a real run on the generated 100-page file offers its findings
// within the limit slice C0 set for the instrumented build the browser tests use, 30 seconds
// (docs/designs/auto-mode.md, "C0 results and rules left out", item 1). The goal itself is 60
// seconds on the production build.
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { packNames, packOrder } from "../../engine/model/detection";
import { isRecord, isText, parseAll } from "../../engine/model/guards";
import { keyOf } from "../../engine/model/match";
import { fixturePath, openApp, openPdf } from "./app";
import { chooseProfile, findingRows, findingsPanel, recordTopBar, runButton } from "./auto";
import { test } from "./coverage";

const limit = 30_000;
const speedPdf = fixturePath("fixtures/packs/speed-100.pdf");

/** The keys of the values speed-100.pdf plants, from its truth file. */
function plantedKeys(): string[] {
  const truth: unknown = JSON.parse(readFileSync(fixturePath("fixtures/packs/speed-100.truth.json"), "utf8"));
  const values = isRecord(truth) ? parseAll(truth.values, (value) => (isRecord(value) && isText(value.text) ? value.text : undefined)) : undefined;
  if (values === undefined) throw new Error("fixtures/packs/speed-100.truth.json is not a truth file");
  return [...new Set(values.map(keyOf))];
}

test("a run with every pack loaded searches the 100 pages and offers their findings within 30 seconds", async ({ page }) => {
  // Preparing 100 pages before the run, and reading hundreds of rows after it, take time of their own.
  test.setTimeout(5 * 60_000);
  await openApp(page);
  await openPdf(page, speedPdf);
  await chooseProfile(page, packOrder.flatMap((pack) => (pack === "universal" ? [] : [packNames[pack]])));
  await expect(runButton(page)).toBeEnabled({ timeout: 60_000 });
  const topBar = await recordTopBar(page);

  const started = Date.now();
  await runButton(page).click();
  await expect(findingsPanel(page)).toBeVisible({ timeout: 4 * limit });
  const took = Date.now() - started;
  test.info().annotations.push({ type: "run took", description: `${took} ms` });

  expect(await topBar()).toContainEqual(expect.stringMatching(/Searching page \d+ of 100/));
  await expect(findingsPanel(page)).not.toContainText("not searched");
  const texts = await findingRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-text") ?? ""));
  test.info().annotations.push({ type: "found values", description: String(texts.length) });
  const found = new Set(texts.map(keyOf));
  expect(plantedKeys().filter((key) => !found.has(key)), "planted values the run did not offer").toEqual([]);
  expect(took, `the run took ${took} ms`).toBeLessThanOrEqual(limit);
});
