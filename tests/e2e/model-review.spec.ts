// One review for a run (docs/designs/model-stage.md, appendix C; CUJ 9): one findings panel with a
// section per stage, "Patterns" then "Model", each under a header that says where its stage is.
// The pattern rows appear when their stage ends and the model rows as each page is read, and rows
// of both can be worked on while the model reads. One Accept and one Close, which wait for the end
// of the run, act on both sections, and one Accept makes the marks two Accepts made. A value both
// stages find is the pattern stage's alone; a model row says "strong match" when it is, and its
// type can be changed. The model worker is a fake (fakes.ts, fakeModel).
import { expect, type Page } from "@playwright/test";
import { keyOf } from "../../engine/model/match";
import { documentId, firstProject, fixturePath, notifications, oneWordPdf, openPdf, projectFile, saved, storedText } from "./app";
import {
  accept,
  chooseProfile,
  endEmptyReview,
  everythingMarked,
  field,
  findingRows,
  findingsFile,
  findingsPanel,
  marksStored,
  openWithModel,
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
import type { FakeModelHit } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");
const pagesPdf = fixturePath("fixtures/auto-pages.pdf");

// auto-card.pdf's card number, which the pattern stage finds, after "Card number " (tests/oracle/make_fixtures.py).
const card = "4111 1111 1111 1111";
const reference: FakeModelHit = { text: "Reference", identifier: "person", label: "last_name" };
// auto-pages.pdf's third page says "Statement page 3".
const pageThree: FakeModelHit = { text: "page 3", identifier: "person", label: "last_name" };

const waits = "Auto is still running. Wait for it to finish, or press Stop.";

const acceptButton = (page: Page) => findingsPanel(page).getByRole("button", { name: "Accept", exact: true });
const closeButton = (page: Page) => findingsPanel(page).getByRole("button", { name: "Close", exact: true });

/** Opens `file` in a new project with a profile of no country or industry. */
async function openWithProfile(page: Page, file: string): Promise<void> {
  await openPdf(page, file);
  await chooseProfile(page, []);
}

/** The first document's field `name`, as last saved. */
async function storedOfFirst(page: Page, name: string): Promise<unknown> {
  await saved(page);
  const documents = field(await projectFile(page, firstProject), "documents");
  return Array.isArray(documents) ? field(documents[0], name) : undefined;
}

/** The first document's stored marks: each one's id, type and text. */
async function marksOfFirst(page: Page): Promise<unknown[]> {
  const marks = await storedOfFirst(page, "marks");
  return Array.isArray(marks) ? marks.map((mark) => [field(mark, "id"), field(mark, "type"), field(field(mark, "target"), "text")]) : [];
}

test("while the model reads, the pattern rows can be worked on and the model rows are added as each page is read, in the order of the document; Accept and Close wait and say why; after the run one Accept marks the ticked rows of both sections", async ({ page }) => {
  // The strong match on page 3 comes after the row of page 1, which is no strong match.
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [{ ...statement, strong: false }], 2: [{ ...pageThree, strong: true }] } });
  await openWithProfile(page, pagesPdf);
  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · 3");
  // Under their types, Person before Company (docs/designs/panels-and-page.md, section 1); within a type, in the order of the document.
  await expect(sectionRows(page, "Model")).toHaveText([/page 3/, /Statement/]);
  await expect(findingsPanel(page)).toContainText("5 so far");
  for (const button of [acceptButton(page), closeButton(page)]) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(waits);
    await expect(button).toHaveAttribute("title", waits);
  }
  const firstCard = (await sectionRows(page, "Patterns").first().getAttribute("data-text")) ?? "";
  await sectionRows(page, "Patterns").first().getByRole("checkbox").uncheck();
  await sectionRows(page, "Model").filter({ hasText: "page 3" }).getByRole("checkbox").uncheck();
  await expect(sectionRows(page, "Model").filter({ hasText: "page 3" }).getByRole("checkbox")).not.toBeChecked();

  await model.release();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 2");
  await expect(findingsPanel(page)).toContainText("5 findings");
  await expect(acceptButton(page)).toBeEnabled();
  await expect(acceptButton(page)).toHaveAccessibleDescription("");
  await expect(acceptButton(page)).not.toHaveAttribute("title");
  await expect(sectionRows(page, "Patterns").first().getByRole("checkbox")).not.toBeChecked();
  await accept(page, 3);

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect.poll(() => marksStored(page)).toBe(3);
  expect(await storedOfFirst(page, "rejected")).toEqual([keyOf(firstCard), keyOf("page 3")]);
});

