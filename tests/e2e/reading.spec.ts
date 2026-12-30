// Reading scanned pages end to end, with a fake engine in place of the OCR engine's own file
// (docs/designs/ocr-and-images.md, slice S1): the setting, the queue and its documents list, the
// stored words, the layer step and the join. The OCR worker, its picture decoding and its layer
// step are the ones that ship.
import { expect, type Page } from "@playwright/test";
import { test } from "./coverage";
import {
  addDocuments,
  approveButton,
  approve,
  documentId,
  explorer,
  firstProject,
  fixturePath,
  inExplorer,
  janeRoe,
  letterA,
  letterB,
  lockedRows,
  notifications,
  markText,
  oneWordPdf,
  openApp,
  openPdf,
  openSettings,
  projectFolder,
  READER,
  saved,
  show,
  workingCopyName,
  storedJson,
  storedNamesIn,
  storedPages,
  typePassword,
  inAccount,
  hideAll,
  valuesPanel,
  review,
} from "./app";
import { fakeOcrEngine, readAs, type FakeOcrPicture } from "./fakes";
import { wordsOf } from "./leakVectors";

const scanPdf = fixturePath("fixtures/ocr-scan.pdf");
const scanWords = wordsOf("fixtures/ocr-scan.pdf");

/** The scan's words, with "Desmond Achterberg" on page 2 read as "Jane Roe", a value one-word.pdf holds. */
const janeRoeOnPage2 = readAs(scanWords, 2, { Desmond: "Jane", Achterberg: "Roe" });

/** The scan's words, but page `page`'s picture does `does`. */
const withPage = (page: number, does: NonNullable<FakeOcrPicture["does"]>): FakeOcrPicture[] => scanWords.map((picture) => (picture.page === page ? { ...picture, does } : picture));

const row = (page: Page, file: string) => inExplorer(page, file);

/** The outcome stored for page `index`, from 0, of `file`'s stored words, or undefined when it has no file. */
async function outcomeOf(page: Page, file: string, index: number): Promise<unknown> {
  const folder = `${await projectFolder(page, firstProject)}/.localguard/ocr/${await documentId(page, firstProject, file)}`;
  const names: string[] = await storedNamesIn(page, inAccount(folder)).catch(() => []);
  if (!names.includes(`${index}.json`)) return undefined;
  return Reflect.get(Object(await storedJson(page, `${folder}/${index}.json`)), "outcome");
}

/** The OCR workers alive now. */
const ocrWorkers = (page: Page) => page.workers().filter((worker) => /ocrWorker/.test(worker.url()));

/** Waits until `file` has joined: its row shows its review state. */
async function joins(page: Page, file: string): Promise<void> {
  await expect(row(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
}

test("a scan is read, joins with its words as its page text, and is asked about the value approved meanwhile (CUJ 1)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: janeRoeOnPage2.map((picture) => (picture.page === 1 ? { ...picture, does: "hold" } : picture)) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, scanPdf);

  // At once in the list, being read, and it cannot be opened.
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 1 of 3");
  await expect(row(page, "ocr-scan.pdf")).toBeDisabled();
  // A value approved while the scan is read is proposed in it when it joins.
  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await approve(page, undefined);
  await engine.release();
  await joins(page, "ocr-scan.pdf");

  await expect(row(page, "ocr-scan.pdf")).toContainText("Not started");
  const pages = await storedPages(page, "ocr-scan.pdf");
  expect(pages[0]).toContain("Claimant: Marisol Quintero-Hale");
  expect(pages[1]).toContain("Witness: Jane Roe");
  expect(pages[2]).toContain("Payee: Ottilie Brannagh-Moss");
  await review(page, "ocr-scan.pdf");
  await expect(row(page, "ocr-scan.pdf")).toContainText("1 to check");
  await hideAll(page);
  await expect(valuesPanel(page)).toContainText("Jane Roe");
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  // The queue is empty, so no OCR worker is alive (T17).
  await expect.poll(() => ocrWorkers(page).length).toBe(0);
});

test("a protected scan is read once its password has added it, and its words are its page text (docs/designs/password-protected-pdfs.md)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: wordsOf("fixtures/locked-scan.pdf") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath("fixtures/locked-scan.pdf"));
  await expect(lockedRows(page)).toHaveCount(1);
  expect(engine.reads()).toEqual([]);

  await typePassword(page, "quay-side-7");

  await joins(page, "locked-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  await saved(page);
  expect((await storedPages(page, "locked-scan.pdf"))[1]).toContain("Desmond Achterberg");
});

test("a typed PDF with no pictures joins at once, and OCR does not run (CUJ 3)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: [], asked: false });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await joins(page, "one-word.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  expect(engine.loads()).toBe(0);
  expect(ocrWorkers(page)).toHaveLength(0);
});

