// The model's download (docs/designs/model-stage.md, CUJ 1, 14 and 17; Technical Plan, sections 11
// and 13; appendix D): the question and both answers, the button and its popover while the model
// downloads and after it failed, and what is stored. The real download worker fetches a fake
// model's pieces.
import { expect, type Page, type Route } from "@playwright/test";
import { firstProject, fixturePath, inAccount, openApp, openPdf, openSettings, showCleaned, showOriginal, standInForFolderPicker, storedNamesIn, storedText } from "./app";
import { chooseProfile, findingRows, findingsPanel, modelDownloaded, realModelStageEnded, runButton, storedModel } from "./auto";
import { test } from "./coverage";
import { fakeModelFiles, fillDiskForDownload, slowModelPieces, type FakeModel } from "./fakes";

const cardPdf = fixturePath("fixtures/auto-card.pdf");

const question = (page: Page) => page.getByRole("dialog", { name: "Download the model?" });
const failedButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Download failed", exact: true });
/** The download's popover, under the Auto button, named by its title. */
const popover = (page: Page, title: string) => page.getByRole("banner").getByRole("dialog", { name: title });
const progress = (page: Page) => popover(page, "Downloading the model");
const notDownloaded = (page: Page) => popover(page, "The model could not be downloaded.");
/** The visually hidden live region that tells a screen reader of the download. */
const said = (page: Page) => page.getByRole("banner").locator("p.sr-only[aria-live=polite]").filter({ hasText: /model/ });
const downloadingNow = "The model is downloading.";

/** Auto while the model downloads: enabled, as a press opens the popover, and saying so. */
async function showsDownloading(page: Page): Promise<void> {
  await expect(runButton(page)).toBeEnabled();
  await expect(runButton(page)).toHaveAccessibleDescription(downloadingNow);
}

/** Every piece's address, in the order listed. */
const addresses = (model: FakeModel) => model.files.files.flatMap(({ pieces }) => pieces.map(({ address }) => address));

/** The folder of each of `model`'s files under `models/`, by its whole-file hash. */
const fileFolders = (model: FakeModel) => model.files.files.map(({ marker }) => marker.split("/")[1] ?? "");

/** Opens a project of the card PDF with the patterns chosen, with what Auto runs left as the browser holds it. */
async function cardProject(page: Page): Promise<void> {
  await openApp(page, "/", { auto: "untouched" });
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);
}

/** Presses Auto and answers the download question with Download, which opens the download's popover. */
async function download(page: Page): Promise<void> {
  await runButton(page).click();
  await question(page).getByRole("button", { name: "Download", exact: true }).click();
  await expect(question(page)).toHaveCount(0);
}

/** Counts each call the page makes to ask the browser to keep the site's storage. */
async function countKeepStorage(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const persist = navigator.storage.persist.bind(navigator.storage);
    Reflect.set(globalThis, "keepStorageCalls", 0);
    navigator.storage.persist = () => {
      Reflect.set(globalThis, "keepStorageCalls", Number(Reflect.get(globalThis, "keepStorageCalls")) + 1);
      return persist();
    };
  });
  return () => page.evaluate(() => Number(Reflect.get(globalThis, "keepStorageCalls")));
}

test("the first press of Auto asks to download the model in two sentences, with its three answers in one row; Cancel runs nothing, and Run without the model sets Patterns only and runs the patterns", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  await cardProject(page);

  await runButton(page).click();
  await expect(question(page).getByRole("paragraph")).toHaveText(["Auto can find more with a model. It is a 665 MB download, kept in this browser."]);
  await expect(question(page).getByRole("button")).toHaveText(["Run without the model", "Cancel", "Download"]);
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  // One row: the same height, with Run without the model at the left end and the other two at the right.
  const [without, cancel, agree] = await Promise.all(["Run without the model", "Cancel", "Download"].map((name) => question(page).getByRole("button", { name, exact: true }).boundingBox()));
  const dialog = await question(page).boundingBox();
  expect(without?.y).toBe(cancel?.y);
  expect(cancel?.y).toBe(agree?.y);
  expect((without?.x ?? 0) - (dialog?.x ?? 0)).toBeLessThan(32);
  expect((dialog?.x ?? 0) + (dialog?.width ?? 0) - (agree?.x ?? 0) - (agree?.width ?? 0)).toBeLessThan(32);
  expect((cancel?.x ?? 0) - (without?.x ?? 0) - (without?.width ?? 0)).toBeGreaterThan(32);
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(findingsPanel(page)).toHaveCount(0);

  await runButton(page).click();
  await question(page).getByRole("button", { name: "Run without the model" }).click();

  await expect(question(page)).toHaveCount(0);
  await expect(findingRows(page)).toHaveCount(1);
  expect(JSON.parse((await storedText(page, ".redactorator/settings.json")) ?? "{}")).toMatchObject({ auto: "patterns" });
  expect(model.requested()).toEqual([]);
  expect(await storedNamesIn(page, "")).not.toContain("models");
});

