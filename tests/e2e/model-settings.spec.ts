// The section "Auto" of the settings panel (docs/designs/model-stage.md, CUJ 13 and 19; Technical
// Plan, sections 10, 11 and 13; Detailed Implementation Plan, P4): what Auto runs, a switch per kind
// that takes effect at the next press of Auto, and "Remove the model". The model worker is a fake
// (fakes.ts, fakeModel), and so are the model's pieces (fakeModelFiles).
import { expect, type Locator, type Page } from "@playwright/test";
import { kindsOn } from "../../engine/model/kinds";
import { modelSpec } from "../../engine/model/modelSpec";
import { approve, fixturePath, inExplorer, oneWordPdf, openApp, openPdf, openSettings, show, storedNamesIn, storedText, valuesPanel } from "./app";
import {
  findingRows,
  modelDownloaded,
  openWithModel,
  openWithStoredModel,
  runButton,
  sectionHeader,
  stageText,
  sectionHeaders,
  sectionRows,
  statement,
  stopButton,
  storedModel,
  profileEntry,
} from "./auto";
import { test } from "./coverage";
import { fakeDetection, fakeModelFiles, type DetectionWorkerScope, type FakeModel } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

const question = (page: Page) => page.getByRole("dialog", { name: "Download the model?" });
const removeQuestion = (page: Page) => page.getByRole("dialog", { name: "Remove the model from this browser?" });
const removeButton = (settings: Locator) => settings.getByRole("button", { name: "Remove the model (665 MB)", exact: true });
const inUse = "The model is in use. Remove it when Auto has finished.";
const downloadingNow = "The model is downloading. Remove it when the download has finished.";

/** The stored settings, as JSON. */
const storedSettings = async (page: Page): Promise<unknown> => JSON.parse((await storedText(page, ".localguard/settings.json")) ?? "{}");

/** The folder of each of `model`'s files under `models/`, by its whole-file hash. */
const fileFolders = (model: FakeModel) => model.files.files.map(({ marker }) => marker.split("/")[1] ?? "");

