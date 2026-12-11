// A run with two stages (docs/designs/model-stage.md, Technical Plan, section 2; CUJ 2, 6, 7 and
// 12): the pattern stage, then the model stage with the same run id, in a model worker started
// only once the pattern stage's files and the model's hits file are stored, and ended with its
// stage. Stop stops the stage that is running. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { kindsOn } from "../../engine/model/kinds";
import { modelSpec } from "../../engine/model/modelSpec";
import { documentId, firstProject, fixturePath, inExplorer, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, show, storedJson } from "./app";
import { chooseProfile, field, findingRows, findingsFile, findingsPanel, openWithModel, openWithStoredModel, recordAnnouncements, recordNotifications, runButton, stageDot, stageDots, statement, stopButton } from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

/** Whether a model worker is running in the page. */
const modelWorkerRunning = (page: Page) => page.workers().some((worker) => worker.url().includes("modelWorker"));

test("a run has the pattern stage, then the model stage with the same run id, whose worker starts once both stages' files are stored and ends with it", async ({ page }) => {
  const model = await openWithModel(page, { load: "hold", hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  const seen = await recordNotifications(page);
  const said = await recordAnnouncements(page);

  await runButton(page).click();

  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: 1 to review");
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: starting");
  await model.release();

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");
  await expect(stageDots(page)).toHaveCount(2);
  // Each stage's progress is on its dot; a screen reader is told the run started, each stage's findings, and the end, and the message area shows none of it.
  expect(await said()).toEqual(["Auto is running on this document.", "Pattern findings are ready: 1 to review.", "Model findings are ready: 1 to review. Auto has finished."]);
  expect((await seen()).filter((text) => text !== "")).toEqual([]);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  const [atStart] = model.filesAtStart();
  expect(atStart?.map((path) => path.split("/").pop())).toEqual(expect.arrayContaining([`${document}.hits.json`, `${document}.state.json`, `${document}.run.json`, `${document}.model.hits.json`]));
  expect(model.loads()).toEqual([kindsOn(modelSpec, {})]);
  const patternRun = field(await storedJson(page, await findingsFile(page, document, "run")), "run");
  expect(field(await storedJson(page, await findingsFile(page, document, "model.run")), "run")).toEqual(patternRun);
  expect(model.started()).toBe(1);
  await expect.poll(() => modelWorkerRunning(page)).toBe(false);
});

test("while the model reads, its dot says which page and the message area nothing, the pattern stage's review is open, and hand marking is refused", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: reading page 5 of 12");
  await expect(notifications(page)).toHaveText("");
  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: 3 to review");
  await expect(stageDot(page, "Pattern findings")).toHaveAttribute("aria-current", "true");
  await expect(findingRows(page)).toHaveCount(3);
  await expect(page.getByRole("banner").getByRole("button", { name: "Select text", exact: true })).toBeDisabled();
  await expect(stopButton(page)).toBeVisible();
});

test("Stop while the model reads ends the model stage: its review opens on the pages read, with the notice for the rest", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: reading page 5 of 12");

  await stopButton(page).click();

  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");
  await expect(runButton(page)).toBeVisible();
  await expect(findingRows(page)).toHaveCount(3);
  await stageDot(page, "Model findings").click();
  await expect(findingRows(page)).toHaveCount(1);
  await expect(findingsPanel(page)).toContainText("The model did not read pages 5 to 12.");
  await expect.poll(() => modelWorkerRunning(page)).toBe(false);
});

/** A detection worker that loads any packs and never answers a page. */
function neverAnswers(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
    else acted();
  });
}

test("Stop during the pattern stage ends the run: no model stage starts", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await fakeDetection(page, neverAnswers);
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Pattern findings")).toHaveAccessibleName("Pattern findings: searching page 1 of 1");
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: waiting");

  await stopButton(page).click();

  await expect(runButton(page)).toBeEnabled();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(notifications(page)).toContainText("Stopped. Pages 1 to 1 were not searched.");
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
});

test("the run goes on while another document is open: there Auto is dimmed and names the document, marking by hand works, the documents list marks the run and then its review, and a screen reader is told each step once", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf, oneWordPdf);
  await chooseProfile(page, []);
  await show(page, "auto-pages.pdf");
  const said = await recordAnnouncements(page);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: reading page 5 of 12");

  await show(page, "one-word.pdf");

  const why = "Auto is running on auto-pages.pdf. Wait for it to finish, or stop it there.";
  await expect(runButton(page)).toBeDisabled();
  await expect(runButton(page)).toHaveAccessibleDescription(why);
  await expect(runButton(page)).toHaveAttribute("title", why);
  await expect(notifications(page)).not.toContainText(why);
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(inExplorer(page, "auto-pages.pdf")).toHaveAccessibleName(/Auto is running$/);
  await expect(inExplorer(page, "one-word.pdf")).not.toContainText(/Auto is running|Findings to review/);
  await markText(page, 1, janeRoe, "Person");
  await expect(marks(page)).toHaveCount(1);
  await model.release();

  await expect(inExplorer(page, "auto-pages.pdf")).toHaveAccessibleName(/Findings to review$/);
  await expect(inExplorer(page, "auto-pages.pdf")).not.toContainText("Auto is running");
  await show(page, "auto-pages.pdf");
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");
  // Each said once: going back to the run's document says none of it again.
  await show(page, "one-word.pdf");
  await show(page, "auto-pages.pdf");
  expect(await said()).toEqual(["Auto is running on this document.", "Pattern findings are ready: 3 to review.", "Model findings are ready: 1 to review. Auto has finished."]);
});

test("with “patterns only”, a run has the pattern stage alone: no model worker starts and the panel has no dots", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(findingsPanel(page).getByRole("heading", { name: "Findings", exact: true })).toBeVisible();
  await expect(stageDots(page)).toHaveCount(0);
  await expect(inExplorer(page, "auto-card.pdf")).toHaveAccessibleName(/Findings to review$/);
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
});
