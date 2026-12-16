// An image file as a document (docs/designs/ocr-and-images.md, T38): the browser decodes it, and the
// PDF worker wraps its pixels as a one-page PDF, one point a pixel, which preparation then takes as a
// scanned page.
import * as mupdf from "mupdf";
import type { Pixels } from "../model/document";

/**
 * A one-page PDF of `image`'s width and height in points, which draws the image over the whole page.
 * The pixels are opaque, so only their colour is kept.
 */
export function wrap({ width, height, rgba }: Pixels): Uint8Array<ArrayBuffer> {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  const document = new mupdf.PDFDocument();
  let image: mupdf.Image | undefined;
  let buffer: mupdf.Buffer | undefined;
  try {
    const samples = pixmap.getPixels();
    const stride = pixmap.getStride();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = (y * width + x) * 4;
        const to = y * stride + x * 3;
        samples[to] = rgba[from] ?? 0;
        samples[to + 1] = rgba[from + 1] ?? 0;
        samples[to + 2] = rgba[from + 2] ?? 0;
      }
    }
    image = new mupdf.Image(pixmap);
    const resources = document.newDictionary();
    const xobjects = document.newDictionary();
    xobjects.put("Im0", document.addImage(image));
    resources.put("XObject", xobjects);
    // The image's unit square stretched over the page; PDF's y axis runs up, an image's first row is its top.
    const page = document.addPage([0, 0, width, height], 0, resources, `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`);
    document.insertPage(-1, page);
    buffer = document.saveToBuffer("compress");
    return buffer.asUint8Array().slice();
  } finally {
    buffer?.destroy();
    image?.destroy();
    document.destroy();
    pixmap.destroy();
  }
}
