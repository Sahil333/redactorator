// "One panel and the phases" (docs/designs/phased-workbench.md, slice 6): one list, "Values", with
// one row for each value whichever way it was found or marked; and in each phase the bar and the
// band offer only what the phase can use. Each approved file a test makes to prove what is hidden
// is judged by the outside checker.
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  approve,
  approveButton,
  currentStep,
  documentId,
  downloadButton,
  downloadVersionFile,
  eyeButton,
  firstProject,
  fixturePath,
  inExplorer,
  marks,
  markText,
  newVersion,
  openApp,
  openPdf,
  openSettings,
  phaseBand,
  pickType,
  projectFolder,
  proposalGate,
  RECORD,
  removeMark,
  saved,
  selectText,
  show,
  skipButton,
  storedJson,
  valueRows,
  valuesPanel,
  writeStored,
  changeType,
  toScreen,
  review,
} from "./app";
import { chooseProfile, field, findingRows, findingsFile, openProfileChooser, openWithModel, preparedHits, profileChooser, profileEntry, runAuto, runButton, section, sectionHeader, sectionHeaders, stopButton } from "./auto";
import { fakeDetection, type DetectionWorkerScope, type FakeModelHit, type FakeModelPlan } from "./fakes";
import { judge, regionOf, type Region } from "./oracle";
import { wordPlaces } from "./places";

const lease = fixturePath("fixtures/will-lease.pdf");
const note = fixturePath("fixtures/will-note.pdf");

const person = (text: string): FakeModelHit => ({ text, identifier: "person", label: "person", strong: true });

/** The row of the value named `name`. */
const row = (page: Page, name: string): Locator => valueRows(page).filter({ has: page.getByRole("link", { name, exact: true }) });
const rowBox = (page: Page, name: string): Locator => row(page, name).getByRole("checkbox").first();
const names = (rows: Locator): Locator => rows.getByRole("link");
const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
const allBox = (page: Page): Locator => valuesPanel(page).getByRole("checkbox", { name: "Hide every value" });
const list = (page: Page): Locator => valuesPanel(page).locator(".overflow-y-auto");
/** The line at the top of the list, which says where it is scrolled to. */
const whereLine = (page: Page): Locator => valuesPanel(page).locator("[data-where-line]");
/** The buttons beside the band's steps. */
const bandButtons = (page: Page): Locator => phaseBand(page).getByRole("button");

const at = (input: string, ...texts: readonly string[]): Region[] => texts.flatMap((text) => wordPlaces(input, text).map(({ page, box }) => regionOf(box, page)));

/** Checks that `output`, made from `input`, lost the letters at `gone` and no others. */
async function lostOnly(input: string, output: string, gone: readonly Region[]): Promise<void> {
  await judge(input, output, [{ check: "glyphs-absent", regions: gone }, { check: "positions", words: [], exceptions: gone }, { check: "metadata" }]);
}

/** Opens `files` with a model that finds what `plan` says; the last of them is shown. */
async function openWith(page: Page, plan: Omit<FakeModelPlan, "specId">, ...files: readonly string[]) {
  const model = await openWithModel(page, plan);
  await openPdf(page, ...files);
  return model;
}

/** Selects the `nth` place of `text` in `file`, the document in front, by hand. */
async function selectWord(page: Page, file: string, text: string, nth = 0): Promise<void> {
  const place = wordPlaces(file, text)[nth];
  if (place === undefined) throw new Error(`No ${text}`);
  await selectText(page, place.page, place.box);
}

async function markWord(page: Page, file: string, text: string): Promise<void> {
  await selectWord(page, file, text);
  await pickType(page, "Person");
}

/** The first project's stored record. */
async function storedRecord(page: Page): Promise<{ readonly path: string; readonly project: unknown }> {
  await saved(page);
  const path = `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`;
  return { path, project: await storedJson(page, path) };
}

