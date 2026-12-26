// "More places" (docs/designs/phased-workbench.md, slice 4): a finding's row lists every place its
// value stands, those Auto found and "9 more places", each with a tick; an approval hides what is
// ticked and lists the rest as left visible; the ticks survive an app update. Every file is judged by the
// outside checker: the hidden places are gone, and every other letter is where it was.
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  approve,
  approveAndDownload,
  approveButton,
  asks,
  asTodaysBuild,
  currentStep,
  documentId,
  firstProject,
  fixturePath,
  letterB,
  marks,
  markText,
  messageWith,
  newVersion,
  openPdf,
  projectFolder,
  proposalGate,
  RECORD,
  removeMark,
  saved,
  show,
  storedJson,
  storedText,
  storeUnderOlderReader,
  writeStored,
  valuesPanel,
  review,
} from "./app";
import { chooseProfile, nothingNewText, field, findingRows, findingsFile, openWithModel, runButton, section, settle, throughSurface } from "./auto";
import type { FakeModelHit, FakeModelPlan } from "./fakes";
import { judge, regionOf, type Region } from "./oracle";
import { wordPlaces } from "./places";

const lease = fixturePath("fixtures/will-lease.pdf");
const note = fixturePath("fixtures/will-note.pdf");
const mergeNames = fixturePath("fixtures/merge-names.pdf");

const person = (text: string): FakeModelHit => ({ text, identifier: "person", label: "person", strong: true });
/** What the fake model finds in will-lease.pdf: the person "Will" at both places, and none of the 9 places of the word. */
const willHits = { 0: [person("Will")], 2: [person("Will")] };

/** The finding whose value is `text`. */
const finding = (page: Page, text: string): Locator => valuesPanel(page).locator(`[data-text="${text}"]`);
const rowBox = (page: Page, text: string): Locator => finding(page, text).getByRole("checkbox").first();
/** "9 not found by Auto" of a finding, its box. */
const moreBox = (page: Page, text: string, count: number): Locator => finding(page, text).getByRole("checkbox", { name: `${count} not found by Auto, places of ${text}` });
const listButton = (page: Page, text: string): Locator => finding(page, text).getByRole("button", { name: `places of ${text}` });
const inList = (page: Page, text: string): Locator => finding(page, text).getByRole("list", { name: `Places of ${text}` }).getByRole("listitem");
/** The row of the Marks panel that lists `value`. */
const row = (page: Page, value: string): Locator => marks(page).filter({ has: page.getByRole("link", { name: value, exact: true }) });
const undoButton = (page: Page): Locator => page.getByRole("banner").getByRole("button", { name: "Undo", exact: true });
/** The findings' places drawn on the page, the ticked ones or the unticked. */
const drawn = (page: Page, ticked: boolean, pageNumber: number): Locator => page.locator(`#page-${pageNumber} [${ticked ? "data-finding" : "data-unticked"}]`);

/** Opens `files` with a model that finds `hits`, and runs Auto on the last of them, which stays in front. */
async function runOn(page: Page, files: readonly [string, ...string[]], plan: Omit<FakeModelPlan, "specId">): Promise<Awaited<ReturnType<typeof openWithModel>>> {
  const model = await openWithModel(page, plan);
  await openPdf(page, ...files);
  await chooseProfile(page, []);
  return model;
}

/** Checks that `output`, made from `input`, lost the letters at `gone` and no others. */
async function lostOnly(input: string, output: string, gone: readonly Region[]): Promise<void> {
  await judge(input, output, [{ check: "glyphs-absent", regions: gone }, { check: "positions", words: [], exceptions: gone }, { check: "metadata" }]);
}
const at = (input: string, text: string): Region[] => wordPlaces(input, text).map(({ page, box }) => regionOf(box, page));

