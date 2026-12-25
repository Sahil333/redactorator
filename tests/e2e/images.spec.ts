// Image files as documents (docs/designs/ocr-and-images.md, slice S8): CUJ 11 in each format, the
// files refused when added (T38), and an image file removed and added again under its old id (T43).
// The OCR engine and the model are fakes; the browser's decoding, the PDF worker's wrapping, the
// OCR worker, Auto, the writer and the image writers are the ones that ship.
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { imageFormatOf } from "../../engine/model/document";
import {
  addDocuments,
  approve,
  deleteStoredText,
  documentButtons,
  documentId,
  downloadButton,
  drawBox,
  dropFiles,
  explorer,
  expectFound,
  expectNotAdded,
  eyeButton,
  firstProject,
  fixturePath,
  inExplorer,
  marks,
  notifications,
  oneWordPdf,
  openApp,
  openPdf,
  saved,
  saveFile,
  show,
  showCleaned,
  storedPages,
} from "./app";
import { accept, chooseProfile, findingRows, openWithModel, runButton } from "./auto";
import { test } from "./coverage";
import { alterDecodedPixels, fakeOcrEngine, holdOcrLayer } from "./fakes";
import { vectors, wordsOf } from "./leakVectors";
import { judgeListed } from "./oracle";

/** Waits until `file` has joined: its row shows its review state. */
async function joins(page: Page, file: string): Promise<void> {
  await expect(inExplorer(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
}

// CUJ 11: a photo of a form, in each format; in JPEG one taken sideways, and one with location data and a thumbnail.
const journeys = [
  { fixture: "fixtures/picture-sideways.jpg", entry: "picture-sideways-jpeg", format: "jpeg", saved: "picture-sideways-v1-redacted.jpg", size: [560, 280] },
  { fixture: "fixtures/picture-meta.jpg", entry: "picture-meta-jpeg", format: "jpeg", saved: "picture-meta-v1-redacted.jpg", size: [640, 240] },
  { fixture: "fixtures/picture-meta.png", entry: "picture-meta-png", format: "png", saved: "picture-meta-v1-redacted.png", size: [640, 240] },
  { fixture: "fixtures/picture-meta.webp", entry: "picture-meta-webp", format: "webp", saved: "picture-meta-v1-redacted.webp", size: [640, 240] },
] as const;

for (const journey of journeys) {
  test(`${basename(journey.fixture)}: an image file in ${journey.format} is read, shown upright, cleaned by Auto and approved, and downloads as a ${journey.format} of its size with nothing but its pixels (CUJ 11)`, async ({ page }) => {
    const entry = vectors.find(({ id }) => id === journey.entry);
    if (entry === undefined || entry.value === null) throw new Error(`No leak entry ${journey.entry}`);
    const file = basename(journey.fixture);
    await fakeOcrEngine(page, { pictures: wordsOf(journey.fixture) });
    await openWithModel(page, { hits: { 0: [{ text: entry.value, identifier: "person", label: "full_name", strong: true }] } }, "on");
    await openPdf(page, fixturePath(journey.fixture));
    await joins(page, file);
    await show(page, file);

    // One page of one point a pixel, as the picture shows upright.
    const drawn = await page.getByRole("img", { name: "Page 1" }).boundingBox();
    if (drawn === null) throw new Error("Page 1 is not drawn");
    const [width, height] = journey.size;
    expect(drawn.width / drawn.height).toBeCloseTo(width / height, 2);

    await chooseProfile(page, []);
    await runButton(page).click();
    await expect(findingRows(page)).toHaveCount(1);
    await accept(page, 1);
    await expect(marks(page)).toContainText(entry.value);
    await approve(page, undefined);
    await showCleaned(page);
    const output = await saveFile(page, () => downloadButton(page).click());

    expect(basename(output)).toBe(journey.saved);
    expect(imageFormatOf(new Uint8Array(await readFile(output)))).toBe(journey.format);
    // The value's ink is gone and nothing else moved, in pixels of the input's size; the file holds
    // no location data, thumbnail, text, profile or bytes after its end.
    await judgeListed(fixturePath(journey.fixture), output, entry.checks);
  });
}

test("an image file being read says \"Reading the image\" in its row, not a page count", async ({ page }) => {
  const fixture = "fixtures/picture-meta.png";
  const file = basename(fixture);
  const engine = await fakeOcrEngine(page, { pictures: wordsOf(fixture).map((picture) => ({ ...picture, does: "hold" })) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, oneWordPdf);
  await addDocuments(page, fixturePath(fixture));

  await expect(inExplorer(page, file)).toContainText("Reading the image");
  await expect(inExplorer(page, file)).not.toContainText("Reading page");
  await engine.release();
  await joins(page, file);
});

test("an image file's cleaned file, kept while another document is open and shown again, still downloads as the image", async ({ page }) => {
  const fixture = "fixtures/picture-meta.png";
  const file = basename(fixture);
  await openApp(page);
  await openPdf(page, fixturePath(fixture), oneWordPdf);
  await show(page, file);
  await showCleaned(page);
  await show(page, "one-word.pdf");
  await show(page, file);
  await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true");

  const output = await saveFile(page, () => downloadButton(page).click());

  expect(basename(output)).toBe("picture-meta-preview.png");
  expect(imageFormatOf(new Uint8Array(await readFile(output)))).toBe("png");
  await judgeListed(fixturePath(fixture), output, [{ check: "image-data" }]);
});

test("an image file whose final bytes the check finds changed is given out with a warning, and downloads as the image", async ({ page }) => {
  const fixture = "fixtures/picture-meta.png";
  const alter = await alterDecodedPixels(page);
  await openApp(page);
  await openPdf(page, fixturePath(fixture));
  await show(page, basename(fixture));
  await drawBox(page, 1, [40, 40, 200, 100], "Signature");
  await alter();

  await eyeButton(page).click();

  if (!(await expectFound(page, "check-failed", undefined, "Redact"))) return;
  await expect(notifications(page)).not.toContainText("Checked:");
  const output = await saveFile(page, () => downloadButton(page).click());
  expect(basename(output)).toBe("picture-meta-preview.png");
  expect(imageFormatOf(new Uint8Array(await readFile(output)))).toBe("png");
});

test("an image file of two frames is refused when added, and so is one of more than 40 million pixels", async ({ page }) => {
  // A plain white picture of 6,400 by 6,260 pixels, 40,064,000 in all, which compresses to little.
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 6400, 6260], false);
  pixmap.clear(255);
  const large = test.info().outputPath("large.png");
  await writeFile(large, pixmap.asPNG());
  pixmap.destroy();
  await openApp(page);

  await openPdf(page, fixturePath("fixtures/picture-frames.png"), fixturePath("fixtures/picture-frames.webp"), large, fixturePath("fixtures/picture-meta.png"));

  await expect(documentButtons(page)).toHaveText([/^picture-meta\.png/]);
  await expectNotAdded(page, "Not added: this picture has more than one frame.", ["picture-frames.png", "picture-frames.webp"]);
  await expectNotAdded(page, "Not added: this picture is too large.", ["large.png"]);
});

test("image files of each format dropped on the page start a project, and the file chooser offers them", async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel("Choose files")).toHaveAttribute("accept", "application/pdf,image/png,image/jpeg,image/webp");

  await dropFiles(page, page.getByRole("main"), ["fixtures/picture-meta.png", "fixtures/picture-meta.jpg", "fixtures/picture-meta.webp"].map(fixturePath));

  await expect(documentButtons(page)).toHaveText([/^picture-meta\.jpg/, /^picture-meta\.png/, /^picture-meta\.webp/]);
});