/** A detection worker that finds nothing, and never answers its second page. */
function holdsSecondPage(scope: DetectionWorkerScope, acted: () => void) {
  scope.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      scope.postMessage({ type: "ready", run: data.run, packs: data.packs.map((id) => ({ id, version: "000000000000" })) });
      return;
    }
    acted();
    if (data.page === 0) scope.postMessage({ type: "hits", run: data.run, page: data.page, hits: [], errors: 0 });
  });
}

test("each phase has one main button in the band, and the bar shows only what the phase can use", async ({ page }) => {
  await fakeDetection(page, holdsSecondPage);
  await openApp(page);
  await openPdf(page, lease);
  const tools = page.getByRole("group", { name: "Tool" });
  const output = page.getByRole("radiogroup", { name: "Output" });

  await expect(bandButtons(page)).toHaveText(["Run Auto", "Skip"]);
  await expect(currentStep(page)).toContainText("Not run yet");
  await expect(tools).toBeVisible();
  await expect(profileEntry(page)).toBeVisible();
  for (const hidden of [undoButton(page), output, eyeButton(page)]) await expect(hidden).toHaveCount(0);
  await expect(valuesPanel(page)).toContainText("Run Auto, or select text to mark it.");

  await runButton(page).click();
  await expect(bandButtons(page)).toHaveText(["Stop"]);
  await expect(currentStep(page)).toContainText("Page 2 of 3");
  await expect(sectionHeader(page, "Pattern")).toContainText("searching page 2 of 3");
  await expect(profileEntry(page)).toHaveCount(0);
  for (const shown of [tools, undoButton(page), output, eyeButton(page)]) await expect(shown).toBeVisible();

  await stopButton(page).click();
  await expect(bandButtons(page)).toHaveText(["Approve"]);
  await expect(page.getByRole("banner").getByRole("button", { name: "Run Auto again" })).toBeEnabled();
  await expect(profileEntry(page)).toBeVisible();
  await expect(valuesPanel(page).getByRole("heading", { name: "Values" })).toBeFocused();

  await approve(page, /Nothing is hidden\./);
  await expect(bandButtons(page)).toHaveText(["Download"]);
  await expect(downloadButton(page)).toBeEnabled();
  for (const hidden of [tools, undoButton(page), profileEntry(page), runButton(page)]) await expect(hidden).toHaveCount(0);

  await newVersion(page);
  await expect(bandButtons(page)).toHaveText(["Approve", "Discard draft"]);
});

test("Skip starts the review with nothing marked, and so does a first mark by hand, whose undo leaves the draft", async ({ page }) => {
  await openApp(page);
  await openPdf(page, lease, note);
  await show(page, "will-lease.pdf");
  await expect(approveButton(page)).toHaveCount(0);
  await skipButton(page).click();
  const steps = phaseBand(page).getByRole("listitem");
  await expect(steps.first()).toContainText("Auto skipped, skipped");
  await expect(currentStep(page)).toContainText("Nothing listed");
  await expect(valuesPanel(page)).toContainText("Nothing listed. Select text to mark it.");
  await expect(valuesPanel(page).getByRole("heading", { name: "Values" })).toBeFocused();
  await expect(page.getByRole("banner").getByRole("button", { name: "Run Auto", exact: true })).toBeEnabled();
  await expect(approveButton(page)).toBeEnabled();
  await saved(page);
  await page.reload();
  await expect(steps.first()).toContainText("Auto skipped");

  await show(page, "will-note.pdf");
  await expect(currentStep(page)).toContainText("Not run yet");
  await markWord(page, note, "Will");
  await expect(steps.first()).toContainText("Marked by hand");
  await undoButton(page).click();
  await expect(steps.first()).toContainText("Auto skipped");
  await expect(currentStep(page)).toContainText("Nothing listed");
});