test("with OCR off, a scan joins at once with no text, and its pictures take boxes by hand (CUJ 17)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords, asked: false });
  await openApp(page);
  await openPdf(page, scanPdf);
  await joins(page, "ocr-scan.pdf");
  expect((await storedPages(page, "ocr-scan.pdf")).join("").trim()).toBe("");
  expect(engine.loads()).toBe(0);
  await expect(explorer(page)).not.toContainText("Waiting to be read");
});

test("the setting turns OCR on and off in Settings", async ({ page }) => {
  await openApp(page);
  await openPdf(page, oneWordPdf);
  const settings = await openSettings(page, "Reading");
  const toggle = settings.getByRole("switch", { name: "Read scanned pages and pictures" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // What the setting does is behind an "i" after its label, not a paragraph under it.
  const sentence = "Documents added while it is off are not read: draw boxes on their pictures by hand. Documents already read keep what was read.";
  const hint = settings.getByRole("button", { name: sentence, exact: true });
  await expect(settings.getByText(sentence)).toBeHidden();
  await hint.hover();
  await expect(settings.locator('[role="tooltip"]')).toHaveText(sentence);
  await page.mouse.move(0, 0);
  await expect(settings.locator('[role="tooltip"]')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => Reflect.get(Object(await storedJson(page, ".localguard/settings.json")), "ocr")).toBe("on");
});

test("after a reload, the reading resumes at the first page with no final outcome (CUJ 8)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 0)).toBe("read");
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 1 });

  // The project opens again after the reload, as it does after any.
  await page.reload();
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 2 of 3");
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 2 });
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  // Page 1 was not read again; page 2 was, on its second attempt.
  expect(engine.reads()).toEqual(["1 0", "2 0", "2 0", "3 0"]);
});

/** Goes back to the projects, which closes the project in the app, and opens it again. */
async function closeAndOpen(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await page.getByRole("button", { name: firstProject, exact: true }).click();
}

/** The notification that says `text`. */
const notice = (page: Page, text: string) => notifications(page).getByRole("listitem").filter({ hasText: text });

/** The names in the folder of the project's stored words, or none when it has none. */
async function ocrFiles(page: Page, file?: string): Promise<string[]> {
  const folder = `${await projectFolder(page, firstProject)}/.localguard/ocr${file === undefined ? "" : `/${await documentId(page, firstProject, file)}`}`;
  return storedNamesIn(page, inAccount(folder)).catch((): string[] => []);
}

test("adding goes on while scans are read, and the one clicked is read next, after the page in hand (CUJ 2)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(1, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, scanPdf, scanPdf, scanPdf);
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 1 of 3");
  await expect(row(page, "ocr-scan (3).pdf")).toContainText("Waiting to be read");

  // Marking and approving a joined document wait for no reading.
  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await approve(page, undefined);
  await row(page, "ocr-scan (3).pdf").click();
  // Each scan's page 1 holds until released: the first scan's, then the third's.
  await engine.release();
  await engine.release();
  await joins(page, "ocr-scan (3).pdf");
  // The third scan was read after the first scan's page 1, and before the rest of it.
  expect(engine.reads().slice(0, 4)).toEqual(["1 0", "1 0", "2 0", "3 0"]);
  await joins(page, "ocr-scan.pdf");
  await engine.release();
  await joins(page, "ocr-scan (2).pdf");
  // Each scan got the value approved while it was read.
  for (const file of ["ocr-scan.pdf", "ocr-scan (2).pdf", "ocr-scan (3).pdf"]) await expect(row(page, file)).toContainText(/Not started|In review/);
});

test("a project made from typed PDFs and scans opens once they are prepared, the typed ones joined (CUJ 15)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(1, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(page.getByRole("tab", { selected: true })).toHaveText(/one-word\.pdf/);
  await expect(row(page, "one-word.pdf")).toContainText("Not started");
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 1 of 3");
  await expect.poll(() => engine.reads()).toEqual(["1 0"]);
});