/** The stored record of the first project's document `file`. */
async function storedDocument(page: Page, file: string): Promise<unknown> {
  await saved(page);
  const documents = field(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/${RECORD}`), "documents");
  return Array.isArray(documents) ? documents.find((document) => field(document, "file") === file) : undefined;
}

test("CUJ 3: with 9 more places unticked, the 2 found are hidden and the 9 are not, in this version, in the next and after an app update", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  await runButton(page).click();
  await expect(finding(page, "Will")).toContainText("· 11 places");
  await expect(moreBox(page, "Will", 9)).toBeChecked();
  await expect(drawn(page, true, 1)).toHaveCount(4);

  await moreBox(page, "Will", 9).uncheck();
  await expect(rowBox(page, "Will")).toHaveJSProperty("indeterminate", true);
  await expect(drawn(page, true, 1)).toHaveCount(1);
  await expect(drawn(page, false, 1)).toHaveCount(3);
  const hidden = at(lease, "Will");
  await lostOnly(lease, await approveAndDownload(page), hidden);
  await expect(row(page, "Will")).toContainText("2 of 11 places");

  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "will-lease.pdf");
  await newVersion(page);
  // A second run offers nothing of a value whose every place is listed.
  await runButton(page).click();
  await expect(messageWith(page, nothingNewText)).toBeVisible();
  await expect(findingRows(page)).toHaveCount(0);
  await expect(row(page, "Will")).toContainText("2 of 11 places");
  await lostOnly(lease, await approveAndDownload(page), hidden);
});

test("every place an approval hides was listed: the list has each with the words around it, one is unticked alone, and the arrows go through them all", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  await runButton(page).click();
  await listButton(page, "Will").click();
  await expect(inList(page, "Will")).toHaveCount(11);
  await expect(inList(page, "Will").nth(1)).toContainText("The tenant will pay rent");
  await inList(page, "Will").nth(1).getByRole("checkbox").uncheck();
  await expect(moreBox(page, "Will", 9)).toHaveJSProperty("indeterminate", true);
  await expect(drawn(page, false, 1)).toHaveCount(1);
  // It keeps its line, and the arrows count every place.
  await expect(inList(page, "Will").nth(1)).toContainText("The tenant will pay rent");
  await finding(page, "Will").getByRole("button", { name: "Previous place of Will" }).click();
  await expect(finding(page, "Will")).toContainText("11 / 11");
  await expect(page.locator("#page-3")).toBeInViewport();

  await lostOnly(lease, await approveAndDownload(page), [...at(lease, "Will"), ...at(lease, "will").slice(1)]);
  await expect(row(page, "Will")).toContainText("10 of 11 places");
});

test("the row's box and the box for all set every place and clear single unticks; each is one step of undo", async ({ page }) => {
  await runOn(page, [lease], { hits: { 0: [person("Will")], 2: [person("Will"), person("Dana Whitlock")] } });
  await runButton(page).click();
  const all = valuesPanel(page).getByRole("checkbox", { name: "Hide every value" });
  await listButton(page, "Will").click();
  await inList(page, "Will").first().getByRole("checkbox").uncheck();
  await expect(finding(page, "Will")).toContainText("10 of 11 places");
  await expect(all).toHaveJSProperty("indeterminate", true);
  await rowBox(page, "Will").check();
  await expect(inList(page, "Will").getByRole("checkbox", { checked: true })).toHaveCount(11);
  await undoButton(page).click();
  await expect(inList(page, "Will").getByRole("checkbox", { checked: true })).toHaveCount(10);
  await undoButton(page).click();
  await expect(inList(page, "Will").getByRole("checkbox", { checked: true })).toHaveCount(11);

  await moreBox(page, "Will", 9).uncheck();
  await all.check();
  await expect(moreBox(page, "Will", 9)).toBeChecked();
  await all.uncheck();
  await expect(inList(page, "Will").getByRole("checkbox", { checked: true })).toHaveCount(0);
  await undoButton(page).click();
  await undoButton(page).click();
  // The nine come unticked again, as one step; the undo before it brings back every tick.
  await expect(moreBox(page, "Will", 9)).not.toBeChecked();
  await undoButton(page).click();
  await expect(moreBox(page, "Will", 9)).toBeChecked();
});

test("a place unticked among the 9 stays unticked once the model finds it on a later page, also after a reload", async ({ page }) => {
  const model = await runOn(page, [lease], { hits: { 0: [person("Will")], 1: [person("will")], 2: [person("Will")] }, pages: { 1: "hold" } });
  await runButton(page).click();
  await expect(moreBox(page, "Will", 10)).toBeChecked();
  await moreBox(page, "Will", 10).uncheck();
  await model.release();
  await expect(finding(page, "Will")).toContainText("1 of 11 places");
  await expect(runButton(page)).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(finding(page, "Will")).toContainText("1 of 11 places");
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will").slice(0, 1));
});

test("a hand mark over the found place leaves the row with its other places, which an approval hides", async ({ page }) => {
  await runOn(page, [lease], { hits: { 2: [person("Whitlock")] } });
  await runButton(page).click();
  await expect(moreBox(page, "Whitlock", 1)).toBeChecked();
  const [dana] = wordPlaces(lease, "Dana Whitlock");
  if (dana === undefined) throw new Error("No Dana Whitlock");
  await markText(page, dana.page, dana.box, "Person");
  await expect(finding(page, "Whitlock")).toContainText("1 place");
  await expect(rowBox(page, "Whitlock")).toBeChecked();
  await lostOnly(lease, await approveAndDownload(page), [...at(lease, "Dana Whitlock"), ...at(lease, "Whitlock")]);
});

test("a place unticked and then covered by a hand mark comes back unticked once the mark goes, whatever was ticked meanwhile", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  await runButton(page).click();
  await listButton(page, "Will").click();
  await inList(page, "Will").first().getByRole("checkbox").uncheck();
  // A mark over the found place and the words before it, so its value is another.
  const [will] = wordPlaces(lease, "Ask Will");
  if (will === undefined) throw new Error("No Ask Will");
  await markText(page, will.page, will.box, "Person");
  await expect(finding(page, "Will")).toContainText("· 10 places");
  await moreBox(page, "Will", 9).uncheck();
  await moreBox(page, "Will", 9).check();
  await removeMark(row(page, "Ask Will"), /^Remove Ask Will/);
  await expect(finding(page, "Will")).toContainText("10 of 11 places");
  await lostOnly(lease, await approveAndDownload(page), [...at(lease, "Will").slice(1), ...at(lease, "will")]);
});

test("a merge that takes in a value's found place leaves its other places a row; unticked, the merge settles as its parts", async ({ page }) => {
  await runOn(page, [mergeNames], { hits: { 0: [person("Shams"), person("Hasan Rizvi")] } });
  await runButton(page).click();
  await finding(page, "Shams").getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await finding(page, "Hasan Rizvi").getByRole("link").click({ modifiers: ["ControlOrMeta"] });
  await valuesPanel(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(finding(page, "Shams Hasan Rizvi")).toBeVisible();
  // "Shams" stands on pages 2 and 3 too, "Hasan Rizvi" as well, once inside the whole name, whose row has that place while it is ticked.
  await expect(finding(page, "Shams")).toContainText("1 place");
  await rowBox(page, "Shams Hasan Rizvi").uncheck();
  await expect(finding(page, "Shams")).toContainText("2 places");
  const [, ...shams] = at(mergeNames, "Shams");
  const [, ...hasan] = at(mergeNames, "Hasan Rizvi");
  // With the card number the patterns found, on page 4.
  await lostOnly(mergeNames, await approveAndDownload(page), [...shams, ...hasan, ...at(mergeNames, "4111 1111 1111 1111")]);
  await expect(row(page, "Shams")).toContainText("2 of 3 places");
  // The next run finds the parts again, and offers neither.
  await newVersion(page);
  await runButton(page).click();
  await expect(messageWith(page, nothingNewText)).toBeVisible();
  await expect(findingRows(page)).toHaveCount(0);
});

test("a value shortened by its edge gets the other places of the shorter text", async ({ page }) => {
  await runOn(page, [lease], { hits: { 2: [person("Dana Whitlock")] } });
  await runButton(page).click();
  await expect(finding(page, "Dana Whitlock")).toContainText("1 place");
  await finding(page, "Dana Whitlock").getByRole("link").click();
  await expect(page.getByRole("slider", { name: /^Start/ })).toBeFocused();
  for (let letter = 0; letter < "Dana".length; letter++) await page.keyboard.press("ArrowRight");
  await expect(moreBox(page, "Dana Whitlock", 1)).toBeChecked();
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Whitlock"));
});

/** What the selected finding hides at each place on `pageNumber`, as its start handles tell a screen reader. */
const edgesOn = (page: Page, pageNumber: number): Promise<(string | null)[]> =>
  page.locator(`#page-${pageNumber}`).getByRole("slider", { name: /^Start of the finding/ }).evaluateAll((handles) => handles.map((each) => each.getAttribute("aria-valuetext")));

test("a place Auto did not find has edge handles that move the others too, and an edge taken too far at one place leaves the others hidden", async ({ page }) => {
  await runOn(page, [mergeNames], { hits: { 0: [person("Shams")] } });
  await runButton(page).click();
  await expect(finding(page, "Shams")).toContainText("3 places");
  await finding(page, "Shams").getByRole("link").click();
  await finding(page, "Shams").getByRole("button", { name: "Next place of Shams" }).click();
  await page.locator("#page-2").getByRole("slider", { name: /^End of the finding, place 2 of 3/ }).focus();
  for (const _ of "HasanRizvi") await page.keyboard.press("ArrowRight");
  await expect.poll(() => edgesOn(page, 1)).toEqual(["Shams Hasan Rizvi"]);
  await expect(finding(page, "Shams")).toContainText("Edges moved in 2 of 3 places");

  // On page 1 the end goes on over ", of", which stands nowhere else.
  await page.locator("#page-1").getByRole("slider", { name: /^End/ }).focus();
  for (const _ of ",of") await page.keyboard.press("ArrowRight");
  await expect.poll(() => edgesOn(page, 1)).toEqual(["Shams Hasan Rizvi, of"]);
  await expect(finding(page, "Shams")).toContainText("3 places");
  await expect(drawn(page, true, 2)).not.toHaveCount(0);
  await expect(drawn(page, true, 3)).toHaveCount(1);
  const onTwo = at(mergeNames, "Hasan Rizvi")[1];
  if (onTwo === undefined) throw new Error("No second Hasan Rizvi");
  // With the card number the patterns found, on page 4.
  await lostOnly(mergeNames, await approveAndDownload(page), [...at(mergeNames, "Shams Hasan Rizvi, of"), ...at(mergeNames, "Shams"), onTwo, ...at(mergeNames, "4111 1111 1111 1111")]);
});

test("a value inside a longer one of its type is listed only at its other places, until the longer one is unticked; untick all takes both", async ({ page }) => {
  await runOn(page, [mergeNames], { hits: { 0: [person("Shams Hasan Rizvi")], 2: [person("Shams")] } });
  await runButton(page).click();
  await expect(finding(page, "Shams Hasan Rizvi")).toContainText("2 places");
  await expect(finding(page, "Shams")).toContainText("1 place");
  await rowBox(page, "Shams Hasan Rizvi").uncheck();
  await expect(finding(page, "Shams")).toContainText("3 places");
  await rowBox(page, "Shams Hasan Rizvi").check();
  await expect(finding(page, "Shams")).toContainText("1 place");
  await valuesPanel(page).getByRole("checkbox", { name: "Hide every value" }).uncheck();
  await expect(finding(page, "Shams")).toContainText("3 places, left visible");
});

test("two rows that a moved edge made one value show one tick at the place they share, and a tick in either takes it back", async ({ page }) => {
  await runOn(page, [lease], { hits: { 2: [person("Dana Whitlock"), person("Whitlock")] } });
  await runButton(page).click();
  await finding(page, "Dana Whitlock").getByRole("link").click();
  await expect(page.getByRole("slider", { name: /^Start/ })).toBeFocused();
  for (let letter = 0; letter < "Dana".length; letter++) await page.keyboard.press("ArrowRight");
  await expect(finding(page, "Dana Whitlock")).toContainText("Edges moved");
  // The shortened row holds the value's other place too.
  await expect(moreBox(page, "Dana Whitlock", 1)).toBeChecked();
  await rowBox(page, "Whitlock").uncheck();
  await expect(rowBox(page, "Dana Whitlock")).toHaveJSProperty("indeterminate", true);
  await rowBox(page, "Dana Whitlock").click();
  await expect(rowBox(page, "Whitlock")).toBeChecked();
  await expect(rowBox(page, "Dana Whitlock")).toHaveJSProperty("indeterminate", false);
  await undoButton(page).click();
  await expect(rowBox(page, "Whitlock")).not.toBeChecked();
  await expect(rowBox(page, "Dana Whitlock")).toHaveJSProperty("indeterminate", true);
});

test("unticking a found value does not answer the gate: it still asks, also after a second run, which starts the value unticked", async ({ page }) => {
  await runOn(page, [lease, note], { hits: willHits });
  await show(page, "will-note.pdf");
  const [will] = wordPlaces(note, "Will");
  if (will === undefined) throw new Error("No Will");
  await markText(page, 1, will.box, "Person");
  await approve(page, asks());
  await review(page, "will-lease.pdf");
  await expect(proposalGate(page)).toContainText("11 places");
  await runButton(page).click();
  // Ticked, the finding answers at every place it hides.
  await expect(approveButton(page)).toBeEnabled();
  await rowBox(page, "Will").uncheck();
  await expect(approveButton(page)).toBeDisabled();
  await expect(approveButton(page)).toHaveAccessibleDescription("Check the hidden values first");
  await expect(proposalGate(page)).toContainText("11 places");

  await runButton(page).click();
  await expect(async () => {
    // Both stages of both runs.
    expect(await storedDocument(page, "will-lease.pdf")).toMatchObject({ visible: [], rejected: ["will"], draft: { runs: [{}, {}, {}, {}] } });
  }).toPass();
  await expect(proposalGate(page)).toContainText("11 places");
  await expect(row(page, "Will")).toHaveCount(0);
  await expect(rowBox(page, "Will")).not.toBeChecked();
  await expect(moreBox(page, "Will", 9)).not.toBeChecked();
  // With one of its places ticked, an approval would hide the others: those are left visible.
  await listButton(page, "Will").click();
  await inList(page, "Will").first().getByRole("checkbox").check();
  await expect(proposalGate(page)).toHaveCount(0);
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will").slice(0, 1));
});

test("once a run is over undo reaches the steps before it; a second run with nothing ticked lists the values as left visible, and ends undo", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  const [dana] = wordPlaces(lease, "Dana Whitlock");
  if (dana === undefined) throw new Error("No Dana Whitlock");
  await markText(page, dana.page, dana.box, "Person");
  await runButton(page).click();
  await rowBox(page, "Will").uncheck();
  await expect(rowBox(page, "Will")).not.toBeChecked();
  await undoButton(page).click();
  await expect(rowBox(page, "Will")).toBeChecked();
  await expect(rowBox(page, "Will")).toHaveJSProperty("indeterminate", false);
  await undoButton(page).click();
  await expect(row(page, "Dana Whitlock")).toHaveCount(0);
  await page.getByRole("banner").getByRole("button", { name: "Redo", exact: true }).click();
  await expect(row(page, "Dana Whitlock")).toContainText("1 place");
  await rowBox(page, "Will").uncheck();

  await settle(page);
  await expect(row(page, "Will")).toContainText("11 places, left visible");
  await expect(row(page, "Dana Whitlock")).toContainText("1 place");
  expect(await storedDocument(page, "will-lease.pdf")).toMatchObject({ rejected: [] });
  await expect(undoButton(page)).toBeDisabled();
  // Nothing was ticked, and the one mark by hand is all that goes.
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Dana Whitlock"));
});

test("on the page, a tick on an unticked place takes it back alone, and a cross unticks every place of the value", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  await runButton(page).click();
  await moreBox(page, "Will", 9).uncheck();
  const tick = page.locator("#page-1").getByRole("button", { name: "Tick Will", exact: true });
  await expect(tick).toHaveCount(3);
  await drawn(page, false, 1).first().click(throughSurface);
  await expect(finding(page, "Will")).toContainText("2 / 11");
  await tick.first().click(throughSurface);
  await expect(drawn(page, false, 1)).toHaveCount(2);
  await page.locator("#page-1").getByRole("button", { name: "Untick Will", exact: true }).first().click(throughSurface);
  await expect(drawn(page, true, 1)).toHaveCount(0);
  await expect(rowBox(page, "Will")).not.toBeChecked();
  await expect(rowBox(page, "Will")).toHaveJSProperty("indeterminate", false);
});