test("one list: a row for each value, in Manual, Pattern and Model; what found it first keeps it there, and the approved list is by type alone", async ({ page }) => {
  await fakeDetection(page, preparedHits, [["Flat 2", "address", { kind: "format", level: "format" }]]);
  await openWith(page, { hits: { 0: [person("Will")], 2: [person("Will"), person("Dana Whitlock")] } }, lease);
  await markWord(page, lease, "Hasan Rizvi");
  await markWord(page, lease, "Dana Whitlock");
  await runAuto(page);

  await expect(sectionHeaders(page)).toHaveText([/^Manual\s*2$/, /^Pattern\s*1$/, /^Model\s*1$/]);
  // Marked by hand before the model found her, she stays under Manual, in one row.
  await expect(row(page, "Dana Whitlock")).toHaveCount(1);
  await expect(section(page, "Manual")).toContainText("Dana Whitlock");
  await expect(valuesPanel(page).getByRole("heading", { name: "Values" }).locator("..")).toContainText("4");
  // No box on a section's heading, nor two rows for one value.
  await expect(sectionHeaders(page).getByRole("checkbox")).toHaveCount(0);

  // A place of a found value marked by hand joins its row, where it stands.
  await expect(row(page, "Will")).toContainText("9 not found by Auto");
  await row(page, "Will").getByRole("checkbox", { name: /9 not found by Auto/ }).uncheck();
  await selectWord(page, lease, "will", 0);
  await page.getByRole("button", { name: "Only this" }).click();
  await pickType(page, "Person");
  await expect(row(page, "Will")).toHaveCount(1);
  await expect(section(page, "Model")).toContainText("Will");
  await expect(row(page, "Will")).toContainText("3 of 11 places");
  await expect(row(page, "Will")).toContainText("8 not found by Auto");

  // The box over the list takes every row in one step, marks and findings alike.
  await expect(allBox(page)).toBeChecked({ indeterminate: true });
  await allBox(page).click();
  await expect(allBox(page)).toBeChecked();
  await allBox(page).click();
  for (const box of await valueRows(page).getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await expect(undoButton(page)).toHaveAccessibleDescription("untick all");
  await undoButton(page).click();
  await expect(allBox(page)).toBeChecked();
  await undoButton(page).click();
  await expect(row(page, "Will").getByRole("checkbox", { name: /8 not found by Auto/ })).not.toBeChecked();
  await expect(rowBox(page, "Hasan Rizvi")).toBeChecked();

  await approve(page, /4 values hidden/);
  await expect(sectionHeaders(page)).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("heading", { level: 3 })).toHaveText(["Person · 3", "Address · 1"]);
  await expect(valuesPanel(page).getByRole("checkbox")).toHaveCount(0);
  await expect(valuesPanel(page).getByRole("button", { name: /^More for / })).toHaveCount(0);
  await row(page, "Will").hover();
  await expect(row(page, "Will").getByRole("button", { name: "Next place of Will" })).toBeVisible();
  const [firstWord] = at(lease, "will");
  if (firstWord === undefined) throw new Error("No will");
  await lostOnly(lease, await downloadVersionFile(page), [...at(lease, "Will", "Flat 2", "Dana Whitlock", "Hasan Rizvi"), firstWord]);
});

test("while the list scrolls, its headings go with it and one line at the top says where it is", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openWith(page, { hits: { 0: [person("Will"), { ...person("Flat 2"), identifier: "address" }], 2: [person("Dana Whitlock"), person("Hasan Rizvi")] } }, lease);
  await runAuto(page);
  await expect(whereLine(page)).toHaveCount(0);
  await list(page).evaluate((element) => element.scrollTo({ top: 5 }));
  await expect(whereLine(page)).toHaveText("Pattern");
  await list(page).evaluate((element) => element.scrollTo({ top: 120 }));
  await expect(whereLine(page)).toHaveText("Model › Person · 3");
  // A row reached by the keyboard stands clear of the line.
  await names(row(page, "Will")).focus();
  await expect(names(row(page, "Will"))).toBeInViewport({ ratio: 1 });
  await list(page).evaluate((element) => element.scrollTo({ top: 0 }));
  await expect(whereLine(page)).toHaveCount(0);

  // A tick moves nothing.
  await list(page).evaluate((element) => element.scrollTo({ top: 120 }));
  const before = await names(valueRows(page)).allTextContents();
  await rowBox(page, "Dana Whitlock").uncheck();
  expect(await names(valueRows(page)).allTextContents()).toEqual(before);
  expect(await list(page).evaluate((element) => element.scrollTop)).toBe(120);
});

