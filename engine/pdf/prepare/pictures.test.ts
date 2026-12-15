// T31's "no picture changed", judged before and after the passes that delete a foreign layer.
import * as mupdf from "mupdf";
import { afterEach, describe, expect, test, vi } from "vitest";
import { picturesOn, placesOf, samePictures } from "./pictures";

const SIZE = 200;
const LAYER = "BT 3 Tr /F 12 Tf 20 100 Td (Hidden layer) Tj ET";
// A 2 x 2 grey picture written inside the content, its samples in hexadecimal.
const inline = (samples: string) => `q 40 0 0 40 120 120 cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID ${samples}> EI Q`;

/** A JPEG of a grey ramp, as a scan's picture. */
function jpeg(comment = false): Uint8Array {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 64, 64], false);
  try {
    const samples = pixmap.getPixels();
    samples.forEach((_, at) => (samples[at] = at % 251));
    const bytes = pixmap.asJPEG(80, false).slice();
    // A comment segment after the start of image: other bytes, the same pixels.
    return comment ? Uint8Array.from([...bytes.subarray(0, 2), 0xff, 0xfe, 0, 6, 0x6e, 0x6f, 0x74, 0x65, ...bytes.subarray(2)]) : bytes;
  } finally {
    pixmap.destroy();
  }
}

/** A page that draws a JPEG picture as an image object, then `content`, with a hidden layer over it. */
function scan(content = ""): { readonly document: mupdf.PDFDocument; readonly page: mupdf.PDFPage; readonly image: mupdf.PDFObject } {
  const document = new mupdf.PDFDocument();
  const image = document.addImage(new mupdf.Image(jpeg()));
  const font = document.addSimpleFont(new mupdf.Font("Helvetica"));
  document.insertPage(-1, document.addPage([0, 0, SIZE, SIZE], 0, { XObject: { Im0: image }, Font: { F: font } }, `q ${SIZE} 0 0 ${SIZE} 0 0 cm /Im0 Do Q\n${content}\n${LAYER}`));
  return { document, page: document.loadPage(0), image };
}

/** The layer deleted as T31's passes delete text: one Redact annotation, text only. */
function deleteText(page: mupdf.PDFPage): void {
  page.createAnnotation("Redact").setQuadPoints([[0, 0, SIZE, 0, 0, SIZE, SIZE, SIZE]]);
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("samePictures", () => {
  test("untouched pictures pass without decoding any picture", () => {
    const decodes = vi.spyOn(mupdf.Image.prototype, "toPixmap");
    const { document, page } = scan();
    const before = picturesOn(document, page);
    deleteText(page);
    expect(samePictures(document, page, before)).toBe(true);
    expect(decodes).not.toHaveBeenCalled();
  });

  test("a picture whose stored bytes change fails, though its pixels are the same", () => {
    const { document, page, image } = scan();
    const before = picturesOn(document, page);
    deleteText(page);
    image.writeRawStream(jpeg(true));
    expect(samePictures(document, page, before)).toBe(false);
  });

  test("a picture whose dictionary changes fails", () => {
    const { document, page, image } = scan();
    const before = picturesOn(document, page);
    deleteText(page);
    image.put("Interpolate", document.newBoolean(true));
    expect(samePictures(document, page, before)).toBe(false);
  });

  test("a picture whose soft mask changes fails", () => {
    const document = new mupdf.PDFDocument();
    const grey = { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray" };
    const mask = document.addRawStream("\x00\xff\x80\x40", grey);
    const image = document.addRawStream("\x10\x20\x30\x40", { ...grey, SMask: mask });
    document.insertPage(-1, document.addPage([0, 0, SIZE, SIZE], 0, { XObject: { Im0: image } }, `q ${SIZE} 0 0 ${SIZE} 0 0 cm /Im0 Do Q`));
    const page = document.loadPage(0);
    const before = picturesOn(document, page);
    mask.writeRawStream(Uint8Array.from([1, 2, 3, 4]));
    expect(samePictures(document, page, before)).toBe(false);
  });

  test("a picture drawn elsewhere fails", () => {
    const { document, page } = scan();
    const before = picturesOn(document, page);
    page.getObject().get("Contents").writeStream(`q ${SIZE} 0 0 ${SIZE} 0 1 cm /Im0 Do Q`);
    expect(samePictures(document, page, before)).toBe(false);
  });

  test("a picture written inside the content is compared by its pixels", () => {
    const decodes = vi.spyOn(mupdf.Image.prototype, "toPixmap");
    const { document, page } = scan(inline("00FF80C0"));
    const before = picturesOn(document, page);
    expect(decodes).toHaveBeenCalledTimes(1);
    deleteText(page);
    expect(samePictures(document, page, before)).toBe(true);
    expect(decodes).toHaveBeenCalledTimes(2);
  });

  test("a picture written inside the content with other pixels fails", () => {
    const { document, page } = scan(inline("00FF80C0"));
    const before = picturesOn(document, page);
    page.getObject().get("Contents").writeStream(`q ${SIZE} 0 0 ${SIZE} 0 0 cm /Im0 Do Q\n${inline("00FF80C1")}`);
    expect(samePictures(document, page, before)).toBe(false);
  });
});

test("placesOf gives each picture's matrix and size without decoding it", () => {
  const decodes = vi.spyOn(mupdf.Image.prototype, "toPixmap");
  const { page } = scan(inline("00FF80C0"));
  expect(placesOf(page)).toEqual([`${SIZE} 0 0 ${SIZE} 0 0 64x64`, "40 0 0 40 120 40 2x2"]);
  expect(decodes).not.toHaveBeenCalled();
});