/** Ticks or unticks each kind named in `names` in the section "Auto" as `on` says, and closes the settings. */
async function switchKinds(page: Page, names: readonly string[], on: boolean): Promise<void> {
  const settings = await openSettings(page, "Auto");
  for (const name of names) await settings.getByRole("checkbox", { name, exact: true }).setChecked(on);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

/** Unticks every country and industry in the settings, so the patterns are the ones every run uses, and the project has no choice of its own. */
async function noPatterns(page: Page): Promise<void> {
  const settings = await openSettings(page, "Auto");
  for (const box of await settings.getByRole("region", { name: "Patterns" }).getByRole("checkbox").all()) await box.uncheck();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

/** The names of the kinds on by default. */
const onByDefault = modelSpec.kinds.filter((kind) => kind.onByDefault).map((kind) => kind.name);

/** Switches the model on or off in the section "Auto", and closes the settings. */
async function switchModel(page: Page, on: boolean): Promise<void> {
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("switch", { name: "Model" }).setChecked(on);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

/**
 * A detection worker that holds every page until the test posts on the channel "release
 * patterns", then answers it and every later page with no hits.
 */
function heldPatterns(scope: DetectionWorkerScope, acted: () => void) {
  let released = false;
  const waiting: (() => void)[] = [];
  new BroadcastChannel("release patterns").onmessage = () => {
    released = true;
    for (const answer of waiting.splice(0)) answer();
  };
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    const answer = () => {
      acted();
      scope.postMessage({ type: "hits", run: data.run, page: data.page, hits: [], errors: 0 });
    };
    if (released) answer();
    else waiting.push(answer);
  });
}

const releasePatterns = (page: Page) => page.evaluate(() => new BroadcastChannel("release patterns").postMessage("release"));

test("the section Auto is the second tab: the patterns, the model's switch and a box per kind, those on by default first and ticked, and Remove the model", async ({ page }) => {
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  const settings = await openSettings(page, "Appearance");

  await page.keyboard.press("ArrowDown");

  const tab = settings.getByRole("tab", { name: "Auto" });
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const section = settings.getByRole("tabpanel", { name: "Auto" });
  await expect(section.getByRole("heading")).toHaveText(["What Auto looks for", "Patterns", "Model"]);
  await expect(section.getByRole("group", { name: "Countries" })).toBeVisible();
  await expect(section.getByRole("group", { name: "Industries" })).toBeVisible();
  const buttons = await section.getByRole("button").evaluateAll((all) => all.map((button) => button.getAttribute("aria-label") ?? button.textContent));
  expect(buttons.slice(-2)).toEqual(["Remove the model (665 MB)", "Close settings"]);
  await expect(section.getByRole("switch", { name: "Model" })).toBeChecked();
  const kinds = section.getByRole("group", { name: "What the model looks for" }).getByRole("checkbox");
  const inOrder = [...modelSpec.kinds.filter((kind) => kind.onByDefault), ...modelSpec.kinds.filter((kind) => !kind.onByDefault)];
  await expect(kinds).toHaveCount(inOrder.length);
  for (const [at, kind] of inOrder.entries()) {
    await expect(kinds.nth(at)).toHaveAccessibleName(kind.name);
    await expect(kinds.nth(at)).toBeChecked({ checked: kind.onByDefault });
    const box = await kinds.nth(at).locator("..").boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(24);
  }
  await expect(section).toContainText("For all your projects. A project can have its own.");
  await expect(removeButton(section)).toBeEnabled();
  await expect(removeButton(section)).not.toHaveAccessibleDescription(inUse);
});

test("with no settings stored, the model looks for Person, Address, Company, Tax ID, Bank account, Date of birth and Phone, and nothing else (owner, 19 December 2026)", async ({ page }) => {
  await openApp(page, "/", { auto: "untouched" });
  await openPdf(page, cardPdf);

  const section = (await openSettings(page, "Auto")).getByRole("group", { name: "What the model looks for" });

  const switchedOn = ["Person", "Address", "Company", "Tax ID", "Bank account", "Date of birth", "Phone"];
  await expect(section.getByRole("checkbox")).toHaveCount(modelSpec.kinds.length);
  for (const { name } of modelSpec.kinds) await expect(section.getByRole("checkbox", { name, exact: true })).toBeChecked({ checked: switchedOn.includes(name) });
});

test("a kind switched on reaches the model at the next press of Auto, and is kept in the settings (CUJ 13)", async ({ page }) => {
  const model = await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await noPatterns(page);

  await switchKinds(page, ["Email"], true);
  await switchKinds(page, ["Company"], false);
  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toBeVisible();
  await expect.poll(() => model.loads()).toEqual([kindsOn(modelSpec, { email: true, company: false })]);
  expect(model.loads()[0]).toContain("email");
  expect(model.loads()[0]).not.toContain("company");
  expect(await storedSettings(page)).toMatchObject({ auto: "patterns-and-model", kinds: { email: true, company: false } });
});

test("a switch during a run does not change that run; the next press of Auto, on another document, has it (CUJ 13)", async ({ page }) => {
  await fakeDetection(page, heldPatterns);
  const model = await openWithModel(page);
  await openPdf(page, cardPdf, oneWordPdf);
  await noPatterns(page);
  await show(page, "auto-card.pdf");
  await runButton(page).click();
  await expect(stopButton(page)).toBeVisible();

  await switchKinds(page, ["Email"], true);
  await releasePatterns(page);

  await expect(inExplorer(page, "auto-card.pdf")).not.toHaveAccessibleName(/Auto is running$/);
  expect(model.loads()).toEqual([kindsOn(modelSpec, {})]);
  await show(page, "one-word.pdf");
  await runButton(page).click();
  await expect.poll(() => model.loads()).toEqual([kindsOn(modelSpec, {}), kindsOn(modelSpec, { email: true })]);
});

test("with every kind switched off, the button says the model is off, and a press of Auto runs the pattern stage alone: no model worker and no Model section", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  await noPatterns(page);
  await expect(profileEntry(page)).toHaveAccessibleDescription("No country or industry · Model: 7 kinds");

  await switchKinds(page, onByDefault, false);
  await expect(profileEntry(page)).toHaveAccessibleDescription("No country or industry · Model off");
  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeVisible();
  await expect(sectionHeaders(page)).toHaveText([/^Pattern/]);
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
});

