// Goal G3 of docs/designs/pseudonyms-and-restore.md (its D19): the file Redact writes does not change.
// For every leak entry that is not refused and is not written with a warning, the redacted file is
// made as the leak suite makes it: the
// entry's mark written and downloaded, or for an entry with no mark the working copy, which is what a
// document with no marks downloads as. The repo's MuPDF build then reads each page: a SHA-256 of the
// decoded bytes of its content streams, its form XObjects' included, and one of the decoded pixels of
// each image it draws, in drawing order, with its soft mask's. fixtures/golden/redact-content.json holds
// them by entry id. REDACT_RECORD=1 records them; it was recorded from the writer as it was before Phase
// 5's writer, and is not recorded again. An entry of phase 7 is recorded once, when its Redact slice
// merges, from the writer of that slice; one with no mark is the file it downloads as, since the
// writer takes our OCR layer out of it (docs/designs/ocr-and-images.md, T34). An image file, which
// MuPDF reads no pages of, is recorded by its format and a SHA-256 of its pixels as Chrome decodes
// them (slice S8). An entry written with a warning (docs/designs/warn-never-refuse.md) is left out:
// its file is one the check found a fault in, and a writer that comes to clean it must not fail here.
// One entry was recorded again on 2026-12-22, by the owner's leave: pseudonym-refused-clip-modes-cassius
// draws its value twice at one place, and a mark now marks both (docs/designs/spread-in-document.md).
// The entries of files that need a password were recorded once too, on 2026-12-30, when a password could first open them.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { imageFormatOf } from "../../engine/model/document";
import { applyAndDownload, firstProject, saved, workingCopy } from "./app";
import { test } from "./coverage";
import { makeMark, openFixture, runs, vectors } from "./leakVectors";

const recordPath = new URL("../../fixtures/golden/redact-content.json", import.meta.url).pathname;
const recording = process.env.REDACT_RECORD === "1";

type PageContent = { readonly contents: string; readonly images: readonly string[] };

const sha256 = (bytes: Uint8Array | Uint8ClampedArray) => createHash("sha256").update(bytes).digest("hex");

/** The decoded bytes of `contents` (a stream or an array of them) and of every form it can draw, depth first. */
function contentBytes(contents: mupdf.PDFObject, resources: mupdf.PDFObject, seen: Set<number>): Uint8Array[] {
  const streams: mupdf.PDFObject[] = [];
  if (contents.isArray()) contents.forEach((each) => streams.push(each));
  else if (contents.isStream()) streams.push(contents);
  const bytes = streams.map((stream) => stream.readStream().asUint8Array());
  resources.get("XObject").forEach((xobject) => {
    const number = xobject.isIndirect() ? xobject.asIndirect() : 0;
    if (xobject.get("Subtype").asName() !== "Form" || seen.has(number)) return;
    seen.add(number);
    bytes.push(...contentBytes(xobject, xobject.get("Resources"), seen));
  });
  return bytes;
}

function imagePixels(image: mupdf.Image): string {
  const mask = image.getMask();
  return sha256(image.toPixmap().getPixels()) + (mask === null ? "" : `+${sha256(mask.toPixmap().getPixels())}`);
}

function pageContent(path: string): PageContent[] {
  const document = new mupdf.PDFDocument(readFileSync(path));
  return Array.from({ length: document.countPages() }, (_, index) => {
    const page = document.loadPage(index);
    const contents = createHash("sha256");
    for (const bytes of contentBytes(page.getObject().get("Contents"), page.getObject().get("Resources"), new Set())) contents.update(bytes);
    const images: string[] = [];
    page.runPageContents(new mupdf.Device({
      fillImage: (image) => images.push(imagePixels(image)),
      fillImageMask: (image) => images.push(imagePixels(image)),
    }), mupdf.Matrix.identity);
    return { contents: contents.digest("hex"), images };
  });
}

/** What is recorded of an output: its pages' content and pixels, or an image file's format and pixels as the page decodes them. */
async function contentOf(page: Page, path: string): Promise<unknown> {
  const bytes = readFileSync(path);
  const format = imageFormatOf(bytes);
  if (format === undefined) return pageContent(path);
  const pixels = await page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data]));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    if (context === null) throw new Error("No canvas");
    context.drawImage(bitmap, 0, 0);
    const { data: rgba } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", rgba))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, bytes.toString("base64"));
  return { format, pixels };
}

function stored(): Record<string, unknown> {
  if (!existsSync(recordPath)) return {};
  const record: unknown = JSON.parse(readFileSync(recordPath, "utf8"));
  if (typeof record !== "object" || record === null || Array.isArray(record)) throw new Error(`${recordPath} is not a record by entry id`);
  return Object.fromEntries(Object.entries(record));
}

/** Records the file's content under each id, or compares it with the record. */
async function judge(page: Page, ids: readonly string[], path: string): Promise<void> {
  const content = await contentOf(page, path);
  const record = stored();
  if (!recording) {
    for (const id of ids) expect(content, id).toEqual(record[id]);
    return;
  }
  for (const id of ids) record[id] = content;
  const sorted = Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(recordPath, `${JSON.stringify(sorted, null, 1)}\n`);
}

// An entry with `since` joins once its Redact slice, or with no mark both its slices, have merged.
const written = vectors.filter((vector) => typeof vector.expect === "string" && runs(vector, vector.mark === null ? undefined : "Redact"));

// While it is recorded, the record is still being written.
if (!recording) {
  test("the record has every leak entry Redact writes, and no other", () => {
    expect(Object.keys(stored()).sort()).toEqual(written.map(({ id }) => id).sort());
  });
}

for (const vector of written.filter(({ mark }) => mark !== null)) {
  test(`${vector.id}: Redact writes the same page content and pixels`, async ({ page }) => {
    await openFixture(page, vector.fixture);
    await makeMark(page, vector);
    await judge(page, [vector.id], await applyAndDownload(page));
  });
}

for (const vector of written.filter((each) => each.mark === null && "since" in each)) {
  test(`${vector.id}: the file a document with no marks downloads as has the same page content and pixels`, async ({ page }) => {
    await openFixture(page, vector.fixture);
    await judge(page, [vector.id], await applyAndDownload(page));
  });
}

const unmarked = Map.groupBy(written.filter((vector) => vector.mark === null && !("since" in vector)), ({ fixture }) => fixture);

for (const [fixture, entries] of unmarked) {
  test(`${fixture} with no mark is stored with the same page content and pixels`, async ({ page }) => {
    await openFixture(page, fixture);
    await saved(page);
    await judge(page, entries.map(({ id }) => id), await workingCopy(page, firstProject, basename(fixture)));
  });
}