test("a file that is not a PDF, PNG, JPEG or WebP file is refused, though its name says it is a picture", async ({ page }) => {
  const notPicture = test.info().outputPath("notes.png");
  await writeFile(notPicture, "Notes, not a picture.");
  await openApp(page);

  await openPdf(page, notPicture, fixturePath("fixtures/picture-meta.webp"));

  await expect(documentButtons(page)).toHaveText([/^picture-meta\.webp/]);
  await expectNotAdded(page, "Not added: this is not a PDF, PNG, JPEG or WebP file.", ["notes.png"]);
});

test("an image file removed from the project and added again takes its old id, and is wrapped and read again (T43)", async ({ page }) => {
  const fixture = "fixtures/picture-meta.jpg";
  const file = basename(fixture);
  const engine = await fakeOcrEngine(page, { pictures: wordsOf(fixture) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath("fixtures/picture-meta.png"));
  await joins(page, "picture-meta.png");
  await addDocuments(page, fixturePath(fixture));
  await joins(page, file);
  await saved(page);
  const id = await documentId(page, firstProject, file);

  await explorer(page).getByRole("button", { name: `Remove ${file}` }).click();
  await page.getByRole("dialog", { name: `Remove ${file} from this project?` }).getByRole("button", { name: "Remove" }).click();
  await expect(documentButtons(page)).toHaveText([/^picture-meta\.png/]);
  await addDocuments(page, fixturePath(fixture));

  await joins(page, file);
  await saved(page);
  expect(await documentId(page, firstProject, file)).toBe(id);
  // Each of the two files was read once when added, and the JPEG once more when added again.
  expect(engine.reads()).toEqual(["1 0", "1 0", "1 0"]);
});

test("an image file whose prepared files are gone is decoded and wrapped again from its original, and gets its layer again from its stored words (T38)", async ({ page }) => {
  const fixture = "fixtures/picture-meta.webp";
  const file = basename(fixture);
  const engine = await fakeOcrEngine(page, { pictures: wordsOf(fixture) });
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath("fixtures/picture-meta.png"), fixturePath(fixture));
  await joins(page, file);
  await saved(page);
  await deleteStoredText(page, file);

  // Opening it finds its text gone, and prepares it again.
  await show(page, file);

  await expect.poll(async () => (await storedPages(page, file).catch((): string[] => []))[0] ?? "").toContain("Gideon Ferreira-Lowe");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(inExplorer(page, file)).toContainText("Not started");
  // The words came from the store: nothing was read again.
  expect(engine.reads()).toEqual(["1 0", "1 0"]);
});