test("Download keeps the site's storage and downloads in the background: its popover opens, hand marking goes on, and once stored Auto runs", async ({ page }) => {
  const keepStorageCalls = await countKeepStorage(page);
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  model.serve(0, 1, "held");
  await cardProject(page);
  const asked = await keepStorageCalls();

  await download(page);

  await expect(progress(page)).toBeVisible();
  await expect(runButton(page)).toBeFocused();
  await showsDownloading(page);
  expect(await keepStorageCalls()).toBe(asked + 1);
  await page.keyboard.press("Escape");
  await expect(progress(page)).toBeHidden();
  // Auto opens it again while the model downloads, also while the cleaned pages show, as it runs nothing.
  await runButton(page).click();
  await expect(progress(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await showCleaned(page);
  await runButton(page).click();
  await expect(progress(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await showOriginal(page);
  await expect(page.getByRole("button", { name: "Select text" })).toBeEnabled();
  await model.release();
  await modelDownloaded(page);
  await expect(runButton(page)).not.toHaveAccessibleDescription(downloadingNow);
  // Nothing ran on the document; the user presses Auto again.
  await expect(findingsPanel(page)).toHaveCount(0);
  expect(model.requested()).toEqual(addresses(model));
  const [first = "", second = ""] = fileFolders(model);
  expect(await storedNamesIn(page, "models")).toEqual([first, second, "agreed"].sort());
  expect(await storedNamesIn(page, `models/${first}`)).toEqual(["0", "1", "stored"]);
  expect(await storedNamesIn(page, `models/${second}`)).toEqual(["0", "stored"]);

  await runButton(page).click();
  await expect(findingRows(page)).toHaveCount(1);
  // The run has the model stage too, in the real model worker.
  await realModelStageEnded(page);
});

test("a piece with a wrong hash fails the download and is not stored; the popover says what is kept, and Download again fetches that piece again, and only it", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1_000_000, 1_000_000], [1_000_000]]);
  model.serve(0, 1, "wrong-byte");
  await cardProject(page);

  await download(page);

  // The popover, open since Download, turns to the failure.
  await expect(notDownloaded(page)).toBeVisible();
  await expect(failedButton(page)).toBeEnabled();
  await expect(said(page)).toHaveText("The model could not be downloaded.");
  const [first = ""] = fileFolders(model);
  expect(await storedNamesIn(page, `models/${first}`)).toEqual(["0"]);
  await page.keyboard.press("Escape");
  await expect(notDownloaded(page)).toBeHidden();
  await failedButton(page).click();
  await expect(notDownloaded(page).getByRole("paragraph")).toHaveText([
    "1 of 3 MB are kept; downloading again fetches the rest.",
    "To run Auto without the model, choose “Patterns only” in Settings.",
  ]);
  model.serve(0, 1, "whole");
  await notDownloaded(page).getByRole("button", { name: "Download again" }).press("Enter");

  await modelDownloaded(page);
  await expect(popover(page, "The model is ready.")).toBeVisible();
  // Download again went with the failure; focus is back on Auto.
  await expect(runButton(page)).toBeFocused();
  const [piece0 = "", piece1 = "", piece2 = ""] = addresses(model);
  expect(model.requested()).toEqual([piece0, piece1, piece1, piece2]);
});

test("a connection cut short fails the download; Download again fetches only the pieces not stored", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  model.serve(1, 0, "cut");
  await cardProject(page);

  await download(page);
  await expect(notDownloaded(page)).toBeVisible();
  model.serve(1, 0, "whole");
  await notDownloaded(page).getByRole("button", { name: "Download again" }).click();

  await modelDownloaded(page);
  const [piece0 = "", piece1 = "", piece2 = ""] = addresses(model);
  expect(model.requested()).toEqual([piece0, piece1, piece2, piece2]);
});

