// The tests' shared fixtures. With COVERAGE=1 the app is built instrumented (see
// vite.config.ts): each test saves the counts from the page and the engine worker, and the run
// merges them into coverage/coverage-final.json for fallow's complexity scores, with the counts of
// the server and the OCR worker from their unit tests when `vitest run --coverage` has written them. Every test
// fails if one of its fakes (fakes.ts) did nothing, and if it asked for a piece of the real model.
import { existsSync } from "node:fs";
import { glob, mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, test as base } from "@playwright/test";
import libCoverage, { type CoverageMapData } from "istanbul-lib-coverage";
import { checkFakes, refuseRealModel } from "./fakes";

const enabled = process.env.COVERAGE === "1";
// The main run's results and the payment-off run's (playwright.signup.config.ts).
const resultsDirs = [new URL("../../test-results/", import.meta.url), new URL("../../test-results-signup/", import.meta.url)];
const coverageDir = new URL("../../coverage/", import.meta.url);

const counts = () => JSON.stringify(Reflect.get(globalThis, "__coverage__") ?? {});

export const test = base.extend<{ coverage: void; fakes: void; realModel: void }>({
  coverage: [
    async ({ page }, use, testInfo) => {
      await use();
      if (!enabled) return;
      const scopes = [await page.evaluate(counts), ...(await Promise.all(page.workers().map((worker) => worker.evaluate(counts))))];
      await writeFile(testInfo.outputPath("coverage.json"), `[${scopes.join(",")}]`);
    },
    { auto: true },
  ],
  fakes: [
    async ({ page }, use) => {
      await use();
      await checkFakes(page.context());
    },
    { auto: true },
  ],
  realModel: [
    async ({ context, baseURL }, use) => {
      const refused = await refuseRealModel(context, baseURL ?? "");
      await use();
      expect(refused(), "The test asked for pieces of the real model: download a fake one with fakeModelFiles").toEqual([]);
    },
    { auto: true },
  ],
});

// A record of files is all this checks; istanbul checks each file's own shape as it merges.
const isCoverageData = (value: unknown): value is CoverageMapData =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const unitCoverage = new URL("unit/coverage-final.json", coverageDir);

// The OCR worker's files are counted by their unit tests, which instrument them otherwise than the
// browser build does: the two sets of counts can't be merged, so a browser test's are left out.
const countedByUnitTests = /\/engine\/ocr\//;

const browserCounts = (scope: CoverageMapData): CoverageMapData => Object.fromEntries(Object.entries(scope).filter(([file]) => !countedByUnitTests.test(file)));

/** Merges into `merged` the counts each test of a run saved under `resultsDir`. */
async function mergeTests(merged: libCoverage.CoverageMap, resultsDir: URL): Promise<void> {
  for await (const path of glob("**/coverage.json", { cwd: resultsDir })) {
    const scopes: unknown = JSON.parse(await readFile(new URL(path, resultsDir), "utf8"));
    if (!Array.isArray(scopes)) throw new Error(`${path} is not a list of coverage maps`);
    for (const scope of scopes) {
      if (!isCoverageData(scope)) throw new Error(`${path} holds something that is not a coverage map`);
      merged.merge(browserCounts(scope));
    }
  }
}

/** The run's global teardown: merges every test's counts, both runs' included, and those of the unit tests. */
export default async function mergeCoverage(): Promise<void> {
  if (!enabled) return;
  const merged = libCoverage.createCoverageMap({});
  if (existsSync(unitCoverage)) {
    const counts: unknown = JSON.parse(await readFile(unitCoverage, "utf8"));
    if (!isCoverageData(counts)) throw new Error("coverage/unit/coverage-final.json is not a coverage map");
    merged.merge(counts);
  }
  for (const resultsDir of resultsDirs) await mergeTests(merged, resultsDir);
  await mkdir(coverageDir, { recursive: true });
  await writeFile(new URL("coverage-final.json", coverageDir), JSON.stringify(merged.toJSON()));
}
