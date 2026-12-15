// Auto on scans, and the rule that the OCR worker and the model worker are never alive together
// (docs/designs/ocr-and-images.md, slice S3: G10, G12, G14, T17, section 16). The OCR engine and
// the model worker are fakes (fakes.ts); the OCR worker, its layer step and Auto's runs ship.
import { copyFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { addDocuments, approve, documentId, drawBox, firstProject, fixturePath, inAccount, inExplorer, marks, notifications, oneWordPdf, openApp, openPdf, projectFolder, READER, show, storedNamesIn, storedPages } from "./app";
import { accept, chooseProfile, findingRows, openWithModel, openWithStoredModel, runButton, sectionHeader, stopButton } from "./auto";
import { test } from "./coverage";
import { fakeOcrEngine, holdOcrLayer, holdPreparation, readAs, type FakeModelHit, type FakeOcrPicture } from "./fakes";
import { wordsOf } from "./leakVectors";

const scanPdf = fixturePath("fixtures/ocr-scan.pdf");
const scanWords = wordsOf("fixtures/ocr-scan.pdf");

/** The scan's words, but page `page`'s picture does `does`. */
const withPage = (page: number, does: NonNullable<FakeOcrPicture["does"]>): FakeOcrPicture[] => scanWords.map((picture) => (picture.page === page ? { ...picture, does } : picture));

/** The fake model's finding on the first page of the scan: the claimant's first name. */
const marisol: FakeModelHit = { text: "Marisol", identifier: "person", label: "first_name", strong: true };

/** A copy of the scan under another name, so two scans are read with one table of fixed words. */
function secondScan(): string {
  const path = test.info().outputPath("second-scan.pdf");
  copyFileSync(scanPdf, path);
  return path;
}

/** Waits until `file` has joined: its row shows its review state. */
async function joins(page: Page, file: string): Promise<void> {
  await expect(inExplorer(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
}

const notice = (page: Page, text: string) => notifications(page).getByRole("listitem").filter({ hasText: text });

/** What Auto says when it found nothing. */
const nothingNew = "Auto mode found nothing new in this document.";

/** How many OCR and model workers the page has now. */
function heavyWorkers(page: Page): { readonly ocr: number; readonly model: number } {
  const urls = page.workers().map((worker) => worker.url());
  return { ocr: urls.filter((url) => /ocrWorker/.test(url)).length, model: urls.filter((url) => /modelWorker/.test(url)).length };
}

/**
 * Watches, from the page's next load, each OCR and model worker the app starts and ends. The
 * returned function counts the times one was started while a worker of the other kind was alive.
 */
async function watchHeavyWorkers(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const Started = globalThis.Worker;
    const alive = new Map<Worker, "ocr" | "model">();
    let overlaps = 0;
    Reflect.set(globalThis, "heavyOverlaps", () => overlaps);
    globalThis.Worker = class extends Started {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const kind = /ocrWorker/.test(String(url)) ? "ocr" : /modelWorker/.test(String(url)) ? "model" : undefined;
        if (kind === undefined) return;
        if ([...alive.values()].some((each) => each !== kind)) overlaps += 1;
        alive.set(this, kind);
      }

      override terminate(): void {
        alive.delete(this);
        super.terminate();
      }
    };
  });
  return async () => Number(await page.evaluate(() => Reflect.get(globalThis, "heavyOverlaps")()));
}

/** Deletes `file`'s stored text in this build's tag folder, so opening it prepares it again. */
async function deleteStoredText(page: Page, file: string): Promise<void> {
  const text = `${await projectFolder(page, firstProject)}/.redactorator/${READER}/text/${await documentId(page, firstProject, file)}.json`;
  await page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    let at = await navigator.storage.getDirectory();
    for (const each of names) at = await at.getDirectoryHandle(each);
    await at.removeEntry(name);
  }, inAccount(text));
}