test("the popover shows the megabytes done of all, the speed and the time left, worked out again as the download goes; a screen reader hears each quarter once; when it ends it says the model is ready", async ({ page }) => {
  const start = Date.now();
  // Only the page's Date reads this clock: the speed and the time left are worked out from it.
  await page.clock.setFixedTime(start);
  const model = await fakeModelFiles(page, [[1_000_000, 2_000_000, 7_000_000]]);
  model.serve(0, 1, "held");
  model.serve(0, 2, "held");
  await cardProject(page);

  await download(page);

  await expect(said(page)).toHaveText("The model is downloading.");
  await expect(progress(page).getByRole("paragraph")).toHaveText("1 of 10 MB · Working out time left…");
  await expect(progress(page).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1 of 10 MB");
  // Still one reading after 15 seconds: no speed yet.
  await page.clock.setFixedTime(start + 15_000);
  await expect(progress(page).getByRole("paragraph")).toHaveText("1 of 10 MB · Working out time left…");
  // 2 MB more in 18 seconds: 111 KB a second, and 7 MB left; three tenths, so a quarter is said.
  await page.clock.setFixedTime(start + 18_000);
  await model.releaseHeld();
  await expect(progress(page).getByRole("paragraph")).toHaveText("3 of 10 MB · 111 KB/s · about 2 min left");
  // The line along Auto's bottom edge reaches three tenths of the way.
  await expect(runButton(page).locator("span.absolute")).toHaveAttribute("style", /width: 30%/);
  await expect(said(page)).toHaveText("A quarter of the model is downloaded.");
  // Nothing more arrives for 6 seconds: the speed falls, and the time left grows.
  await page.clock.setFixedTime(start + 24_000);
  await expect(progress(page).getByRole("paragraph")).toHaveText("3 of 10 MB · 83 KB/s · about 2 min left");

  await model.releaseHeld();
  await modelDownloaded(page);
  await expect(popover(page, "The model is ready.")).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});

test("a download that goes on from stored pieces counts only the bytes it fetches in its speed", async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  const model = await fakeModelFiles(page, [[1_000_000, 1_000_000, 1_000_000]]);
  model.serve(0, 1, "cut");
  await cardProject(page);
  await download(page);
  await expect(notDownloaded(page)).toContainText("1 of 3 MB are kept");
  model.serve(0, 1, "held");
  model.serve(0, 2, "held");

  await notDownloaded(page).getByRole("button", { name: "Download again" }).click();

  // The megabyte stored before is not a megabyte fetched now.
  await expect(progress(page).getByRole("paragraph")).toHaveText("1 of 3 MB · Working out time left…");
  await page.clock.setFixedTime(start + 10_000);
  await expect(progress(page).getByRole("paragraph")).toHaveText("1 of 3 MB · Working out time left…");
  await model.releaseHeld();
  await expect(progress(page).getByRole("paragraph")).toHaveText("2 of 3 MB · 100 KB/s · less than a minute left");
  await model.releaseHeld();
  await modelDownloaded(page);
});

test("with no document open, Auto opens the download's popover while the model downloads, and is disabled once it is stored", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1_000_000, 1_000_000]]);
  model.serve(0, 1, "held");
  await cardProject(page);
  await download(page);
  await page.keyboard.press("Escape");

  await page.getByRole("tablist", { name: "Open tabs" }).getByRole("button", { name: "Close auto-card.pdf" }).click();

  await showsDownloading(page);
  await runButton(page).click();
  await expect(progress(page).getByRole("paragraph")).toContainText("1 of 2 MB");
  await model.release();
  await expect(popover(page, "The model is ready.")).toBeVisible();
  await expect(runButton(page)).toBeDisabled();
});

test("with no document open, a failed download still opens its popover from Auto, until the settings no longer ask for the model", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1_000_000, 1_000_000]]);
  model.serve(0, 1, "cut");
  await cardProject(page);
  await download(page);
  await expect(notDownloaded(page)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tablist", { name: "Open tabs" }).getByRole("button", { name: "Close auto-card.pdf" }).click();

  await failedButton(page).click();
  await expect(notDownloaded(page).getByRole("button", { name: "Download again" })).toBeVisible();
  await page.keyboard.press("Escape");
  const settings = await openSettings(page, "Auto");
  await settings.getByRole("radio", { name: "Patterns only", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(runButton(page)).toBeDisabled();
});

test("over a slow connection the popover's megabytes move while a piece arrives, not only when it is stored", async ({ page }) => {
  await slowModelPieces(page, 4, 700);
  await fakeModelFiles(page, [[4_000_000]]);
  await cardProject(page);

  await download(page);

  await expect(progress(page).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "2 of 4 MB");
  await modelDownloaded(page);
});

test("a piece that receives nothing for the stall time fails the download, which then goes on from it", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  model.serve(0, 0, "stall");
  await cardProject(page);

  await download(page);

  await expect(failedButton(page)).toBeEnabled({ timeout: 10_000 });
  model.serve(0, 0, "whole");
  // Nothing was stored, so the popover says nothing is kept.
  await expect(notDownloaded(page)).not.toContainText("kept");
  await notDownloaded(page).getByRole("button", { name: "Download again" }).click();
  await modelDownloaded(page);
});

test("a download the disk has no room for says how much room the model needs", async ({ page }) => {
  await fillDiskForDownload(page);
  await fakeModelFiles(page, [[1000]]);
  await cardProject(page);

  await download(page);

  const full = popover(page, "There is not enough space to keep the model.");
  await expect(full).toContainText("It needs about 665 MB free. Free some space, then download again.");
  await expect(full).toContainText("To run Auto without the model, choose “Patterns only” in Settings.");
});

