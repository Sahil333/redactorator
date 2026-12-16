import * as mupdf from "mupdf";
import type { ImageFormat, Pixels, Source } from "../model/document";
import type { PageIndex } from "../model/geometry";
import type { FileNumber } from "../pdf-protocol/messages";
import { fail, post } from "./messages";
import { restoredDocument, sourceDocument } from "./state";

export const render = (file: FileNumber, source: Source, index: PageIndex, scale: number): void =>
  renderPage(sourceDocument(file, source), file, source, index, scale);

/** Draws a page of a restored PDF the restore worker keeps; its answer names the source "output". */
export const renderRestored = (file: FileNumber, index: PageIndex, scale: number): void =>
  renderPage(restoredDocument(file), file, "output", index, scale);

/** A pixmap of RGB without alpha as four bytes a pixel, opaque; RangeError for an empty one, which a reply's parser would refuse. */
function rgbaOf(pixmap: mupdf.Pixmap): Pixels {
  const width = pixmap.getWidth();
  const height = pixmap.getHeight();
  const stride = pixmap.getStride();
  const rgb = pixmap.getPixels();
  if (width === 0 || height === 0) throw new RangeError("The page is empty");
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = y * stride + x * 3;
      const to = (y * width + x) * 4;
      rgba[to] = rgb[from] ?? 0;
      rgba[to + 1] = rgb[from + 1] ?? 0;
      rgba[to + 2] = rgb[from + 2] ?? 0;
      rgba[to + 3] = 255;
    }
  }
  return { width, height, rgba };
}

function renderPage(document: mupdf.Document | undefined, file: FileNumber, source: Source, index: PageIndex, scale: number): void {
  let page: mupdf.Page | undefined;
  let pixmap: mupdf.Pixmap | undefined;
  try {
    if (document === undefined || index >= document.countPages()) {
      fail(file, "render-failed", "That page is not in the open document. Open the PDF again.");
      return;
    }
    page = document.loadPage(index);
    pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
    const image = rgbaOf(pixmap);
    post({ type: "rendered", file, source, page: index, image }, [image.rgba.buffer]);
  } catch {
    fail(file, "render-failed", `Page ${index + 1} could not be drawn. Open the PDF again.`);
  } finally {
    pixmap?.destroy();
    page?.destroy();
  }
}

// MuPDF's JPEG writer at this quality moved pixels by up to 15 levels in probe 5 (T39).
const JPEG_QUALITY = 95;

/** A one-page document's page drawn at one pixel a point, and the pixels; the pixmap is the caller's to destroy. */
function drawnAtOne(document: mupdf.Document): { readonly pixmap: mupdf.Pixmap; readonly image: Pixels } {
  const page = document.loadPage(0);
  try {
    const pixmap = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
    try {
      return { pixmap, image: rgbaOf(pixmap) };
    } catch (error) {
      pixmap.destroy();
      throw error;
    }
  } finally {
    page.destroy();
  }
}

/**
 * Draws the open document's cleaned file, an image file's one page, at one pixel a point, and
 * writes it as a PNG or a JPEG at quality 95; a WebP the app writes from the pixels, as MuPDF
 * can't (docs/designs/ocr-and-images.md, T39). The pixels go with the file, for the app's check
 * of it, and for a JPEG, which moves pixels, the working copy drawn the same way, which tells the
 * check what the cleaned page changed. A document of more than one page is no image file's.
 */
export function encodeOutput(file: FileNumber, format: ImageFormat): void {
  const output = sourceDocument(file, "output");
  const working = sourceDocument(file, "original");
  let pixmap: mupdf.Pixmap | undefined;
  try {
    if (output?.countPages() !== 1 || working?.countPages() !== 1) {
      fail(file, "apply-failed");
      return;
    }
    const drawn = drawnAtOne(output);
    pixmap = drawn.pixmap;
    const { image } = drawn;
    const encoded = format === "png" ? pixmap.asPNG() : format === "jpeg" ? pixmap.asJPEG(JPEG_QUALITY, false) : undefined;
    const bytes = encoded?.slice().buffer;
    const before = format === "jpeg" ? beforeOf(working) : undefined;
    const transfer = [image.rgba.buffer, ...(bytes === undefined ? [] : [bytes]), ...(before === undefined ? [] : [before.rgba.buffer])];
    post({ type: "encoded", file, image, ...(bytes !== undefined && { bytes }), ...(before !== undefined && { before }) }, transfer);
  } catch {
    fail(file, "apply-failed");
  } finally {
    pixmap?.destroy();
  }
}

/** The working copy's one page at one pixel a point. */
function beforeOf(working: mupdf.Document): Pixels {
  const { pixmap, image } = drawnAtOne(working);
  pixmap.destroy();
  return image;
}
