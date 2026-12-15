import * as mupdf from "mupdf";
import { MIN_PICTURE_PIXELS, MIN_PICTURE_POINTS, type Picture, type PlacedImage } from "../model/document";
import type { PageIndex } from "../model/geometry";
import { fingerprintOf, GRID_COLUMNS, GRID_ROWS, MIN_IMAGE_SIDE } from "../model/images";
import { around, transform } from "./geometry";

/**
 * The image's average brightness in each cell of a 9 × 8 grid, row by row; for a stencil mask,
 * which has no colour, how much of each cell it paints.
 */
function greyGrid(image: mupdf.Image): number[] {
  const pixmap = image.toPixmap();
  try {
    const grey = pixmap.getColorSpace() === null ? pixmap : pixmap.convertToColorSpace(mupdf.ColorSpace.DeviceGray, false);
    try {
      const width = grey.getWidth();
      const height = grey.getHeight();
      const stride = grey.getStride();
      const samples = grey.getPixels();
      const cells: number[] = [];
      for (let row = 0; row < GRID_ROWS; row++) {
        for (let column = 0; column < GRID_COLUMNS; column++) {
          let sum = 0;
          let count = 0;
          for (let y = Math.floor((row * height) / GRID_ROWS); y < Math.floor(((row + 1) * height) / GRID_ROWS); y++) {
            for (let x = Math.floor((column * width) / GRID_COLUMNS); x < Math.floor(((column + 1) * width) / GRID_COLUMNS); x++) {
              sum += samples[y * stride + x] ?? 0;
              count++;
            }
          }
          cells.push(sum / count);
        }
      }
      return cells;
    } finally {
      if (grey !== pixmap) grey.destroy();
    }
  } finally {
    pixmap.destroy();
  }
}

/**
 * An image's fingerprint, from its colour, or from its soft mask when the colour alone is plain,
 * as for a black logo or signature whose shape lives in its mask.
 */
function fingerprintOfImage(image: mupdf.Image): string | undefined {
  const colour = fingerprintOf(greyGrid(image));
  if (colour !== undefined) return colour;
  const mask = image.getMask();
  try {
    return mask === null ? undefined : fingerprintOf(greyGrid(mask));
  } finally {
    mask?.destroy();
  }
}

/**
 * Visits each image the page draws, in colour or as a stencil mask, in the order it draws them,
 * with the matrix that places it. The image lives only while `visit` runs, and `visit` must not
 * throw: a throw inside MuPDF's callback could leave it half run.
 */
export function eachDrawnImage(page: mupdf.Page, visit: (image: mupdf.Image, ctm: mupdf.Matrix) => void): void {
  const device = new mupdf.Device({ fillImage: visit, fillImageMask: visit });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
}

/** The images on a page that a box can spread from or to: drawn in colour, or as stencil masks. */
export function placedImages(page: mupdf.Page, index: PageIndex): PlacedImage[] {
  const [px0, py0, px1, py1] = page.getBounds();
  const pageArea = (px1 - px0) * (py1 - py0);
  const found: PlacedImage[] = [];
  eachDrawnImage(page, (image, ctm) => {
    try {
      const width = image.getWidth();
      const height = image.getHeight();
      if (width < MIN_IMAGE_SIDE || height < MIN_IMAGE_SIDE) return;
      // A scan's page is one image, and two scans of one form look alike. A drawing with no area
      // on the page, such as one off its edge, shows nothing to hide.
      const placed = around([transform(ctm, [0, 0]), transform(ctm, [1, 0]), transform(ctm, [0, 1]), transform(ctm, [1, 1])]);
      const shown = Math.max(0, Math.min(placed.x1, px1) - Math.max(placed.x0, px0)) * Math.max(0, Math.min(placed.y1, py1) - Math.max(placed.y0, py0));
      if (shown < 1 || shown > pageArea / 2) return;
      const fingerprint = fingerprintOfImage(image);
      if (fingerprint !== undefined) found.push({ page: index, matrix: ctm, aspect: width / height, fingerprint });
    } catch {
      // An image that can't be read only can't spread, so it is passed over.
    }
  });
  return found;
}

/** Whether a picture drawn by `ctm`, `width` by `height` pixels, is one OCR reads (T9). */
export function isPictureToRead(ctm: mupdf.Matrix, width: number, height: number): boolean {
  const [a, b, c, d] = ctm;
  return Math.hypot(a, b) >= MIN_PICTURE_POINTS && Math.hypot(c, d) >= MIN_PICTURE_POINTS && Math.min(width, height) >= MIN_PICTURE_PIXELS;
}

/** An image object a page's resources name, by what a drawn image can be told by: its size, its depth, and whether it is a stencil mask. */
interface ImageObject {
  readonly number: number;
  readonly signature: string;
}

const signatureOf = (width: number, height: number, bits: number, mask: boolean) => `${width} ${height} ${bits} ${mask}`;

/**
 * The image objects the page's resources name, and those of the forms it draws, all the way down,
 * read from their dictionaries alone. MuPDF.js's `loadImage` keeps every image it loads until the
 * worker ends, so a drawn image is told by what it shares with an object, never by loading one.
 */
function imageObjects(resources: mupdf.PDFObject, found: ImageObject[], seen: Set<number>): void {
  const xobjects = resources.get("XObject");
  if (!xobjects.isDictionary()) return;
  xobjects.forEach((ref) => {
    if (!ref.isIndirect() || seen.has(ref.asIndirect())) return;
    seen.add(ref.asIndirect());
    const object = ref.resolve();
    const subtype = object.get("Subtype");
    if (subtype.isName() && subtype.asName() === "Image") {
      const mask = object.get("ImageMask");
      const isMask = mask.isBoolean() && mask.asBoolean();
      const bits = isMask ? 1 : object.get("BitsPerComponent").asNumber();
      found.push({ number: ref.asIndirect(), signature: signatureOf(object.get("Width").asNumber(), object.get("Height").asNumber(), bits, isMask) });
    } else if (subtype.isName() && subtype.asName() === "Form") {
      imageObjects(object.get("Resources"), found, seen);
    }
  });
}

/**
 * The pictures on a page that OCR reads (T9), in the order the page draws them, each with P3's
 * key: the number of its object; or, for a picture written inside the page's content, or one whose
 * object can't be told apart from another the page names of the same size and depth, the page and
 * its place among the images the page draws.
 */
export function drawnPictures(page: mupdf.PDFPage, index: PageIndex): Picture[] {
  const objects: ImageObject[] = [];
  imageObjects(page.getObject().getInheritable("Resources"), objects, new Set());
  const pictures: Picture[] = [];
  let position = 0;
  eachDrawnImage(page, (image, ctm) => {
    const at = position++;
    const width = image.getWidth();
    const height = image.getHeight();
    if (!isPictureToRead(ctm, width, height)) return;
    // Only an object the drawn image can be told apart by is named; otherwise the picture is named by its place.
    const mask = image.getImageMask();
    const candidates = objects.filter(({ signature }) => signature === signatureOf(width, height, mask ? 1 : image.getBitsPerComponent(), mask));
    const [only] = candidates;
    pictures.push({ key: only !== undefined && candidates.length === 1 ? `${only.number}` : `${index}/${at}`, place: ctm, width, height });
  });
  return pictures;
}