/** What an update finds: the older reader's text and findings with `was` read as `now`, which this build's text does not hold. */
async function readOtherwise(page: Page, was: string, now: string): Promise<void> {
  const document = await documentId(page, firstProject, "will-lease.pdf");
  const hits = await findingsFile(page, document, "model.hits");
  await writeStored(page, hits, (await storedText(page, hits))?.replaceAll(was, now) ?? "");
  const text = hits.replace(/findings-4\/.*$/, `text/${document}.json`);
  const stored: unknown = await storedJson(page, text);
  const letters = [...was].map((_, index) => index).filter((index) => was[index] !== now[index]);
  const pages = field(stored, "pages");
  for (const each of Array.isArray(pages) ? pages : []) {
    const chars: unknown = field(each, "chars");
    if (!Array.isArray(chars)) throw new Error("No characters");
    for (let start = 0; start + was.length <= chars.length; start++) {
      if (chars.slice(start, start + was.length).join("") !== was) continue;
      for (const index of letters) chars[start + index] = now[index];
    }
  }
  await writeStored(page, text, JSON.stringify(stored));
}

test("CUJ 8: an update keeps the findings with their ticks; one that no longer matches the page is lost, and holds Approve off until it is unticked", async ({ page }) => {
  await runOn(page, [lease], { hits: { 0: [person("Will"), person("Flat 2")], 2: [person("Will"), person("Dana Whitlock"), person("Hasan Rizvi")] } });
  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(4);
  await moreBox(page, "Will", 9).uncheck();
  await rowBox(page, "Hasan Rizvi").uncheck();
  await saved(page);
  await readOtherwise(page, "Dana Whitlock", "Dena Whitlock");
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "will-lease.pdf");

  await expect(findingRows(page)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Notifications" })).not.toContainText("dropped");
  await expect(row(page, "Will")).toContainText("2 of 11 places");
  await expect(row(page, "Flat 2")).toContainText("1 place");
  await expect(row(page, "Hasan Rizvi")).toContainText("2 places, left visible");
  await expect(row(page, "Dena Whitlock")).toContainText("Mark again");
  await expect(approveButton(page)).toHaveAccessibleDescription("A place no longer matches the page.");
  await row(page, "Dena Whitlock").getByRole("checkbox", { name: /^Hide Dena Whitlock/ }).uncheck();
  await lostOnly(lease, await approveAndDownload(page), [...at(lease, "Will"), ...at(lease, "Flat 2")]);
});

