// A run with two stages (docs/designs/model-stage.md, Technical Plan, section 2; CUJ 2, 6, 7 and
// 12): the pattern stage, then the model stage with the same run id, in a model worker started
// only once the pattern stage's files and the model's hits file are stored, and ended with its
// stage. Stop stops the stage that is running. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { kindsOn } from "../../engine/model/kinds";
import { modelSpec } from "../../engine/model/modelSpec";
import { documentId, firstProject, fixturePath, inExplorer, janeRoe, markText, marks, notifications, oneWordPdf, openApp, openPdf, show, storedJson } from "./app";
import {
  chooseProfile,
  field,
  findingOf,
  findingRows,
  findingsFile,
  findingsPanel,
  openWithModel,
  openWithStoredModel,
  recordAnnouncements,
  recordNotifications,
  runButton,
  section,
  sectionHeader,
  sectionHeaders,
  sectionRows,
  statement,
  stopButton,
} from "./auto";
import { test } from "./coverage";
import { fakeDetection, type DetectionWorkerScope } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");
const edgesPdf = fixturePath("fixtures/auto-edges.pdf");

/** Whether a model worker is running in the page. */
const modelWorkerRunning = (page: Page) => page.workers().some((worker) => worker.url().includes("modelWorker"));

test("a run has the pattern stage, then the model stage with the same run id, whose worker starts once both stages' files are stored and ends with it", async ({ page }) => {
  const model = await openWithModel(page, { load: "hold", hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  const seen = await recordNotifications(page);
  const said = await recordAnnouncements(page);

  await runButton(page).click();

  await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · 1");
  await expect(sectionHeader(page, "Model")).toHaveText("Model · starting");
  await model.release();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(sectionHeaders(page)).toHaveText(["Patterns · 1", "Model · 1"]);
  // Each stage's progress is in its section's header; a screen reader is told the run started, and its end with the findings of both stages, and the message area shows none of it.
  expect(await said()).toEqual(["Auto is running on this document.", "Auto has finished: 2 findings to review."]);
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

test("with the kinds at their defaults, the model's section shows a row of a date of birth, a phone number and a bank account, and none of an email, still off (owner, 19 December 2026)", async ({ page }) => {
  await openWithModel(page, {
    onlyKindsLoaded: true,
    hits: {
      0: [
        { text: "7788 2211", identifier: "financial-account", label: "account_number", strong: true },
        { text: "4471-2290-5531", identifier: "phone", label: "phone_number", strong: true },
        { text: "2019", identifier: "date-of-birth", label: "date_of_birth", strong: true },
        { text: "Member", identifier: "email", label: "email", strong: true },
      ],
    },
  });
  await openPdf(page, edgesPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 3");
  const rows = await Promise.all((await sectionRows(page, "Model").all()).map(findingOf));
  // The rows sit in their types' groups, in `typeOrder`: the general types, then the identifiers (docs/designs/panels-and-page.md, section 1).
  expect(rows.map(({ text, identifier }) => [text, identifier])).toEqual([
    ["4471-2290-5531", "phone"],
    ["2019", "date-of-birth"],
    ["7788 2211", "financial-account"],
  ]);
});

test("while the model reads, its section's header says which page and the message area nothing, the pattern stage's rows are there, and marking by hand stays on", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(notifications(page)).toHaveText("");
  await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · 3");
  await expect(sectionRows(page, "Patterns")).toHaveCount(3);
  await expect(page.getByRole("banner").getByRole("button", { name: "Select text", exact: true })).toBeEnabled();
  await expect(stopButton(page)).toBeVisible();
});

test("Stop while the model reads ends the run: the model's section keeps the rows of the pages read, with the notice for the rest, and Accept can be pressed", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(sectionRows(page, "Model")).toHaveCount(1);
  await expect(section(page, "Model")).not.toContainText("did not read");

  await stopButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(runButton(page)).toBeVisible();
  await expect(sectionRows(page, "Patterns")).toHaveCount(3);
  await expect(sectionRows(page, "Model")).toHaveCount(1);
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");
  await expect(section(page, "Patterns")).not.toContainText("did not read");
  await expect(findingsPanel(page).getByRole("button", { name: "Accept", exact: true })).toBeEnabled();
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
  await expect(sectionHeaders(page)).toHaveText(["Patterns · searching page 1 of 1", "Model · waiting"]);
  await expect(findingsPanel(page)).toContainText("0 so far");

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
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");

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
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  // Each said once: going back to the run's document says none of it again.
  await show(page, "one-word.pdf");
  await show(page, "auto-pages.pdf");
  expect((await said()).map((text) => text.trim())).toEqual(["Auto is running on this document.", "Marked Jane Roe", "Auto has finished: 4 findings to review."]);
});

test("with “patterns only”, a run has the pattern stage alone: no model worker starts and the panel has no section headers", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(findingsPanel(page).getByRole("heading", { name: "Findings", exact: true })).toBeVisible();
  await expect(sectionHeaders(page)).toHaveCount(0);
  await expect(findingsPanel(page)).toContainText("1 finding");
  await expect(inExplorer(page, "auto-card.pdf")).toHaveAccessibleName(/Findings to review$/);
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
});