test("why Auto found a value shows on the selected row only", async ({ page }) => {
  await openWith(page, { hits: { 0: [person("Flat 2")], 2: [person("Dana Whitlock")] } }, lease);
  await runAuto(page);
  await expect(valuesPanel(page)).not.toContainText("strong match");
  await names(row(page, "Dana Whitlock")).click();
  await expect(row(page, "Dana Whitlock")).toContainText("strong match");
  await expect(row(page, "Flat 2")).not.toContainText("strong match");
});

test("in a second version what a run finds says New, leads its type and its type the section; a first draft and a hand mark say nothing", async ({ page }) => {
  await openWith(page, { hits: { 0: [person("Will")], 2: [{ ...person("Dana Whitlock"), identifier: "company" }, person("Hasan Rizvi")] } }, lease);
  await runAuto(page);
  await expect(valuesPanel(page).getByText("New", { exact: true })).toHaveCount(0);
  for (const name of ["Dana Whitlock", "Hasan Rizvi"]) await removeMark(row(page, name), /^Remove /);
  await expect(names(valueRows(page))).toHaveText(["Will"]);
  await approve(page, undefined);
  await newVersion(page);
  await markWord(page, lease, "Flat 2");
  await runAuto(page);
  await expect(valuesPanel(page).getByRole("heading", { level: 4 })).toHaveText(["Person · 1", "Person · 2", "Company · 1"]);
  await expect(names(valueRows(page))).toHaveText(["Flat 2", "Hasan Rizvi", "Will", "Dana Whitlock"]);
  for (const name of ["Hasan Rizvi", "Dana Whitlock"]) await expect(row(page, name).getByText("New", { exact: true })).toBeVisible();
  for (const name of ["Will", "Flat 2"]) await expect(row(page, name).getByText("New", { exact: true })).toHaveCount(0);
  await expect(valuesPanel(page)).toContainText("4 values, 2 new");
  await approve(page, /3 newly hidden/);
  await expect(valuesPanel(page).getByText("New", { exact: true })).toHaveCount(0);
});

test("Remove takes a found row away while the run goes, no later page brings it back, Undo does, and the next run finds it again", async ({ page }) => {
  const model = await openWith(page, { hits: { 0: [person("Will"), person("Flat 2")], 2: [person("Will"), person("Hasan Rizvi")] }, pages: { 2: "hold" } }, lease);
  await runButton(page).click();
  await expect(row(page, "Will")).toBeVisible();
  await expect(sectionHeader(page, "Model")).toContainText("2 · reading page 3 of 3");
  await removeMark(row(page, "Will"), /^Remove Will/);
  await expect(row(page, "Will")).toHaveCount(0);
  await expect(names(row(page, "Flat 2"))).toBeFocused();
  await model.release();
  await expect(row(page, "Hasan Rizvi")).toBeVisible();
  await expect(approveButton(page)).toBeEnabled();
  await expect(row(page, "Will")).toHaveCount(0);

  await undoButton(page).click();
  await expect(row(page, "Will")).toContainText("11 places");
  await removeMark(row(page, "Will"), /^Remove Will/);
  // A hand mark's row goes too, and what the run still has of it.
  await runButton(page).click();
  await model.release();
  await expect(row(page, "Will")).toBeVisible();
  await expect(approveButton(page)).toBeEnabled();
  await removeMark(row(page, "Will"), /^Remove Will/);
  await approve(page, /2 values hidden/);
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Flat 2", "Hasan Rizvi"));
});