test("Auto with the model while another scan is read: the reading stops at the end of its page, the model runs, and the reading picks up where it stopped (CUJ 5)", async ({ page }) => {
  const overlaps = await watchHeavyWorkers(page);
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  const model = await openWithModel(page, { load: "hold", hits: { 0: [marisol] } }, "on");
  await openPdf(page, scanPdf);
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  await addDocuments(page, secondScan());
  await expect(inExplorer(page, "second-scan.pdf")).toContainText("Reading page 2 of 3");

  await show(page, "ocr-scan.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();

  // The model stage waits for the page in hand: its worker does not start while the OCR worker lives.
  await expect(inExplorer(page, "second-scan.pdf")).toContainText("Paused while Auto runs");
  await expect(sectionHeader(page, "Model")).toHaveText("Model · starting");
  expect(heavyWorkers(page)).toEqual({ ocr: 1, model: 0 });
  await engine.release();
  // The page finished; the OCR worker is ended, and only then the model worker started.
  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 1 });
  await expect(inExplorer(page, "second-scan.pdf")).toContainText("Paused while Auto runs");
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0", "1 0", "2 0"]);

  await model.release();
  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await joins(page, "second-scan.pdf");
  // The reading picked up at the page after the one it finished.
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0", "1 0", "2 0", "3 0"]);
  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 0 });
  expect(await overlaps()).toBe(0);
});

test("Stop while the model stage waits for the page in hand ends the run, starts no model worker, and the reading goes on (T17)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  await openWithStoredModel(page, "on");
  await openPdf(page, oneWordPdf, scanPdf);
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  await show(page, "one-word.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Paused while Auto runs");

  await stopButton(page).click();

  await expect(runButton(page)).toBeVisible();
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  expect(heavyWorkers(page)).toEqual({ ocr: 1, model: 0 });
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
});

test("a model stage that starts while the engine loads ends the load, takes its mark away, and the engine loads again when the run ends (T17)", async ({ page }) => {
  const overlaps = await watchHeavyWorkers(page);
  const engine = await fakeOcrEngine(page, { pictures: scanWords, load: "hold" });
  const model = await openWithModel(page, { load: "hold" }, "on");
  await openPdf(page, oneWordPdf, scanPdf);
  await expect.poll(() => engine.loads()).toBe(1);
  const loading = async () => (await storedNamesIn(page, inAccount(`${await projectFolder(page, firstProject)}/.redactorator/ocr`)).catch((): string[] => [])).includes("engine-loading.json");
  expect(await loading()).toBe(true);

  await show(page, "one-word.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();

  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 1 });
  await expect.poll(loading).toBe(false);
  await model.release();
  // The engine loads again, on its first attempt, once the run has ended.
  await expect.poll(() => engine.loads()).toBe(2);
  // The first load's hold ended with its worker; the release lets the second go.
  await expect.poll(() => engine.holds()).toBe(2);
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  expect(await overlaps()).toBe(0);
});

test("a pattern identifier and a model finding on a scan's OCR text are found, marked and approved", async ({ page }) => {
  const email = "o.brannagh@example.com";
  await fakeOcrEngine(page, { pictures: readAs(scanWords, 3, { "CF-20931": email }) });
  await openWithModel(page, { hits: { 0: [marisol] } }, "on");
  await openPdf(page, scanPdf);
  await joins(page, "ocr-scan.pdf");
  await show(page, "ocr-scan.pdf");
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(sectionHeader(page, "Model")).toHaveText("Model · 1");
  await expect(findingRows(page)).toHaveCount(2);
  await expect(findingRows(page).filter({ hasText: email })).toHaveCount(1);
  await expect(findingRows(page).filter({ hasText: "Marisol" })).toHaveCount(1);
  await accept(page, 2);
  await expect(marks(page)).toHaveCount(2);
  await expect(marks(page).filter({ hasText: email })).toContainText("page 3");
  await expect(marks(page).filter({ hasText: "Marisol" })).toContainText("page 1");
  await approve(page, undefined);
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Approved");
});

test("the pattern stage alone does not stop a reading", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  await show(page, "one-word.pdf");
  await chooseProfile(page, []);

  await runButton(page).click();

  await expect(notice(page, nothingNew)).toBeVisible();
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  expect(heavyWorkers(page).ocr).toBe(1);
  await engine.release();
  await joins(page, "ocr-scan.pdf");
});