test("an image file read before a reload, its layer not yet written, is wrapped again from its original for its layer step (T16, T38)", async ({ page }) => {
  const fixture = "fixtures/picture-meta.png";
  const file = basename(fixture);
  const engine = await fakeOcrEngine(page, { pictures: wordsOf(fixture) });
  const layerHeld = await holdOcrLayer(page);
  await openApp(page, "/", { ocr: "on" });
  await openPdf(page, fixturePath(fixture));
  await layerHeld();

  // The stored copy may already hold our layer, so after the reload it is prepared again first.
  await page.reload();

  await joins(page, file);
  await expect.poll(async () => (await storedPages(page, file).catch((): string[] => []))[0] ?? "").toContain("Gideon Ferreira-Lowe");
  expect(engine.reads()).toEqual(["1 0"]);
});

test.describe("on a screen of pixel ratio 2", () => {
  test.use({ deviceScaleFactor: 2 });

  test("an image file of 40 million pixels is drawn, at a scale lowered to 50 million pixels, and a box drawn on it lands on its own pixels", async ({ page }) => {
    test.setTimeout(120_000);
    // White, 6,400 by 6,250 pixels, with a red square over [3000 3000 3400 3400].
    const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 6400, 6250], false);
    pixmap.clear(255);
    const samples = pixmap.getPixels();
    const stride = pixmap.getStride();
    for (let y = 3000; y < 3400; y++) for (let x = 3000; x < 3400; x++) samples.set([255, 0, 0], y * stride + x * 3);
    const photo = test.info().outputPath("photo.png");
    await writeFile(photo, pixmap.asPNG());
    pixmap.destroy();
    await openApp(page);
    await openPdf(page, photo);
    await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible({ timeout: 60_000 });
    // sqrt(50,000,000 / 40,000,000) pixels a point: 1.118, against 2.67 at this pixel ratio.
    const drawn = await page.getByRole("img", { name: "Page 1" }).evaluate((canvas) => (canvas instanceof HTMLCanvasElement ? [canvas.width, canvas.height] : []));
    expect(drawn).toEqual([7156, 6988]);

    await drawBox(page, 1, [2900, 2900, 3500, 3500], "Redacted");
    await expect(eyeButton(page)).toBeEnabled();
    await eyeButton(page).click();
    await expect(eyeButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: 60_000 });
    const output = await saveFile(page, () => downloadButton(page).click());

    const cleaned = new mupdf.Image(await readFile(output)).toPixmap();
    const at = (x: number, y: number) => [...cleaned.getPixels().subarray(y * cleaned.getStride() + x * 3, y * cleaned.getStride() + x * 3 + 3)];
    expect([cleaned.getWidth(), cleaned.getHeight()]).toEqual([6400, 6250]);
    // The square is under the box, and the page beyond the box's edge, by more than a drag's play, is as it was.
    for (const [x, y] of [[3000, 3000], [3200, 3200], [3399, 3399]] as const) expect(at(x, y)).toEqual([0, 0, 0]);
    for (const [x, y] of [[2850, 3200], [3550, 3200], [3200, 2850], [3200, 3550]] as const) expect(at(x, y)).toEqual([255, 255, 255]);
    cleaned.destroy();
  });
});