test("Spread switched off on a found row hides its ticked places here, and asks no other document", async ({ page }) => {
  await openWith(page, { hits: { 0: [person("Will")], 2: [person("Will")] } }, note, lease);
  await show(page, "will-lease.pdf");
  await runAuto(page);
  await row(page, "Will").getByRole("checkbox", { name: /9 not found by Auto/ }).uncheck();
  await row(page, "Will").getByRole("button", { name: "More for Will" }).click();
  // On its label: its "i" is in the middle of the line.
  await row(page, "Will").getByRole("menuitemcheckbox", { name: "Spread" }).click({ position: { x: 20, y: 10 } });
  await page.keyboard.press("Escape");
  await expect(row(page, "Will").getByRole("img", { name: "Not spread" })).toBeVisible();
  await approve(page, /^(?!.*will need checking).*1 value hidden/);
  await expect(inExplorer(page, "will-note.pdf")).not.toContainText("to check");
  await lostOnly(lease, await downloadVersionFile(page), at(lease, "Will"));
});

test("the gate waits for the first run's end, then comes into view and takes no focus; the document list says nothing of it before", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const model = await openWith(page, { hits: { 0: [person("Flat 2")], 2: [person("Dana Whitlock"), person("Hasan Rizvi")] }, pages: { 2: "hold" } }, note, lease);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, /1 other document will need checking/);
  await expect(inExplorer(page, "will-lease.pdf")).not.toContainText("to check");
  await show(page, "will-lease.pdf");
  await expect(currentStep(page)).toContainText("Not run yet");
  await expect(proposalGate(page)).toHaveCount(0);
  await expect(page.locator("[data-proposed]")).toHaveCount(0);

  await runButton(page).click();
  await expect(row(page, "Flat 2")).toBeVisible();
  await expect(proposalGate(page)).toHaveCount(0);
  await list(page).evaluate((element) => element.scrollTo({ top: 60 }));
  await names(row(page, "Flat 2")).focus();
  await model.release();
  await expect(proposalGate(page)).toBeInViewport();
  await expect(names(row(page, "Flat 2"))).toBeFocused();
  await expect(currentStep(page)).toContainText("1 to answer");
  await expect(inExplorer(page, "will-lease.pdf")).toContainText("1 to check");
});

test("the gate that comes while the user types leaves the list where it is", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 300 });
  const model = await openWith(page, { hits: { 0: [person("Flat 2")], 2: [person("Dana Whitlock"), person("Hasan Rizvi")] }, pages: { 2: "hold" } }, note, lease);
  await show(page, "will-note.pdf");
  await markWord(page, note, "Will");
  await approve(page, undefined);
  await show(page, "will-lease.pdf");
  await runButton(page).click();
  await expect(row(page, "Flat 2")).toBeVisible();
  await selectWord(page, lease, "Flat 2");
  await page.getByRole("combobox", { name: "Type for this mark" }).pressSequentially("Per");
  await list(page).evaluate((element) => element.scrollTo({ top: 40 }));
  await model.release();
  await expect(approveButton(page)).toBeVisible();
  await expect(proposalGate(page)).toHaveCount(1);
  expect(await list(page).evaluate((element) => element.scrollTop)).toBeGreaterThanOrEqual(40);
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveValue("Per");
});

test("a project from before this slice keeps its patterns and takes the model's kinds from the settings, until its card is saved", async ({ page }) => {
  await openApp(page, "/", { auto: "model" });
  await openPdf(page, lease);
  await chooseProfile(page, ["United Kingdom"]);
  const { path, project } = await storedRecord(page);
  expect(project).toMatchObject({ profile: { countries: ["uk"], industries: [] }, model: { auto: "patterns-and-model" } });
  Reflect.deleteProperty(Object(project), "model");
  await writeStored(page, path, JSON.stringify(project));
  await page.reload();
  await expect(profileEntry(page)).toHaveAccessibleDescription("United Kingdom · Model: 7 kinds");
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("checkbox", { name: "Company" }).uncheck();
  await settings.getByRole("checkbox", { name: "Medical" }).check();
  await page.keyboard.press("Escape");
  await expect(profileEntry(page)).toHaveAccessibleDescription("United Kingdom · Model: 6 kinds");

  const card = await openProfileChooser(page);
  await card.getByRole("checkbox", { name: "Email" }).check();
  await card.getByRole("button", { name: "Save for this project" }).click();
  await expect(profileEntry(page)).toHaveAccessibleDescription("United Kingdom · Model: 7 kinds");
  await openSettings(page, "Auto");
  await settings.getByRole("switch", { name: "Model" }).click();
  await page.keyboard.press("Escape");
  await expect(profileEntry(page)).toHaveAccessibleDescription("United Kingdom · Model: 7 kinds");
  expect((await storedRecord(page)).project).toMatchObject({ model: { auto: "patterns-and-model", kinds: { company: false, email: true, person: true } } });
});