test("a page OCR could not read: the user is told as the scan joins and again when Auto ends on it, also after a reload, and boxes it by hand (CUJ 6)", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: withPage(2, "fail") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await joins(page, "ocr-scan.pdf");
  const sentence = "Page 2 of ocr-scan.pdf was not read. Draw boxes on it by hand.";
  await expect(notice(page, sentence)).toBeVisible();
  await notice(page, sentence).getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page, sentence)).toHaveCount(0);

  // Auto finds nothing on the scan, and says so with the sentence, never bare.
  await show(page, "ocr-scan.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(notice(page, nothingNew)).toBeVisible();
  await expect(notice(page, sentence)).toBeVisible();

  // After a reload the stored words name the page.
  await page.reload();
  await show(page, "ocr-scan.pdf");
  await expect(notice(page, sentence)).toHaveCount(0);
  await runButton(page).click();
  await expect(notice(page, sentence)).toBeVisible();

  // The page not read takes a box by hand; the others were read.
  await drawBox(page, 2, [100, 100, 300, 150], "Person");
  await expect(marks(page)).toHaveCount(1);
  expect((await storedPages(page, "ocr-scan.pdf"))[0]).toContain("Claimant: Marisol Quintero-Hale");
});

test("a scan OCR could not read at all joins with every page named, and the user can box by hand (CUJ 7)", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: scanWords.map((picture) => ({ ...picture, does: "fail" })) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await joins(page, "ocr-scan.pdf");
  const sentence = "ocr-scan.pdf could not be read. Draw boxes by hand, or remove it and add it again.";
  await expect(notice(page, sentence)).toBeVisible();
  expect((await storedPages(page, "ocr-scan.pdf")).join("").trim()).toBe("");

  await show(page, "ocr-scan.pdf");
  await drawBox(page, 1, [100, 100, 300, 150], "Person");
  await expect(marks(page)).toHaveCount(1);
});

test("a run that reaches its model stage during a layer step ends the step, which starts again at the layer step when the run ends (T17)", async ({ page }) => {
  const overlaps = await watchHeavyWorkers(page);
  const engine = await fakeOcrEngine(page, { pictures: scanWords });
  const layerHeld = await holdOcrLayer(page);
  const model = await openWithModel(page, { load: "hold" }, "on");
  await openPdf(page, oneWordPdf, scanPdf);
  await layerHeld();
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  expect(heavyWorkers(page)).toEqual({ ocr: 1, model: 0 });

  await show(page, "one-word.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();

  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 1 });
  await expect(inExplorer(page, "ocr-scan.pdf")).toContainText("Paused while Auto runs");
  await model.release();
  await joins(page, "ocr-scan.pdf");
  expect((await storedPages(page, "ocr-scan.pdf"))[0]).toContain("Claimant: Marisol Quintero-Hale");
  // No page was read again, and the layer step needs no engine.
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  expect(engine.loads()).toBe(1);
  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 0 });
  expect(await overlaps()).toBe(0);
});

test("a scan prepared again while the model runs waits for the run to end before its layer step (T17)", async ({ page }) => {
  const overlaps = await watchHeavyWorkers(page);
  const engine = await fakeOcrEngine(page, { pictures: scanWords });
  // The two files of the add are prepared; the scan's preparation again is held.
  const releasePreparation = await holdPreparation(page, 2);
  const model = await openWithModel(page, { load: "hold" }, "on");
  await openPdf(page, oneWordPdf, scanPdf);
  await joins(page, "ocr-scan.pdf");
  await expect.poll(() => heavyWorkers(page).ocr).toBe(0);
  await deleteStoredText(page, "ocr-scan.pdf");

  await show(page, "one-word.pdf");
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 1 });

  // Opening the scan finds its text gone, and prepares it again; its layer step waits for the run.
  await inExplorer(page, "ocr-scan.pdf").click();
  await releasePreparation();
  await page.waitForTimeout(1000);
  expect(heavyWorkers(page)).toEqual({ ocr: 0, model: 1 });
  expect(await overlaps()).toBe(0);

  await model.release();
  await expect.poll(async () => (await storedPages(page, "ocr-scan.pdf").catch((): string[] => []))[0] ?? "").toContain("Claimant: Marisol Quintero-Hale");
  expect(engine.loads()).toBe(1);
  await expect.poll(() => heavyWorkers(page)).toEqual({ ocr: 0, model: 0 });
  expect(await overlaps()).toBe(0);
});
