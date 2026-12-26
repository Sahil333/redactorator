// A findings review is stored in the reader folder: it survives a reload and a duplicate, a later
// run offers nothing already marked and a rejected value unticked, a reader change or a text
// change drops it with a notice, and a file this build can't read is left alone
// (docs/designs/auto-mode.md, slice R2).
import { expect, type Locator, type Page } from "@playwright/test";
import {
  documentId,
  firstProject,
  fixturePath,
  marks,
  notifications,
  openApp,
  openPdf,
  projectFile,
  projectFolder,
  saved,
  show,
  storedJson,
  storedText,
  storeUnderOlderReader,
  damageOlderText,
  writeStored,
  READER,
} from "./app";
import { accept, chooseProfile, endEmptyReview, findingRows, findingsPanel, runButton } from "./auto";
import { test } from "./coverage";
import { failWrites, holdWrites } from "./fakes";

const pagesPdf = fixturePath("fixtures/auto-pages.pdf");
const cardPdf = fixturePath("fixtures/auto-card.pdf");

// auto-pages.pdf's cards, on pages 1, 5 and 12 (tests/oracle/README.md).
const pageCards = ["4666 6666 6666 6669", "4777 7777 7777 7778", "4888 8888 8888 8887"] as const;
const [, middleCard] = pageCards;
const middleKey = "4777777777777778";

const readerChanged =
  "The findings of this document were dropped, because an update changed how the app reads PDFs. Your unticks and edits were not kept. Run Auto mode to find them again.";
const textChanged = "The findings of this document were dropped, because its text changed. Run Auto mode to find them again.";

type FindingsFile = "hits" | "state" | "run";

/** A document's findings file in its project's reader folder: the project named `project`. */
const findingsFile = async (page: Page, project: string, document: string, file: FindingsFile) =>
  `${await projectFolder(page, project)}/.localguard/${READER}/findings-4/${document}.${file}.json`;

const droppedNotice = (page: Page): Locator => notifications(page).getByRole("listitem").filter({ hasText: "of this document were dropped" });

const marksPanel = (page: Page): Locator => page.getByRole("complementary", { name: "Marks" });

const rowOf = (page: Page, text: string): Locator => findingRows(page).filter({ has: page.getByText(text, { exact: true }) });

const field = (json: unknown, name: string): unknown => (typeof json === "object" && json !== null ? Reflect.get(json, name) : undefined);

/** The id of the run that a document's stored run record holds. */
async function storedRun(page: Page, project: string, document: string): Promise<unknown> {
  return field(await storedJson(page, await findingsFile(page, project, document, "run")), "run");
}

/** The rejected values of the first project's first document, as last saved. */
async function rejectedOf(page: Page): Promise<unknown> {
  const documents = field(await projectFile(page, firstProject), "documents");
  return Array.isArray(documents) ? field(documents[0], "rejected") : undefined;
}

/** Runs Auto mode on the open document and waits for `rows` found values. */
async function runAuto(page: Page, rows: number): Promise<void> {
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(rows);
}

/** Leaves the open project for the list of projects, which closes it. */
async function goHome(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
}

const openProject = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