test("Run Auto pressed with changed boxes in the open card runs once with them and saves nothing, by the pointer and the keyboard; closing the card drops them", async ({ page }) => {
  await fakeDetection(page, preparedHits, []);
  await openApp(page);
  await openPdf(page, lease);
  const run = async () => {
    const stored = await storedJson(page, await findingsFile(page, await documentId(page, firstProject, "will-lease.pdf"), "run"));
    return field(stored, "profile");
  };
  const over = () => expect(page.locator(".sr-only[aria-live=polite]").filter({ hasText: /^Auto has finished/ }).or(page.getByRole("list", { name: "Notifications" }).getByText(/found nothing/)).first()).toBeAttached();
  const card = await openProfileChooser(page);
  await card.getByRole("checkbox", { name: "Canada" }).check();
  await card.getByRole("checkbox", { name: "India" }).uncheck();
  // The press lands outside the card, which closes it first.
  await runButton(page).click();
  await over();
  await expect(profileChooser(page)).toHaveCount(0);
  await expect.poll(run).toEqual({ countries: ["ca"], industries: ["finance", "legal"] });
  await expect(profileEntry(page)).toHaveAccessibleDescription("India, Finance, Legal · Model off");
  expect((await storedRecord(page)).project).not.toHaveProperty("profile");

  await openProfileChooser(page);
  await expect(card.getByRole("checkbox", { name: "India" })).toBeChecked();
  await card.getByRole("checkbox", { name: "Medical" }).check();
  await runButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(profileChooser(page)).toHaveCount(0);
  await expect.poll(run).toEqual({ countries: ["in"], industries: ["finance", "legal", "medical"] });

  await openProfileChooser(page);
  await card.getByRole("checkbox", { name: "Medical" }).check();
  await valuesPanel(page).getByRole("heading", { name: "Values" }).click();
  await expect(profileChooser(page)).toHaveCount(0);
  await runButton(page).click();
  await expect.poll(run).toEqual({ countries: ["in"], industries: ["finance", "legal"] });
  await openProfileChooser(page);
  await card.getByRole("checkbox", { name: "Finance" }).uncheck();
  await card.getByRole("button", { name: "Run once with these" }).click();
  await expect.poll(run).toEqual({ countries: ["in"], industries: ["legal"] });
  expect((await storedRecord(page)).project).not.toHaveProperty("profile");
});

test("a press that slides off Run Auto drops the card's changed boxes: Run Auto from the keyboard then runs with the saved ones", async ({ page }) => {
  await fakeDetection(page, preparedHits, []);
  await openApp(page);
  await openPdf(page, lease);
  const card = await openProfileChooser(page);
  await card.getByRole("checkbox", { name: "Canada" }).check();
  const box = await runButton(page).boundingBox();
  if (box === null) throw new Error("Run Auto is not on screen");
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 300);
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(profileChooser(page)).toHaveCount(0);

  await runButton(page).focus();
  await page.keyboard.press("Enter");
  await saved(page);
  const runFile = await findingsFile(page, await documentId(page, firstProject, "will-lease.pdf"), "run");
  await expect.poll(async () => field(await storedJson(page, runFile), "profile")).toEqual({ countries: ["in"], industries: ["finance", "legal"] });
});

