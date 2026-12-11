// A model stage that fails (docs/designs/model-stage.md, Technical Plan, section 12; CUJ 15): each
// code's notice; a worker that never starts, that dies, or that answers with a hit outside its
// page; the pattern stage's review untouched each time, and the notice in the model's section of
// the findings panel (appendix C, C2); and the stored pieces checked once, after a stage that
// found the stored model at fault. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import type { ModelStageErrorCode } from "../../engine/model/errors";
import { modelSpec } from "../../engine/model/modelSpec";
import { fixturePath, notifications, openApp, openPdf } from "./app";
import { chooseProfile, findingsPanel, openWithModel, runButton, section, sectionHeader, sectionRows, statement, storedModel } from "./auto";
import { test } from "./coverage";
import { countModelChecks, fakeModel, fakeModelFiles, type FakeModelStep } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

const couldNotBeUsed = "The model could not be used on this computer. To run Auto without the model, choose “Patterns only” in Settings.";
const damaged = "The stored model was incomplete or damaged, so the model did not run. If pieces have to be downloaded again, the Auto button shows it.";

/** Runs both stages on auto-card.pdf, whose pattern stage finds its card, and waits for the model stage to end. */
async function runOnCard(page: Page): Promise<void> {
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · 1");
  await expect(sectionHeader(page, "Model")).not.toHaveText(/· (waiting|starting|reading)/);
}

const loadFailures: readonly [ModelStageErrorCode | "never started", FakeModelStep, string][] = [
  ["model-missing", { failed: "model-missing" }, damaged],
  ["model-damaged", { failed: "model-damaged" }, damaged],
  ["runtime-failed", { failed: "runtime-failed" }, couldNotBeUsed],
  ["self-test-failed", { failed: "self-test-failed" }, couldNotBeUsed],
  ["never started", "die", couldNotBeUsed],
];

for (const [code, load, sentence] of loadFailures) {
  test(`a model stage that ends as ${code} while it loads leaves its notice in its section and the pattern stage's review untouched`, async ({ page }) => {
    await openWithModel(page, { load, hits: { 0: [statement] } });

    await runOnCard(page);

    await expect(sectionHeader(page, "Model")).toHaveText("Model · nothing found");
    await expect(section(page, "Model")).toContainText(sentence);
    await expect(notifications(page)).not.toContainText(sentence);
    await expect(sectionRows(page, "Patterns")).toHaveText([/4111 1111 1111 1111/]);
    await expect(findingsPanel(page).getByRole("button", { name: "Accept", exact: true })).toBeEnabled();
  });
}

const pageFailures: readonly [string, FakeModelStep][] = [
  ["inference-failed", { failed: "inference-failed" }],
  ["a worker that dies", "die"],
  ["a hit outside its page", "outside"],
];

for (const [what, step] of pageFailures) {
  test(`${what} on page 3 ends the model stage there: its section keeps the rows of the pages before, with the notice for the rest`, async ({ page }) => {
    await openWithModel(page, { pages: { 2: step }, hits: { 0: [statement] } });
    await openPdf(page, pagesPdf);
    await chooseProfile(page, []);

    await runButton(page).click();

    await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
    await expect(sectionRows(page, "Patterns")).toHaveCount(3);
    await expect(sectionRows(page, "Model")).toHaveText([/Statement/]);
    await expect(section(page, "Model")).toContainText("The model stopped at page 3 and did not read pages 3 to 12.");
  });
}

test("a model stage that fails on its first page leaves the notice of the pages it did not read in its section", async ({ page }) => {
  await openWithModel(page, { pages: { 0: { failed: "inference-failed" } } });

  await runOnCard(page);

  await expect(sectionHeader(page, "Model")).toHaveText("Model · nothing found");
  await expect(section(page, "Model")).toContainText("The model stopped at page 1 and did not read page 1.");
  await expect(notifications(page)).not.toContainText("The model stopped");
});

test("after a failed self-test the stored pieces are checked; a wrong one is downloaded again without a question", async ({ page }) => {
  const files = await fakeModelFiles(page, [[8]]);
  await storedModel(page, files);
  const [path] = [...files.bytes.keys()];
  await page.evaluate(async (stored) => {
    const names = stored.split("/");
    const name = names.pop() ?? "";
    let folder = await navigator.storage.getDirectory();
    for (const each of names) folder = await folder.getDirectoryHandle(each);
    const writable = await (await folder.getFileHandle(name)).createWritable();
    await writable.write(new Uint8Array(8));
    await writable.close();
  }, path ?? "");
  const checks = await countModelChecks(page);
  await fakeModel(page, { load: { failed: "self-test-failed" }, specId: modelSpec.id });
  await openApp(page, "/", { auto: "model" });

  await runOnCard(page);

  await expect.poll(checks).toBe(1);
  const [address] = files.files.files[0]?.pieces.map((piece) => piece.address) ?? [];
  await expect.poll(() => files.requested()).toEqual([address]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("once a check has found every stored piece right, a later failed self-test checks none", async ({ page }) => {
  const checks = await countModelChecks(page);
  await openWithModel(page, { load: { failed: "self-test-failed" } });
  await runOnCard(page);
  await expect.poll(checks).toBe(1);
  await findingsPanel(page).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();
  await expect(runButton(page)).toBeEnabled();

  await runButton(page).click();

  await expect(section(page, "Model")).toContainText(couldNotBeUsed);
  expect(checks()).toBe(1);
});