test("after a reload during the download, it goes on by itself from the first piece not stored", async ({ page }) => {
  const model = await fakeModelFiles(page, [[1000, 1000], [1000]]);
  model.serve(0, 1, "held");
  await cardProject(page);
  await download(page);
  await showsDownloading(page);
  const [piece0 = "", piece1 = "", piece2 = ""] = addresses(model);
  // The first piece is stored, and the second held.
  await expect.poll(() => model.requested()).toEqual([piece0, piece1]);

  model.serve(0, 1, "whole");
  await page.reload();

  await expect.poll(() => model.requested()).toEqual([piece0, piece1, piece1, piece2]);
  await expect(runButton(page)).toBeEnabled();
  await expect(question(page)).toHaveCount(0);
  // A download that starts by itself opens no popover.
  await expect(progress(page)).toHaveCount(0);
});

test("a new list of the model's files downloads without asking, and the older model's folder is deleted once the new one is stored", async ({ page }) => {
  const older = await fakeModelFiles(page, [[1000]], 1);
  const newer = await fakeModelFiles(page, [[1000], [1000]], 2);
  await storedModel(page, older);

  await cardProject(page);

  await expect.poll(() => storedNamesIn(page, "models")).toEqual([...fileFolders(newer), "agreed"].sort());
  expect(newer.requested()).toEqual(addresses(newer));
  expect(older.requested()).toEqual([]);
});

test("with Patterns only chosen, an agreed model that is not stored does not download by itself", async ({ page }) => {
  const older = await fakeModelFiles(page, [[1000]], 1);
  const newer = await fakeModelFiles(page, [[1000]], 2);
  await storedModel(page, older);
  await openApp(page);
  await openPdf(page, cardPdf);
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(findingRows(page)).toHaveCount(1);
  expect(newer.requested()).toEqual([]);
  expect(await storedNamesIn(page, "models")).toEqual([...fileFolders(older), "agreed"].sort());
});

test("while the app looks for the model, Auto is disabled and says so, as its description and its hover text, and not in the message area", async ({ page }) => {
  await fakeModelFiles(page, [[1000]]);
  // The list of pieces is held, so the download worker cannot answer whether the model is stored.
  const held: Route[] = [];
  await page.route("**/model-files.json", (route) => void held.push(route));
  await cardProject(page);

  await expect(runButton(page)).toBeDisabled();
  await expect(runButton(page)).toHaveAccessibleDescription("Checking for the model.");
  await expect(runButton(page)).toHaveAttribute("title", "Checking for the model.");
  await expect(page.getByRole("list", { name: "Notifications" })).not.toContainText("Checking for the model.");

  for (const route of held.splice(0)) await route.fallback();
  await expect(runButton(page)).toBeEnabled();
  await expect(runButton(page)).not.toHaveAttribute("title");
  await expect(runButton(page)).not.toHaveAccessibleDescription("Checking for the model.");
});

test("an address under /models/ that the server holds no piece for is not found, never the app's page", async ({ page }) => {
  await openApp(page);

  const status = await page.evaluate(async () => (await fetch("/models/0000/0")).status);

  expect(status).toBe(404);
});

test("asking whether the model is stored writes nothing into the browser's storage", async ({ page }) => {
  await fakeModelFiles(page, [[1000]]);
  await cardProject(page);

  await runButton(page).click();

  await expect(question(page)).toBeVisible();
  expect(await storedNamesIn(page, "")).not.toContain("models");
});

test("the agreement stays in the browser: the projects folder opened where the model is not kept asks again", async ({ page }) => {
  await standInForFolderPicker(page, "Picked");
  await fakeModelFiles(page, [[1000]]);
  await cardProject(page);
  await download(page);
  await expect(runButton(page)).toBeEnabled();
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await page.getByRole("region", { name: "Keep your projects in a folder on this computer" }).getByRole("button", { name: "Choose a folder for projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects / Picked" })).toBeVisible();

  // Another browser has the projects folder and not the model.
  await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry("models", { recursive: true }));
  await page.reload();
  await page.getByRole("button", { name: firstProject, exact: true }).click();
  await runButton(page).click();

  await expect(question(page)).toBeVisible();
  expect(await storedNamesIn(page, `Picked/${inAccount("")}`)).not.toContain("models");
});

test("the folder the model is kept in is not listed as a project", async ({ page }) => {
  await storedModel(page, await fakeModelFiles(page, [[1000]]));
  await openApp(page);
  await openPdf(page, cardPdf);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();

  await expect(page.getByRole("button", { name: firstProject, exact: true })).toBeVisible();
  await expect(page.getByText("A project that can't be read")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("models");
});