test("with every kind switched off and no model stored, a press of Auto asks nothing and downloads nothing; a kind switched on again asks", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000]]);
  await openApp(page, "/", { auto: "model" });
  await openPdf(page, cardPdf);
  await noPatterns(page);
  await switchKinds(page, onByDefault, false);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(question(page)).toHaveCount(0);
  expect(model.requested()).toEqual([]);
  await switchKinds(page, ["Person"], true);
  await runButton(page).click();
  await expect(question(page)).toBeVisible();
});

test("The model switched off in Settings is kept off, and the next press of Auto runs the pattern stage alone", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  await noPatterns(page);

  await switchModel(page, false);
  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  await expect(valuesPanel(page).getByRole("heading", { name: "Values", exact: true })).toBeVisible();
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
  expect(await storedSettings(page)).toMatchObject({ auto: "patterns" });
});

test("with the user agreed and no model stored, switching the model on starts the download, with no question", async ({ page }) => {
  // The agreement and an older model are stored; the spec now lists another, so none is stored.
  const older = await fakeModelFiles(page, [[1000]], 1);
  const newer = await fakeModelFiles(page, [[1000]], 2);
  newer.serve(0, 0, "held");
  await storedModel(page, older);
  await openApp(page);
  await openPdf(page, cardPdf);
  await noPatterns(page);
  expect(newer.requested()).toEqual([]);

  await switchModel(page, true);

  await expect(runButton(page)).toHaveAccessibleDescription("The model is downloading.");
  await newer.release();
  await modelDownloaded(page);
  await expect(question(page)).toHaveCount(0);
  expect(newer.requested()).toEqual(newer.files.files.flatMap(({ pieces }) => pieces.map(({ address }) => address)));
  await expect.poll(() => storedNamesIn(page, "models")).toEqual([...fileFolders(newer), "agreed"].sort());
});

test("with the user agreed and no model stored, the download does not start by itself while no kind is on, and starts once one is switched on", async ({ page }) => {
  const older = await fakeModelFiles(page, [[1000]], 1);
  const newer = await fakeModelFiles(page, [[1000]], 2);
  await storedModel(page, older);
  await openApp(page, "/", { kinds: Object.fromEntries(modelSpec.kinds.map(({ id }) => [id, false])) });
  await openPdf(page, cardPdf);
  await noPatterns(page);

  await switchModel(page, true);

  await expect(runButton(page)).toBeEnabled();
  expect(newer.requested()).toEqual([]);
  await switchKinds(page, ["Person"], true);
  await expect.poll(() => storedNamesIn(page, "models")).toEqual([...fileFolders(newer), "agreed"].sort());
  await expect(question(page)).toHaveCount(0);
});

test("with the user not agreed, switching the model on downloads nothing; the next press of Auto asks", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000]]);
  await openApp(page);
  await openPdf(page, cardPdf);
  await noPatterns(page);

  await switchModel(page, true);

  await expect(runButton(page)).toBeEnabled();
  expect(model.requested()).toEqual([]);
  await runButton(page).click();
  await expect(question(page)).toBeVisible();
  expect(model.requested()).toEqual([]);
});

test("Remove the model asks first; then the stored model and the agreement are gone, the setting stays, and the next press of Auto asks again (CUJ 19)", async ({ page }) => {
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  await noPatterns(page);
  const settings = await openSettings(page, "Auto");

  await removeButton(settings).click();
  await expect(removeQuestion(page)).toContainText("Auto will ask before it downloads it again.");
  await removeQuestion(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(removeQuestion(page)).toHaveCount(0);
  await expect(removeButton(settings)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(removeQuestion(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(removeQuestion(page)).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(removeButton(settings)).toBeFocused();
  expect(await storedNamesIn(page, "models")).toContain("agreed");
  await removeButton(settings).click();
  await removeQuestion(page).getByRole("button", { name: "Remove", exact: true }).click();

  await expect(removeQuestion(page)).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(removeButton(settings)).toBeDisabled();
  await expect(removeButton(settings)).toBeFocused();
  await expect.poll(() => storedNamesIn(page, "")).not.toContain("models");
  await expect(settings.getByRole("switch", { name: "Model" })).toBeChecked();
  await page.keyboard.press("Escape");
  await runButton(page).click();
  await expect(question(page)).toBeVisible();
});

test("after a failed download, Remove the model removes the pieces stored and the agreement, and the next press of Auto asks about the download again", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000, 1000]]);
  model.serve(0, 1, "cut");
  await openApp(page, "/", { auto: "model" });
  await openPdf(page, cardPdf);
  await noPatterns(page);
  await runButton(page).click();
  await question(page).getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.getByRole("button", { name: "Download failed", exact: true })).toBeVisible();
  const settings = await openSettings(page, "Auto");

  await removeButton(settings).click();
  await removeQuestion(page).getByRole("button", { name: "Remove", exact: true }).click();

  await expect.poll(() => storedNamesIn(page, "")).not.toContain("models");
  await expect(removeButton(settings)).toBeDisabled();
  await page.keyboard.press("Escape");
  await runButton(page).click();
  await expect(question(page)).toBeVisible();
});