async function rowAction(page: Page, project: string, action: string): Promise<void> {
  await page.getByRole("button", { name: `Actions for ${project}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

/** A run on auto-pages.pdf with nothing chosen, with the middle card unticked, all stored. */
async function reviewWithOneUntick(page: Page): Promise<void> {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  await saved(page);
}

async function sameReviewWithOneUntick(page: Page): Promise<void> {
  await expect(findingRows(page)).toHaveCount(3);
  for (const card of pageCards) await expect(rowOf(page, card).getByRole("checkbox")).toBeChecked({ checked: card !== middleCard });
}

test("a reload brings back the same findings and unticks, and runs nothing; the saving indicator waits for each change to be stored", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  const run = await storedRun(page, firstProject, document);

  const release = await holdWrites(page, `${document}.state.json`);
  await rowOf(page, middleCard).getByRole("checkbox").uncheck();
  await expect(page.getByRole("banner").getByText("Saving…")).toBeVisible();
  await release();
  await saved(page);

  await page.reload();
  await sameReviewWithOneUntick(page);
  await expect(marks(page)).toHaveCount(0);
  expect(await storedRun(page, firstProject, document)).toEqual(run);
});

test("after a confirm and a reload, a later run offers neither the marked values nor the one left visible; the run record stays and holds no value", async ({ page }) => {
  await reviewWithOneUntick(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  await findingsPanel(page).getByRole("button", { name: "Accept" }).click();
  await page.getByRole("dialog", { name: "Accept 2 findings?" }).getByRole("button", { name: "Accept" }).click();
  await expect(marks(page)).toHaveCount(3);
  await saved(page);
  expect(await storedText(page, await findingsFile(page, firstProject, document, "hits"))).toBeUndefined();
  expect(await storedText(page, await findingsFile(page, firstProject, document, "state"))).toBeUndefined();

  const record = await storedText(page, await findingsFile(page, firstProject, document, "run"));
  expect(JSON.parse(record ?? "null")).toMatchObject({ format: "redactorator-run", version: 1, ended: "finished", pages: 12, notSearched: [], errors: 0 });
  for (const card of pageCards) {
    expect(record).not.toContain(card);
    expect(record).not.toContain(card.replaceAll(" ", ""));
  }
  expect(record).not.toContain("Statement");

  await page.reload();
  await expect(marks(page)).toHaveCount(3);
  await runButton(page).click();
  await endEmptyReview(page, "Accept");
});

test("an Accept cut short after its marks were saved opens again as an empty review, ended with one press", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await runAuto(page, 3);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  const files = await Promise.all((["hits", "state"] as const).map((file) => findingsFile(page, firstProject, document, file)));
  const before = await Promise.all(files.map((file) => storedText(page, file)));
  await accept(page, 3);
  for (const file of files) await expect.poll(() => storedText(page, file)).toBeUndefined();
  // The app closed after the project was saved, before the review's files were deleted.
  for (const [at, file] of files.entries()) await writeStored(page, file, before[at] ?? "");
  await page.reload();

  await endEmptyReview(page, "Accept");
  await expect(marks(page)).toHaveCount(3);
  await saved(page);
  for (const file of files) await expect.poll(() => storedText(page, file)).toBeUndefined();
});

test("a project whose saved document holds rejected values, as earlier builds wrote them, opens; a run offers those values unticked and the rest ticked", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf);
  await chooseProfile(page, []);
  await saved(page);
  const file = `${await projectFolder(page, firstProject)}/.localguard/project-4.json`;
  const project = await storedJson(page, file);
  const documents = field(project, "documents");
  if (!Array.isArray(documents)) throw new Error("No documents in the stored project");
  // A key no hit of this document has stays in the list, unused.
  const rejected = [middleKey, "123456789"];
  await writeStored(page, file, JSON.stringify({ ...Object(project), documents: documents.map((document: unknown) => ({ ...Object(document), rejected })) }));
  await page.reload();

  await runAuto(page, 3);
  for (const card of pageCards) await expect(rowOf(page, card).getByRole("checkbox")).toBeChecked({ checked: card !== middleCard });
  await findingsPanel(page).getByRole("button", { name: "Accept" }).click();
  await page.getByRole("dialog", { name: "Accept 2 findings?" }).getByRole("button", { name: "Accept" }).click();
  await expect(marks(page)).toHaveCount(3);
  await saved(page);
  expect(await rejectedOf(page)).toEqual(rejected);
});

test("a reader change whose older text can't be read drops each findings review with a notice: its Run starts a run, Dismiss removes it, and neither comes back after a reload", async ({ page }) => {
  await openApp(page);
  await openPdf(page, pagesPdf, cardPdf);
  await chooseProfile(page, []);
  await show(page, "auto-pages.pdf");
  await runAuto(page, 3);
  await show(page, "auto-card.pdf");
  await runAuto(page, 1);
  await saved(page);
  const pages = await documentId(page, firstProject, "auto-pages.pdf");
  const card = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  await storeUnderOlderReader(page, firstProject);
  for (const document of [pages, card]) await damageOlderText(page, firstProject, document);

  await openProject(page, firstProject);
  await show(page, "auto-pages.pdf");
  await expect(droppedNotice(page)).toHaveText(new RegExp(readerChanged.replaceAll(".", "\\.")));
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(marksPanel(page)).toBeVisible();
  expect(await storedText(page, await findingsFile(page, firstProject, pages, "hits"))).toBeUndefined();
  await droppedNotice(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(droppedNotice(page)).toHaveCount(0);

  await show(page, "auto-card.pdf");
  await expect(droppedNotice(page)).toContainText(readerChanged);
  await droppedNotice(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(findingRows(page)).toHaveCount(1);
  await expect(droppedNotice(page)).toHaveCount(0);
  await saved(page);

  await page.reload();
  await show(page, "auto-pages.pdf");
  await expect(marksPanel(page)).toBeVisible();
  await expect(droppedNotice(page)).toHaveCount(0);
  await show(page, "auto-card.pdf");
  await expect(findingRows(page)).toHaveCount(1);
  await expect(droppedNotice(page)).toHaveCount(0);
});

test("a reader change keeps no finding whose ticks can't be read: the review is dropped with its notice, and marks nothing", async ({ page }) => {
  await reviewWithOneUntick(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  await goHome(page);
  await writeStored(page, await findingsFile(page, firstProject, document, "state"), "{ damaged");
  await storeUnderOlderReader(page, firstProject);
  await openProject(page, firstProject);
  await show(page, "auto-pages.pdf");
  await expect(droppedNotice(page)).toContainText(readerChanged);
  await expect(marks(page)).toHaveCount(0);
});

test("a project renamed after a reader change whose older text can't be read still shows the notice when its document is opened, and no run has started", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  await storeUnderOlderReader(page, firstProject);
  await damageOlderText(page, firstProject, document);

  await rowAction(page, firstProject, "Rename");
  await page.getByRole("textbox", { name: "Project name" }).fill("Statements");
  await page.getByRole("textbox", { name: "Project name" }).press("Enter");
  await openProject(page, "Statements");

  await expect(droppedNotice(page)).toContainText(readerChanged);
  await expect(findingsPanel(page)).toHaveCount(0);
  expect(await storedText(page, await findingsFile(page, "Statements", document, "run"))).toBeUndefined();
  expect(field(await storedJson(page, await findingsFile(page, "Statements", document, "state")), "kind")).toBe("dropped");

  await droppedNotice(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(droppedNotice(page)).toHaveCount(0);
  await expect(marksPanel(page).getByRole("heading", { name: "Marks" })).toBeFocused();
  await saved(page);
  expect(await storedText(page, await findingsFile(page, "Statements", document, "state"))).toBeUndefined();
});

test("a duplicate of a project with an open findings review shows the same findings and unticks", async ({ page }) => {
  await reviewWithOneUntick(page);
  await goHome(page);
  await rowAction(page, firstProject, "Duplicate");
  await openProject(page, `${firstProject} (copy)`);

  await sameReviewWithOneUntick(page);
});

test("a stored hit whose text no longer reads at its place drops the findings review with the text-changed notice", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  const hitsFile = await findingsFile(page, firstProject, document, "hits");
  const stored = (await storedText(page, hitsFile)) ?? "";
  expect(stored).toContain('"text":"4111 1111 1111 1111"');
  await writeStored(page, hitsFile, stored.replace('"text":"4111 1111 1111 1111"', '"text":"4111 1111 1111 1119"'));

  await openProject(page, firstProject);
  await expect(droppedNotice(page)).toContainText(textChanged);
  await expect(findingsPanel(page)).toHaveCount(0);
  await saved(page);
  expect(await storedText(page, hitsFile)).toBeUndefined();
  expect(await storedJson(page, await findingsFile(page, firstProject, document, "state"))).toMatchObject({ kind: "dropped", reason: "text-changed" });

  await droppedNotice(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(findingRows(page)).toHaveCount(1);
});

test("a stored hits file that is not JSON is left alone, and the document has no findings review", async ({ page }) => {
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
  await runAuto(page, 1);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  await goHome(page);
  const hitsFile = await findingsFile(page, firstProject, document, "hits");
  await writeStored(page, hitsFile, "not JSON");

  await openProject(page, firstProject);
  await expect(marksPanel(page)).toBeVisible();
  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(droppedNotice(page)).toHaveCount(0);
  await saved(page);
  expect(await storedText(page, hitsFile)).toBe("not JSON");
});

test("a confirm whose save fails deletes nothing: after a reload the findings review is back with its unticks", async ({ page }) => {
  await reviewWithOneUntick(page);
  const document = await documentId(page, firstProject, "auto-pages.pdf");
  await failWrites(page);
  await findingsPanel(page).getByRole("button", { name: "Accept" }).click();
  await page.getByRole("dialog", { name: "Accept 2 findings?" }).getByRole("button", { name: "Accept" }).click();

  await expect(page.getByRole("alert")).toContainText("Your latest changes could not be saved.");
  expect(await storedText(page, await findingsFile(page, firstProject, document, "hits"))).toBeDefined();

  await page.reload();
  await sameReviewWithOneUntick(page);
  await expect(marks(page)).toHaveCount(0);
});