test("when the engine cannot be loaded, the scan is not read, the user is told, and turning OCR off joins it unread (CUJ 18)", async ({ page }) => {
  // No fake: the engine's own file, whose models cannot be had, as on a machine where they did not arrive.
  await page.route("**/assets/*.onnx", (route) => route.fulfill({ status: 404 }));
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await expect(row(page, "ocr-scan.pdf")).toContainText("Not read yet");
  const couldNotStart = notice(page, "Reading scanned pages could not start. Try again, or turn it off in Settings.");
  await expect(couldNotStart).toBeVisible();
  await expect(couldNotStart.getByRole("button", { name: "Try again" })).toBeVisible();
  // However often the project opens, no page is marked.
  for (let again = 0; again < 2; again++) {
    await page.reload();
    await expect(row(page, "ocr-scan.pdf")).toContainText("Not read yet");
  }
  expect(await ocrFiles(page)).toEqual([]);

  const settings = await openSettings(page, "Reading");
  await settings.getByRole("switch", { name: "Read scanned pages and pictures" }).click();
  await page.keyboard.press("Escape");
  await joins(page, "ocr-scan.pdf");
  // Its pages are recorded as not read, with no notice.
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 0)).toBe("none");
  await expect(notifications(page)).not.toContainText("was not read");
});

test("a page that ends the tab is read twice at most, then named as not read, and reading goes on when the user asks (CUJ 19)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "end") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 1 });
  await page.reload();
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 2 });
  // The page's second try is reported by the fake before the reload ends the tab it reports to.
  await expect.poll(() => engine.reads()).toEqual(["1 0", "2 0", "2 0"]);
  await page.reload();

  await expect(row(page, "ocr-scan.pdf")).toContainText("Not read yet");
  const stopped = notice(page, "Reading ocr-scan.pdf stopped at page 2. Try again to read the pages after it.");
  await expect(stopped).toBeVisible();
  expect(engine.reads()).toEqual(["1 0", "2 0", "2 0"]);
  await stopped.getByRole("button", { name: "Try again" }).click();
  await joins(page, "ocr-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "2 0", "3 0"]);
  await expect(notice(page, "Page 2 of ocr-scan.pdf was not read. Draw boxes on it by hand.")).toBeVisible();
  expect(await outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ failed: "interrupted" });
});

test("OCR turned off during a reading: the page in hand finishes, the rest are recorded as not read, and the scan joins (T6)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(1, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 1 of 3");
  const settings = await openSettings(page, "Reading");
  await settings.getByRole("switch", { name: "Read scanned pages and pictures" }).click();
  await page.keyboard.press("Escape");
  await engine.release();
  await joins(page, "ocr-scan.pdf");

  expect(engine.reads()).toEqual(["1 0"]);
  expect([await outcomeOf(page, "ocr-scan.pdf", 0), await outcomeOf(page, "ocr-scan.pdf", 1), await outcomeOf(page, "ocr-scan.pdf", 2)]).toEqual(["read", "none", "none"]);
  const pages = await storedPages(page, "ocr-scan.pdf");
  expect(pages[0]).toContain("Claimant: Marisol Quintero-Hale");
  expect(pages[1]?.trim()).toBe("");
  await expect(notifications(page)).not.toContainText("not read");
});

test("a page the engine fails on twice is named as not read, and the rest are read (T15)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "fail") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  await joins(page, "ocr-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "2 0", "3 0"]);
  expect(await outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ failed: "engine-error" });
  await expect(notice(page, "Page 2 of ocr-scan.pdf was not read. Draw boxes on it by hand.")).toBeVisible();
});

test("an engine that ends the tab as it loads does so twice, then the reading shows as stopped (T15)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords, load: "end" });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  const loading = async () => {
    const names = await ocrFiles(page);
    return names.includes("engine-loading.json") ? Reflect.get(Object(await storedJson(page, `${await projectFolder(page, firstProject)}/.localguard/ocr/engine-loading.json`)), "attempt") : undefined;
  };
  await expect.poll(loading).toBe(1);
  await expect.poll(() => engine.loads()).toBe(1);
  await page.reload();
  await expect.poll(loading).toBe(2);
  await expect.poll(() => engine.loads()).toBe(2);
  await page.reload();
  await expect(row(page, "ocr-scan.pdf")).toContainText("Not read yet");
  await expect(notice(page, "Reading scanned pages could not start. Try again, or turn it off in Settings.")).toBeVisible();
  expect(engine.loads()).toBe(2);
  // No page was marked.
  expect(await ocrFiles(page, "ocr-scan.pdf")).toEqual([]);
});

