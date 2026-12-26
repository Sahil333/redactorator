// Goal G4: with every pack loaded, a real run on the generated 100-page file offers its findings
// within the limit slice C0 set for the instrumented build the browser tests use, 30 seconds
// (docs/designs/auto-mode.md, "C0 results and rules left out", item 1). The goal itself is 60
// seconds on the production build.
import { expect } from "@playwright/test";
import { packOrder } from "../../engine/model/detection";
import { keyOf } from "../../engine/model/match";
import { fixturePath, openApp, openPdf, valuesPanel } from "./app";
import { choiceOf, chooseProfile, findingRows, plantedKeys, recordProgress, runButton } from "./auto";
import { test } from "./coverage";

const limit = 30_000;
const speedPdf = fixturePath("fixtures/packs/speed-100.pdf");

test("a run with every pack loaded searches the 100 pages and offers their findings within 30 seconds", async ({ page }) => {
  // Preparing 100 pages before the run, and reading hundreds of rows after it, take time of their own.
  test.setTimeout(5 * 60_000);
  await openApp(page);
  await openPdf(page, speedPdf);
  await chooseProfile(page, packOrder.flatMap(choiceOf));
  await expect(runButton(page)).toBeEnabled({ timeout: 60_000 });
  const grown = await recordProgress(page);

  const started = Date.now();
  await runButton(page).click();
  await expect(page.getByRole("button", { name: "Run Auto again", exact: true })).toBeVisible({ timeout: 4 * limit });
  const took = Date.now() - started;
  test.info().annotations.push({ type: "run took", description: `${took} ms` });

  // The Stop button's line grew with the pages searched.
  expect((await grown()).some((share) => share > 0 && share < 1)).toBe(true);
  await expect(valuesPanel(page)).not.toContainText("not searched");
  const texts = await findingRows(page).evaluateAll((rows) => rows.map((row) => row.getAttribute("data-text") ?? ""));
  test.info().annotations.push({ type: "found values", description: String(texts.length) });
  const found = new Set(texts.map(keyOf));
  expect([...plantedKeys("speed-100")].filter((key) => !found.has(key)), "planted values the run did not offer").toEqual([]);
  expect(took, `the run took ${took} ms`).toBeLessThanOrEqual(limit);
});