test("run once without the model, which is not stored, asks nothing; with it, it asks", async ({ page }) => {
  await fakeDetection(page, preparedHits, []);
  await openApp(page, "/", { auto: "model" });
  await openPdf(page, lease);
  const question = page.getByRole("dialog", { name: "Download the model?" });
  await expect(runButton(page)).toBeEnabled();
  await openProfileChooser(page);
  await profileChooser(page).getByRole("switch", { name: "Model" }).click();
  await runButton(page).click();
  await expect(approveButton(page)).toBeVisible();
  await expect(question).toHaveCount(0);
  await expect(profileEntry(page)).toHaveAccessibleDescription("India, Finance, Legal · Model: 7 kinds");

  await openProfileChooser(page);
  await profileChooser(page).getByRole("checkbox", { name: "Email" }).check();
  await profileChooser(page).getByRole("button", { name: "Run once with these" }).click();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Run without the model" }).click();
  await expect(question).toHaveCount(0);
  // For this run only: the choice in force still has the model.
  await expect(profileEntry(page)).toHaveAccessibleDescription("India, Finance, Legal · Model: 7 kinds");
  await expect(findingRows(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
});

test("the band and the top bar keep to one line at 1280 pixels, for a draft of a later version too", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, { hits: { 0: [person("Will")] } }, lease);
  await chooseProfile(page, ["Canada", "Australia", "United States", "United Kingdom", "India", "Finance"]);
  const heights = async () => [(await page.getByRole("banner").boundingBox())?.height, (await phaseBand(page).boundingBox())?.height];
  const [bar, band] = await heights();
  const isWithin = () => page.getByRole("banner").evaluate((element) => element.scrollWidth <= element.clientWidth);
  expect(bar).toBeLessThan(60);
  await runAuto(page);
  expect(await heights()).toEqual([bar, band]);
  await approve(page, undefined);
  expect(await heights()).toEqual([bar, band]);
  await newVersion(page);
  expect(await heights()).toEqual([bar, band]);
  expect(await isWithin()).toBe(true);
  await markText(page, 1, wordPlaces(lease, "Flat 2")[0]?.box ?? [0, 0, 0, 0], "Address");
  expect(await heights()).toEqual([bar, band]);
});

test("a type picker opened in a row while the model reads stays open, with what is typed, as the run ends", async ({ page }) => {
  const model = await openWith(page, { hits: { 0: [person("Flat 2")], 2: [person("Hasan Rizvi")] }, pages: { 2: "hold" } }, lease);
  await runButton(page).click();
  await changeType(row(page, "Flat 2"), /^Change type of Flat 2/);
  const picker = page.getByRole("combobox", { name: "Type for Flat 2" });
  await picker.fill("Addr");
  await model.release();

  await expect(approveButton(page)).toBeVisible();
  await expect(row(page, "Hasan Rizvi")).toBeVisible();
  await expect(picker).toHaveValue("Addr");
  await expect(picker).toBeFocused();
  await picker.press("Enter");
  await expect(row(page, "Flat 2")).toContainText("Address");
});

test("undo and redo select the row their step is on, and open its group when it is folded", async ({ page }) => {
  await openWith(page, { hits: { 0: [person("Flat 2")] } }, lease);
  await runAuto(page);
  await markWord(page, lease, "Hasan Rizvi");
  await rowBox(page, "Flat 2").uncheck();
  const selected = valueRows(page).filter({ has: page.locator("[aria-current]") });

  await section(page, "Model").getByRole("button", { name: /^Person · / }).click();
  await expect(row(page, "Flat 2")).toHaveCount(0);
  await undoButton(page).click();
  await expect(names(selected)).toHaveText("Flat 2");
  await undoButton(page).click();
  await expect(selected).toHaveCount(0);
  await expect(row(page, "Hasan Rizvi")).toHaveCount(0);
  await page.getByRole("banner").getByRole("button", { name: "Redo", exact: true }).click();
  await expect(names(selected)).toHaveText("Hasan Rizvi");
});