test("the project closed in the app during a page, twice, loses no page (T13)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  for (let time = 0; time < 2; time++) {
    await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 1 });
    await closeAndOpen(page);
  }
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 1 });
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  expect(engine.reads()).toEqual(["1 0", "2 0", "2 0", "2 0", "3 0"]);
  expect(await outcomeOf(page, "ocr-scan.pdf", 1)).toBe("read");
});

test("an answer that arrives for a request no longer waited for is dropped, and the reading starts again at its first step (T16)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(2, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, letterA, scanPdf);
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 1)).toEqual({ progress: 1 });
  // one-word.pdf's working copy goes, so opening it prepares the documents again, which drops what is in flight.
  await show(page, "letter-a.pdf");
  const working = `${await projectFolder(page, firstProject)}/.localguard/${READER}/working/${await workingCopyName(page, firstProject, "one-word.pdf")}`;
  await page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    let at = await navigator.storage.getDirectory();
    for (const each of names) at = await at.getDirectoryHandle(each);
    await at.removeEntry(name);
  }, inAccount(working));
  await show(page, "one-word.pdf");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // The held answer comes late, and is dropped; page 2 is asked for again, and held again.
  await engine.release();
  await expect.poll(() => engine.reads().filter((read) => read === "2 0").length).toBe(2);
  await engine.release();
  await joins(page, "ocr-scan.pdf");
  expect(await outcomeOf(page, "ocr-scan.pdf", 1)).toBe("read");
  await expect(notifications(page)).not.toContainText("not read");
});

test("a reading stopped after its last page starts again at the layer step, on the document prepared again (T16)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: withPage(3, "hold") });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, letterA, letterB, scanPdf);
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 2)).toEqual({ progress: 1 });
  // An approval waiting for its heads-up is an operation, so the join waits for it.
  await show(page, "letter-a.pdf");
  await markText(page, 1, [72, 79.1, 123.4, 95.6], "Person");
  await approveButton(page).click();
  await expect(page.getByRole("dialog", { name: /^Approve/ })).toBeVisible();
  await engine.release();
  await expect.poll(() => outcomeOf(page, "ocr-scan.pdf", 2)).toBe("read");
  await saved(page);
  // Its pages are read, and it waits to join behind the approval.
  await expect(row(page, "ocr-scan.pdf")).toContainText("Reading page 3 of 3");
  await page.reload();
  await joins(page, "ocr-scan.pdf");
  // No page was read again, and the layer was written once.
  expect(engine.reads()).toEqual(["1 0", "2 0", "3 0"]);
  const pages = await storedPages(page, "ocr-scan.pdf");
  expect(pages[0]?.match(/Claimant/g)).toHaveLength(1);
});

test("a tag folder's files deleted, the layer comes back from the stored words with the engine never asked (T19)", async ({ page }) => {
  const engine = await fakeOcrEngine(page, { pictures: scanWords });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf, scanPdf);
  await joins(page, "ocr-scan.pdf");
  expect(engine.loads()).toBe(1);
  const text = `${await projectFolder(page, firstProject)}/.localguard/${READER}/text/${await documentId(page, firstProject, "ocr-scan.pdf")}.json`;
  await page.evaluate(async (path) => {
    const names = path.split("/");
    const name = names.pop() ?? "";
    let at = await navigator.storage.getDirectory();
    for (const each of names) at = await at.getDirectoryHandle(each);
    await at.removeEntry(name);
  }, inAccount(text));
  await page.reload();
  await expect.poll(async () => (await storedPages(page, "ocr-scan.pdf").catch((): string[] => []))[0] ?? "").toContain("Claimant: Marisol Quintero-Hale");
  expect(engine.loads()).toBe(1);
  await expect.poll(() => ocrWorkers(page).length).toBe(0);
});

test("a project copied while a scan is joined keeps its stored words", async ({ page }) => {
  await fakeOcrEngine(page, { pictures: scanWords });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, scanPdf);
  await joins(page, "ocr-scan.pdf");
  const id = await documentId(page, firstProject, "ocr-scan.pdf");
  const words = await ocrFiles(page, "ocr-scan.pdf");
  expect(words.toSorted()).toEqual(["0.json", "1.json", "2.json"]);
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: `Actions for ${firstProject}` }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = await projectFolder(page, `${firstProject} (copy)`);
  expect((await storedNamesIn(page, inAccount(`${copy}/.localguard/ocr/${id}`))).toSorted()).toEqual(words.toSorted());
});