test("an update that cut the model stage off keeps the pages it read, and says which it did not", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits, pages: { 2: "hold" } });
  await runButton(page).click();
  await expect(moreBox(page, "Will", 10)).toBeChecked();
  await expect(section(page, "Model")).toContainText("reading page 3 of 3");
  await saved(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "will-lease.pdf");
  await expect(page.getByRole("list", { name: "Notifications" })).toContainText("The model did not read page 3.");
  await expect(row(page, "Will")).toContainText("11 places");
  await lostOnly(lease, await approveAndDownload(page), [...at(lease, "Will"), ...at(lease, "will")]);
});

test("an update leaves an approved document as it is, and settles no findings left behind by a tab that closed after its approval", async ({ page }) => {
  await runOn(page, [lease], { hits: willHits });
  await runButton(page).click();
  await expect(moreBox(page, "Will", 9)).toBeChecked();
  await saved(page);
  const document = await documentId(page, firstProject, "will-lease.pdf");
  const files = await Promise.all(["model.hits", "model.state"].map((file) => findingsFile(page, document, file)));
  const before = await Promise.all(files.map((file) => storedText(page, file)));
  // The files left behind are those from before this untick, so opening them would hide the value.
  await rowBox(page, "Will").uncheck();
  await approve(page, /Nothing is hidden\./);
  await saved(page);
  for (const [index, file] of files.entries()) await writeStored(page, file, before[index] ?? "");
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "will-lease.pdf");
  await expect(currentStep(page)).toContainText("Approved");
  await expect(row(page, "Will")).toContainText("11 places, left visible");
  await expect(findingRows(page)).toHaveCount(0);
  for (const file of files) expect(await storedText(page, file)).toBeUndefined();
  await lostOnly(lease, await approveAndDownload(page), []);
});

test("a project of format 3 from another reader has its findings settled too, in a first draft", async ({ page }) => {
  await runOn(page, [letterB, lease], { hits: willHits });
  await show(page, "will-lease.pdf");
  await runButton(page).click();
  await moreBox(page, "Will", 9).uncheck();
  await asTodaysBuild(page);
  await storeUnderOlderReader(page, firstProject);
  await page.reload();
  await show(page, "will-lease.pdf");
  await expect(row(page, "Will")).toContainText("2 of 11 places");
  expect(field(await storedDocument(page, "will-lease.pdf"), "draft")).toBeDefined();
  expect(field(await storedDocument(page, "letter-b.pdf"), "draft")).toBeUndefined();
  await lostOnly(lease, await approveAndDownload(page), at(lease, "Will"));
});