test("part of a word selected by hand is hidden in every word that holds it so, here at once and in another document from its gate", async ({ page }) => {
  const [ageLease, invoice] = [fixturePath("fixtures/age-lease.pdf"), fixturePath("fixtures/age-invoice.pdf")];
  const parts = (file: string) => wordPlaces(file, "Whitl", true);
  const [first] = parts(ageLease);
  if (first === undefined) throw new Error("No Whitlock");
  await openApp(page);
  await openPdf(page, ageLease, invoice);
  await show(page, "age-lease.pdf");
  await selectText(page, first.page, first.box);
  await expect(page.getByRole("button", { name: /^All 2 places/ }).or(page.getByRole("radio", { name: /All 2 places/ })).first()).toBeVisible();
  await pickType(page, "Person");
  await expect(row(page, "Whitl")).toContainText("2 places");
  const regions = (file: string) => parts(file).map(({ page: number, box }) => regionOf(box, number));
  await approve(page, /1 other document|will need checking/);
  await lostOnly(ageLease, await downloadVersionFile(page), regions(ageLease));

  await review(page, "age-invoice.pdf");
  await expect(proposalGate(page).getByRole("listitem")).toContainText("Whitl");
  await proposalGate(page).getByRole("button", { name: "Hide Whitl" }).click();
  await expect(row(page, "Whitl")).toContainText("1 place");
  await saved(page);
  await page.reload();
  await show(page, "age-invoice.pdf");
  await approve(page, undefined);
  await lostOnly(invoice, await downloadVersionFile(page), regions(invoice));
});

/** The middle of the first place of `text` in `file`, on the screen. */
async function middleOf(page: Page, file: string, text: string): Promise<readonly [number, number]> {
  const [place] = wordPlaces(file, text);
  if (place === undefined) throw new Error(`No ${text}`);
  const [x0, y0, x1, y1] = place.box;
  await page.locator(`#page-${place.page}`).scrollIntoViewIfNeeded();
  return toScreen(page, place.page, (x0 + x1) / 2, (y0 + y1) / 2);
}

test("pointing at a value on the page shows its type on a tag, found or marked, and once approved", async ({ page }) => {
  await openWith(page, { hits: { 0: [person("Flat 2")] } }, lease);
  await runAuto(page);
  const tag = page.locator("#page-1 [data-type-tag]");
  await expect(tag).toHaveCount(0);
  await page.mouse.move(...(await middleOf(page, lease, "Flat 2")));
  await expect(tag).toHaveText("Person");
  await page.mouse.move(0, 0);
  await expect(tag).toHaveCount(0);
  await approve(page, /1 value hidden/);
  await page.mouse.move(...(await middleOf(page, lease, "Flat 2")));
  await expect(tag).toHaveText("Person");
});

test("on an approved document a click on a value on the page selects its row and brings it into view, and nothing there can be changed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openWith(page, { hits: { 0: [person("Flat 2")], 2: [person("Dana Whitlock"), person("Hasan Rizvi"), person("Will")] } }, lease);
  await runAuto(page);
  await approve(page, /4 values hidden/);
  const selected = valueRows(page).filter({ has: page.locator("[aria-current]") });
  await list(page).evaluate((element) => element.scrollTo({ top: 0 }));
  const at = await middleOf(page, lease, "Hasan Rizvi");
  await page.mouse.click(...at);
  await expect(names(selected)).toHaveText("Hasan Rizvi");
  await expect(selected).toBeInViewport();
  await expect(page.locator("[data-place-cross]")).toHaveCount(0);

  // A drag makes no mark and draws no box.
  await page.mouse.down();
  await page.mouse.move(at[0] + 80, at[1] + 40, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole("combobox", { name: "Type for this mark" })).toHaveCount(0);
  await expect(marks(page)).toHaveCount(4);
  await expect(currentStep(page)).toContainText("Approved");
});