test("a later run offers the values unticked at the Accept again, unticked, in both sections; one ticked then is marked and no longer rejected", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 2");
  await sectionRows(page, "Patterns").getByRole("checkbox").uncheck();
  await sectionRows(page, "Model").filter({ hasText: "Reference" }).getByRole("checkbox").uncheck();
  await accept(page, 1);
  await expect.poll(() => marksStored(page)).toBe(1);
  expect(await storedOfFirst(page, "rejected")).toEqual([keyOf(card), keyOf("Reference")]);

  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(sectionRows(page, "Patterns")).toHaveText([new RegExp(card)]);
  await expect(sectionRows(page, "Model")).toHaveText([/Reference/]);
  await expect(findingRows(page).getByRole("checkbox")).toHaveCount(2);
  for (const tick of await findingRows(page).getByRole("checkbox").all()) await expect(tick).not.toBeChecked();
  await sectionRows(page, "Model").getByRole("checkbox").check();
  await accept(page, 1);

  await expect.poll(() => marksStored(page)).toBe(2);
  expect(await storedOfFirst(page, "rejected")).toEqual([keyOf(card)]);
});

test("one Accept makes the marks the two Accepts of each stage made: a model row that partly covers a pattern row is marked beside it, after it", async ({ page }) => {
  // "number 4111" starts before the card number and ends inside it: neither the same place nor inside, so the model stage keeps it.
  await openWithModel(page, { hits: { 0: [{ text: "number 4111", identifier: "person", label: "last_name" }] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(sectionRows(page, "Patterns")).toHaveText([new RegExp(card)]);
  await expect(sectionRows(page, "Model")).toHaveText([/number 4111/]);

  await accept(page, 2);

  // The pattern stage's Accept marked the card number first, as mark 1; the model stage's Accept then marked its row as mark 2.
  await expect.poll(() => marksOfFirst(page)).toEqual([
    [1, "payment-card", card],
    [2, "person", "number 4111"],
  ]);
  expect(await storedOfFirst(page, "rejected")).toEqual([]);
});

test("a value both stages find is the pattern stage's alone; a model row says “strong match” when it is, and nothing of the model otherwise", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: card, identifier: "payment-card", label: "card_number", strong: true }, statement, reference] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 2");

  expect(await sectionRows(page, "Patterns").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-text")))).toEqual([card]);
  const rows = sectionRows(page, "Model");
  expect(await rows.evaluateAll((all) => all.map((row) => [row.getAttribute("data-text"), row.getAttribute("data-identifier")]))).toEqual([
    ["Reference", "person"],
    ["Statement", "company"],
  ]);
  await expect(rows.filter({ hasText: "Statement" })).toContainText("strong match");
  await expect(findingsPanel(page)).not.toContainText("found by the model");
  await expect(rows.filter({ hasText: "Reference" })).not.toContainText(/strong match|model/);
  await expect(findingsPanel(page)).toContainText("3 findings");
});

test("a second run on a finished document opens an empty review with both sections, which says so once the model has read every page", async ({ page }) => {
  const model = await openWithModel(page, { pages: { 4: "hold" }, hits: { 0: [statement] } });
  await openWithProfile(page, pagesPdf);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await model.release();
  await accept(page, 4);
  await expect(findingsPanel(page)).toHaveCount(0);
  const said = await recordAnnouncements(page);

  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · 0");
  await expect(findingsPanel(page)).toContainText("0 so far");
  await expect(findingsPanel(page)).not.toContainText(everythingMarked);
  await model.release();

  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await expect(sectionHeaders(page)).toHaveText(["Patterns · 0", "Model · 0"]);
  await expect(notifications(page)).toHaveText("");
  // The region still says how the first run ended until the second starts.
  expect((await said()).slice(-2)).toEqual(["Auto is running on this document.", "Auto has finished. Everything Auto found is marked."]);
  await endEmptyReview(page, "Accept");
  expect(await marksStored(page)).toBe(4);
});

test("a model that finds only what the patterns found has no review of its own, also when marks cover all of it", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: card, identifier: "payment-card", label: "card_number", strong: true }] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(sectionHeaders(page)).toHaveText(["Patterns · 1", "Model · nothing found"]);
  await accept(page, 1);

  await runButton(page).click();

  await expect(sectionHeaders(page)).toHaveText(["Patterns · 0", "Model · nothing found"]);
  await expect(findingsPanel(page)).toContainText(everythingMarked);
  await saved(page);
  const document = await documentId(page, firstProject, "auto-card.pdf");
  expect(await storedText(page, await findingsFile(page, document, "model.hits"))).toBeUndefined();
  await endEmptyReview(page, "Close");
  await expect(notifications(page)).toHaveText("");
});

test("a model row's type can be changed in place of unticking it, and its type control says so", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [reference] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  const row = sectionRows(page, "Model").filter({ hasText: "Reference" });
  const pencil = row.getByRole("button", { name: "Change the type of Reference" });

  await expect(pencil).toHaveAccessibleDescription("If the type is wrong, change it here. Unticking the row leaves this value in the file.");
  await row.hover();
  await pencil.click();
  await page.getByRole("combobox", { name: "Type for Reference" }).fill("Company");
  await page.keyboard.press("Enter");

  await expect(row).toHaveAttribute("data-identifier", "company");
  await expect(row).toContainText("Chosen by user");
});

