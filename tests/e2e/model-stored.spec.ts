// The model stage's stored files (docs/designs/model-stage.md, Technical Plan, section 8; CUJ 8
// and 18; appendix C, C2): its hits are saved page by page, so a reload during the stage ends it
// as stopped with what it read, and the review opens with both sections; a stage cut off before
// any page leaves its notice once; the run file holds no text of the document, and an
// approval deletes it with the hits and the state. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Locator, type Page } from "@playwright/test";
import { approve, documentId, firstProject, fixturePath, frontTab, markText, notifications, openPdf, saved, show, storedJson, storedText, storeUnderOlderReader, damageOlderText, writeStored, asks, hideAll, type PointBox } from "./app";
import {
  chooseProfile,
  everythingMarked,
  field,
  findingRows,
  findingsFile,
  findingsPanel,
  marksStored,
  openWithModel,
  openWithStoredModel,
  runButton,
  section,
  sectionHeader,
  sectionHeaders,
  sectionRows,
  statement,
  stopButton,
} from "./auto";
import { test } from "./coverage";
import { failWrites, type FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-pages.pdf's page 1 starts "Statement" at x 72, y 700, in 12 pt Helvetica; it ends at x 126.7.
const statementOnPages: PointBox = [72, 79.1, 126.7, 95.6];
const pageTwo: FakeModelHit = { text: "page 2", identifier: "person", label: "last_name" };

const cutOff =
  "The model stopped before it read a page. If this happens each time, this computer may not have enough free memory for it. To run Auto without the model, choose “Patterns only” in Settings.";

const cutOffNotice = (page: Page): Locator => notifications(page).getByRole("listitem").filter({ hasText: cutOff });

const readerChanged =
  "The findings of this document were dropped, because an update changed how the app reads PDFs. Your unticks and edits were not kept. Run Auto mode to find them again.";
const textChanged = "The findings of this document were dropped, because its text changed. Run Auto mode to find them again.";

const droppedNotice = (page: Page, text: string): Locator => notifications(page).getByRole("listitem").filter({ hasText: text });

/** Leaves the open project for the list of projects, which closes it. */
async function goHome(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
}

async function openProject(page: Page): Promise<void> {
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await expect(frontTab(page)).toBeVisible();
}

/** Waits until the project is open again after a reload, with its document's pages shown. */
async function reloaded(page: Page): Promise<void> {
  await page.reload();
  await expect(frontTab(page)).toBeVisible();
}

test("a reload during the model stage ends it as stopped: the review opens with both sections, the model's rows of the pages it read with the unticks made then, and its notice for the rest; no run starts, and the document can be approved", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement], 1: [pageTwo] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await sectionRows(page, "Model").filter({ hasText: "page 2" }).getByRole("checkbox").uncheck();
  await saved(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");

  await reloaded(page);

  await expect(sectionHeaders(page)).toHaveText(["Patterns · 3", "Model · 2"]);
  // Under their types, Person before Company (docs/designs/panels-and-page.md, section 1).
  await expect(sectionRows(page, "Model")).toHaveText([/page 2/, /Statement/]);
  await expect(sectionRows(page, "Model").filter({ hasText: "page 2" }).getByRole("checkbox")).not.toBeChecked();
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");
  await expect(runButton(page)).toBeEnabled();
  expect(model.started()).toBe(1);
  const record = await storedJson(page, await findingsFile(page, document, "model.run"));
  expect(field(record, "ended")).toBe("stopped");
  expect(field(record, "notRead")).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
  expect(field(await storedJson(page, await findingsFile(page, document, "model.hits")), "ended")).toBe("stopped");
  await approve(page, /4 values hidden/);
  await expect(findingsPanel(page)).toHaveCount(0);
  // "Statement" stands on each of the 12 pages.
  await expect.poll(() => marksStored(page)).toBe(15);
});

test("both stages' reviews survive a reload, with their sections", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await saved(page);

  await reloaded(page);

  await expect(sectionHeaders(page)).toHaveText(["Patterns · 1", "Model · 1"]);
  await expect(sectionRows(page, "Model")).toHaveText([/Statement/]);
  await expect(findingsPanel(page)).toContainText("2 findings");
});

test("a model stage cut off before any page leaves the pattern stage's review, with no section of its own, and its notice once in the message area; dismissed, the notice does not come back", async ({ page }) => {
  await openWithModel(page, { load: "hold" });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · starting");
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");

  await reloaded(page);

  await expect(findingRows(page)).toHaveText([/4111 1111 1111 1111/]);
  await expect(sectionHeaders(page)).toHaveCount(0);
  await expect(findingsPanel(page)).not.toContainText(cutOff);
  await expect(cutOffNotice(page)).toHaveCount(1);
  await expect(cutOffNotice(page).getByRole("button", { name: "Run" })).toHaveCount(0);
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeUndefined();
  expect(field(await storedJson(page, await findingsFile(page, document, "model.run")), "notRead")).toEqual([0]);
  await reloaded(page);
  await expect(cutOffNotice(page)).toHaveCount(1);

  await cutOffNotice(page).getByRole("button", { name: "Dismiss" }).click();
  await saved(page);
  await reloaded(page);

  await expect(findingRows(page)).toHaveCount(1);
  await expect(cutOffNotice(page)).toHaveCount(0);
  await expect(sectionHeaders(page)).toHaveCount(0);
});