test("with nothing stored, Remove the model is disabled", async ({ page }) => {
  await fakeModelFiles(page, [[1000]]);
  await openApp(page);
  await openPdf(page, cardPdf);

  const settings = await openSettings(page, "Auto");

  await expect(removeButton(settings)).toBeDisabled();
  await expect(settings).not.toContainText(inUse);
  await expect(settings).not.toContainText(downloadingNow);
});

test("while the model downloads, Remove the model is disabled and says why", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000]]);
  model.serve(0, 0, "held");
  await openApp(page, "/", { auto: "model" });
  await openPdf(page, cardPdf);
  await noPatterns(page);
  await runButton(page).click();
  await question(page).getByRole("button", { name: "Download", exact: true }).click();
  await expect(runButton(page)).toHaveAccessibleDescription("The model is downloading.");
  await page.keyboard.press("Escape");

  const settings = await openSettings(page, "Auto");

  await expect(removeButton(settings)).toBeDisabled();
  await expect(removeButton(settings)).toHaveAccessibleDescription(downloadingNow);
  await expect(settings).toContainText(downloadingNow);
  await removeButton(settings).click({ force: true });
  await expect(removeQuestion(page)).toHaveCount(0);
  await model.release();
  await expect(removeButton(settings)).toBeEnabled();
  await expect(settings).not.toContainText(downloadingNow);
});

test("for the whole of a run that has a model stage, the pattern stage included, Remove the model is disabled and says why, and the engine refuses it", async ({ page }) => {
  await fakeDetection(page, heldPatterns);
  const model = await openWithModel(page, { pages: { 0: "hold" } });
  await openPdf(page, cardPdf);
  await noPatterns(page);
  // The question is open as the run starts, so its Remove reaches the engine during the run.
  const settings = await openSettings(page, "Auto");
  await removeButton(settings).click();
  await expect(removeQuestion(page)).toBeVisible();
  // The settings make the top bar inert, so the press is a script's.
  await runButton(page).dispatchEvent("click");

  await removeQuestion(page).getByRole("button", { name: "Remove", exact: true }).click();

  await expect(removeQuestion(page)).toHaveCount(0);
  await expect(removeButton(settings)).toBeDisabled();
  await expect(removeButton(settings)).toHaveAccessibleDescription(inUse);
  expect(await storedNamesIn(page, "models")).toContain("agreed");
  await page.keyboard.press("Escape");
  await expect(stageText(page, "Model")).toHaveText(/(^| · )waiting$/);

  await releasePatterns(page);
  await expect(stageText(page, "Model")).toHaveText(/(^| · )reading page 1 of 1$/);
  await openSettings(page, "Auto");
  await expect(removeButton(settings)).toBeDisabled();
  await expect(removeButton(settings)).toHaveAccessibleDescription(inUse);
  await page.keyboard.press("Escape");

  await model.release();
  await expect(runButton(page)).toBeEnabled();
  await openSettings(page, "Auto");
  await expect(removeButton(settings)).toBeEnabled();
  expect(await storedNamesIn(page, "models")).toContain("agreed");
});

test("with a model review open and no run going, the model can be removed, and the review stays and can be approved", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await noPatterns(page);
  await runButton(page).click();
  await expect(stageText(page, "Model")).toHaveText("1");

  const settings = await openSettings(page, "Auto");
  await removeButton(settings).click();
  await removeQuestion(page).getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => storedNamesIn(page, "")).not.toContain("models");
  await page.keyboard.press("Escape");

  await expect(sectionRows(page, "Model")).toHaveCount(1);
  await approve(page, /2 values hidden/);
  await expect(findingRows(page)).toHaveCount(0);
});