test("the box that ticks every row acts on both sections", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement, reference] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(3);
  const all = findingsPanel(page).getByRole("checkbox", { name: "All findings" });
  await expect(all).toBeChecked();

  await all.uncheck();

  for (const box of await findingRows(page).getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await sectionRows(page, "Model").first().getByRole("checkbox").check();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.click();
  for (const box of await findingRows(page).getByRole("checkbox").all()) await expect(box).toBeChecked();
});

test("Close ends both sections: nothing is marked, every stage's hits and state files go and its run file stays", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [statement] } });
  await openWithProfile(page, cardPdf);
  await runButton(page).click();
  await expect(section(page, "Model")).toContainText("Statement");
  const document = await documentId(page, firstProject, "auto-card.pdf");

  await closeButton(page).click();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByText("2 findings stay in the file.").waitFor();
  await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();

  await expect(findingsPanel(page)).toHaveCount(0);
  await saved(page);
  expect(await marksStored(page)).toBe(0);
  for (const file of ["hits", "state", "model.hits", "model.state"]) expect(await storedText(page, await findingsFile(page, document, file))).toBeUndefined();
  for (const file of ["run", "model.run"]) expect(await storedText(page, await findingsFile(page, document, file))).toBeDefined();
});

// What the message area says once the review has ended (owner, 11 December 2026, after testing
// pull request 131): a stage's line that it found nothing is not left there when the run offered
// findings, since the panel, while it showed, said it in that stage's header.
const nothingNew = "Auto mode found nothing new in this document.";
const nothingMore = "The model found nothing more.";
// one-word.pdf's name, which no pattern finds with a profile of no country or industry.
const janeRoe: FakeModelHit = { text: "Jane Roe", identifier: "person", label: "full_name", strong: true };

/** Whether the message area said `text` at any moment since `seen` began recording. */
const everSaid = async (seen: () => Promise<string[]>, text: string) => (await seen()).some((said) => said.includes(text));

for (const ending of ["Accept", "Close"] as const) {
  test(`when the patterns find nothing and the model finds something, “${nothingNew}” is not shown, during the run or after ${ending}`, async ({ page }) => {
    await openWithModel(page, { hits: { 0: [janeRoe] } });
    await openWithProfile(page, oneWordPdf);
    const seen = await recordNotifications(page);
    await runButton(page).click();
    await expect(sectionHeader(page, "Patterns")).toHaveText("Patterns · nothing found");
    await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");

    if (ending === "Accept") await accept(page, 1);
    else {
      await closeButton(page).click();
      await page.getByRole("dialog", { name: "Close without accepting?" }).getByRole("button", { name: "Close" }).click();
    }

    await expect(findingsPanel(page)).toHaveCount(0);
    await saved(page);
    expect(await everSaid(seen, nothingNew)).toBe(false);
    await expect(notifications(page)).not.toContainText(nothingNew);
  });
}

test(`when the patterns find nothing and the model finds something, “${nothingNew}” is not shown after a reload, nor after the Accept that follows it`, async ({ page }) => {
  await openWithModel(page, { hits: { 0: [janeRoe] } });
  await openWithProfile(page, oneWordPdf);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await saved(page);

  await page.reload();
  await expect(sectionRows(page, "Model")).toHaveText([/Jane Roe/]);
  const seen = await recordNotifications(page);
  await accept(page, 1);

  await expect(findingsPanel(page)).toHaveCount(0);
  await saved(page);
  expect(await everSaid(seen, nothingNew)).toBe(false);
  await expect(notifications(page)).not.toContainText(nothingNew);
});

// The mirror case is the planning session's reading of the owner's, not the owner's words (11 December 2026).
test(`when the patterns find something and the model finds nothing, “${nothingMore}” is not left in the message area after Accept`, async ({ page }) => {
  await openWithModel(page);
  await openWithProfile(page, cardPdf);
  const seen = await recordNotifications(page);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · nothing found");

  await accept(page, 1);

  await expect(findingsPanel(page)).toHaveCount(0);
  await saved(page);
  expect(await everSaid(seen, nothingMore)).toBe(false);
});

// One line when both find nothing: the owner's decision, 11 December 2026.
test("when neither stage finds anything, the message area says so in one line", async ({ page }) => {
  await openWithModel(page);
  await openWithProfile(page, oneWordPdf);

  await runButton(page).click();

  await expect(notifications(page).getByRole("listitem")).toHaveText([nothingNew]);
  await expect(findingsPanel(page)).toHaveCount(0);
});

test("the model's line about the pages it did not read stays in the message area after Accept", async ({ page }) => {
  await openWithModel(page, { pages: { 4: "hold" } });
  await openWithProfile(page, pagesPdf);
  await runButton(page).click();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · reading page 5 of 12");
  await stopButton(page).click();
  await expect(section(page, "Model")).toContainText("The model did not read pages 5 to 12.");

  await accept(page, 3);

  await expect(findingsPanel(page)).toHaveCount(0);
  await expect(notifications(page)).toContainText("The model did not read pages 5 to 12.");
});