test("the model stage's run file holds no text of the document, and an approval deletes every findings file of both stages", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionRows(page, "Model")).toHaveText([/Statement/]);
  const document = await documentId(page, firstProject, "auto-card.pdf");

  await saved(page);
  const record = await storedText(page, await findingsFile(page, document, "model.run"));
  expect(record).toBeDefined();
  expect(record).not.toContain("Statement");
  expect(record).not.toContain("4111");
  expect(JSON.parse(record ?? "")).toMatchObject({ format: "redactorator-model-run", ended: "finished", notRead: [], hitsPerLabel: { company: 1 }, threads: 4 });

  await approve(page, /2 values hidden/);
  await saved(page);
  for (const file of ["hits", "state", "run", "model.hits", "model.state", "model.run"]) expect(await storedText(page, await findingsFile(page, document, file))).toBeUndefined();
});

test("closing the project while the model reads ends the model stage as a reload does: opened again, its review is there on the pages it read", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");

  await goHome(page);
  await openProject(page);

  await expect(sectionHeaders(page)).toHaveText(["Patterns · 3", "Model · 1"]);
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");
  expect(model.started()).toBe(1);
});

test("a reader change whose older text can't be read drops a stored model review as it drops the pattern stage's, with one notice whose Dismiss removes both", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  await storeUnderOlderReader(page, firstProject);
  await damageOlderText(page, firstProject, document);

  await openProject(page);

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(droppedNotice(page, readerChanged)).toHaveCount(1);
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeUndefined();
  expect(await storedJson(page, await findingsFile(page, document, "model.state"))).toMatchObject({ kind: "dropped", reason: "reader-changed" });
  await droppedNotice(page, readerChanged).getByRole("button", { name: "Dismiss" }).click();
  await saved(page);
  expect(await storedText(page, await findingsFile(page, document, "model.state"))).toBeUndefined();
  expect(await storedText(page, await findingsFile(page, document, "state"))).toBeUndefined();
});

test("a stored model hit whose text no longer reads at its place drops the model review with the text-changed notice in the message area, and keeps the pattern stage's, with no section headers", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  const hitsFile = await findingsFile(page, document, "model.hits");
  const stored = (await storedText(page, hitsFile)) ?? "";
  expect(stored).toContain('"text":"Statement"');
  await writeStored(page, hitsFile, stored.replace('"text":"Statement"', '"text":"Statemenx"'));

  await openProject(page);

  await expect(droppedNotice(page, textChanged)).toHaveCount(1);
  await expect(findingRows(page)).toHaveText([/4111 1111 1111 1111/]);
  await expect(sectionHeaders(page)).toHaveCount(0);
  await saved(page);
  expect(await storedText(page, hitsFile)).toBeUndefined();
  expect(await storedJson(page, await findingsFile(page, document, "model.state"))).toMatchObject({ kind: "dropped", reason: "text-changed" });
});

test("when a queued write fails before the model would start, no model worker starts and the model stage ends with no page read", async ({ page }) => {
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await openWithStoredModel(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await saved(page);
  await failWrites(page);

  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · nothing found");
  await expect(section(page, "Model")).toContainText("The model did not read page 1.");
  await expect(notifications(page)).toContainText("Your latest changes could not be saved.");
  expect(workers.filter((url) => url.includes("modelWorker"))).toEqual([]);
});

test("a page the model reads whose only value is already marked opens the model's review, which is there with no row after a reload", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await markText(page, 1, statementOnPages, "Company");
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(sectionRows(page, "Model")).toHaveCount(0);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  await saved(page);
  expect(await storedText(page, await findingsFile(page, document, "model.state"))).toBeDefined();

  await reloaded(page);

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 0");
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");
  await expect(sectionRows(page, "Patterns")).toHaveCount(3);
});

test("a reload while the model reads, with everything found so far marked and nothing found by the model, says which pages the model did not read", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" } });
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await stopButton(page).click();
  // The second run settles what the first found, and finds it again.
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await saved(page);

  await reloaded(page);

  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");
});

test("a mark made by Hide while the model reads that leaves its section with no row keeps the section and its stored hits, also once the stage has ended", async ({ page }) => {
  // auto-card.pdf's "Statement for June 2026" is at x 72, y 700, in 12 pt Helvetica: "Statement" ends at x 126.7.
  const statementOnCard: PointBox = [72, 79.1, 126.7, 95.6];
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openPdf(page, pagesPdf, cardPdf);
  await chooseProfile(page, []);
  await show(page, "auto-pages.pdf");
  await runButton(page).click();
  await expect(sectionRows(page, "Model")).toHaveText([/Statement/]);
  // Unticked, it does not answer for the value, so the gate asks.
  await sectionRows(page, "Model").getByRole("checkbox").first().uncheck();
  const document = await documentId(page, firstProject, "auto-pages.pdf");

  await show(page, "auto-card.pdf");
  await markText(page, 1, statementOnCard, "Redacted");
  await approve(page, asks());
  await show(page, "auto-pages.pdf");
  const tabs = page.getByRole("tablist", { name: "Findings and marks" });
  await tabs.getByRole("tab", { name: /^Marks/ }).click();
  await hideAll(page);
  await tabs.getByRole("tab", { name: /^Findings/ }).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(sectionRows(page, "Model")).toHaveCount(0);
  await saved(page);
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeDefined();
  await model.release();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 0");
  await expect(sectionRows(page, "Patterns")).toHaveCount(3);
  await expect(findingsPanel(page)).not.toContainText(everythingMarked);
  await saved(page);
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeDefined();
});
