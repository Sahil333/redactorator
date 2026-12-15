// A page's pictures as OCR reads them (docs/designs/ocr-and-images.md, T8 to T11, T42): each
// picture's own pixels, decoded by MuPDF, turned to the quarter turn at which the page draws it and
// un-mirrored, and scaled down when a side is over the limit; and the engine's words taken back to
// the page through the picture's placement.
import * as mupdf from "mupdf";
import type { Picture } from "../model/document";
import type { OcrPageErrorCode } from "../model/errors";
import type { Matrix, PagePoint, Quad } from "../model/geometry";
import type { PageWord } from "../ocr-protocol/messages";
import { eachDrawnImage, isPictureToRead } from "../pdf/images";
import type { EnginePixels, EngineWord } from "./ocrEngine";

/** T42: a longer side is scaled down to this for reading. */
export const MAX_SIDE = 3300;
/** T42: a picture of more pixels is not decoded for reading. */
const MAX_PIXELS = 40_000_000;

/** How a picture is turned to be read upright (T10): mirrored first, or not, then turned clockwise by `quarters` quarter turns. */
export interface Turn {
  readonly mirrored: boolean;
  readonly quarters: 0 | 1 | 2 | 3;
}

const quarter = (n: number): Turn["quarters"] => (n === 1 || n === 2 || n === 3 ? n : 0);

/**
 * The turn at which `place` draws a picture: whether the page shows it mirrored, and the quarter
 * turn nearest to how far its rows lean clockwise in page space, where y grows down.
 */
export function turnOf([a, b, c, d]: Matrix): Turn {
  const mirrored = a * d - b * c < 0;
  const [x, y] = mirrored ? [-a, -b] : [a, b];
  const angle = Math.atan2(y, x) / (Math.PI / 2);
  return { mirrored, quarters: quarter((((Math.round(angle) % 4) + 4) % 4) % 4) };
}

const apply = ([a, b, c, d, e, f]: Matrix, [x, y]: PagePoint): PagePoint => [a * x + c * y + e, b * x + d * y + f];

/** `first`, then `second`. */
const then = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l];

function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** From a picture's own pixels, `width` by `height`, to the pixels it is read in after `turn`, and the read picture's size. */
function turned(width: number, height: number, { mirrored, quarters }: Turn): { readonly matrix: Matrix; readonly width: number; readonly height: number } {
  let matrix: Matrix = mirrored ? [-1, 0, 0, 1, width, 0] : [1, 0, 0, 1, 0, 0];
  let [w, h] = [width, height];
  for (let turn = 0; turn < quarters; turn++) {
    // A quarter turn clockwise in a frame where y grows down: (x, y) goes to (h - y, x).
    matrix = then(matrix, [0, 1, -1, 0, h, 0]);
    [w, h] = [h, w];
  }
  return { matrix, width: w, height: h };
}

/** The scale a picture of `width` by `height` is read at: 1, or less when a side is over `MAX_SIDE`. */
export const scaleFor = (width: number, height: number): number => Math.min(1, MAX_SIDE / Math.max(width, height));

/** A picture's samples as MuPDF decodes them: grey or RGB, or a stencil mask's coverage, where 255 paints. */
interface Samples {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly stride: number;
  readonly data: Uint8ClampedArray;
  readonly mask: boolean;
}

/** The grey level, or the red, green and blue, of the sample at (x, y), as RGB. */
function rgbAt(samples: Samples, x: number, y: number): [number, number, number] {
  const at = y * samples.stride + x * samples.channels;
  const first = samples.data[at] ?? 0;
  if (samples.mask) return [255 - first, 255 - first, 255 - first];
  if (samples.channels < 3) return [first, first, first];
  return [first, samples.data[at + 1] ?? 0, samples.data[at + 2] ?? 0];
}

/**
 * The picture's pixels as the engine reads them: turned by `turn`, then scaled by `scale`, each
 * read pixel the average of the turned pixels it covers.
 */
function readPixels(samples: Samples, turn: Turn, scale: number): EnginePixels {
  const frame = turned(samples.width, samples.height, turn);
  const back = invert(frame.matrix);
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const [top, bottom] = [Math.floor(y / scale), Math.max(Math.floor(y / scale) + 1, Math.floor((y + 1) / scale))];
    for (let x = 0; x < width; x++) {
      const [left, right] = [Math.floor(x / scale), Math.max(Math.floor(x / scale) + 1, Math.floor((x + 1) / scale))];
      let [r, g, b, count] = [0, 0, 0, 0];
      for (let ty = top; ty < Math.min(bottom, frame.height); ty++) {
        for (let tx = left; tx < Math.min(right, frame.width); tx++) {
          // The centre of the turned pixel, back in the picture's own pixels.
          const [sx, sy] = apply(back, [tx + 0.5, ty + 0.5]);
          const [pr, pg, pb] = rgbAt(samples, Math.min(samples.width - 1, Math.floor(sx)), Math.min(samples.height - 1, Math.floor(sy)));
          r += pr;
          g += pg;
          b += pb;
          count++;
        }
      }
      const at = (y * width + x) * 4;
      rgba[at] = r / count;
      rgba[at + 1] = g / count;
      rgba[at + 2] = b / count;
      rgba[at + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/** A picture's samples, decoded by MuPDF: its colour as grey or RGB, without its transparency, or a stencil mask's coverage. */
function decode(image: mupdf.Image): Samples {
  const pixmap = image.toPixmap();
  try {
    const colour = pixmap.getColorSpace();
    const plain = colour === null ? pixmap : pixmap.convertToColorSpace(colour.isGray() ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB, false);
    try {
      return {
        width: plain.getWidth(),
        height: plain.getHeight(),
        channels: plain.getNumberOfComponents() + plain.getAlpha(),
        stride: plain.getStride(),
        data: plain.getPixels().slice(),
        mask: colour === null,
      };
    } finally {
      if (plain !== pixmap) plain.destroy();
    }
  } finally {
    pixmap.destroy();
  }
}

/** A listed picture's pixels, decoded, turned and scaled to read, or why it can't be read. */
export type Decoded = EnginePixels | Extract<OcrPageErrorCode, "picture-unreadable" | "picture-too-large">;

/** From the pixels a picture is read in back to page space: unscaled, turned back, into its unit square, then by its placement. */
export function readToPage({ place, width, height }: Picture, turn: Turn): Matrix {
  const scale = scaleFor(width, height);
  const fromRead: Matrix = [1 / scale, 0, 0, 1 / scale, 0, 0];
  return then(then(then(fromRead, invert(turned(width, height, turn).matrix)), [1 / width, 0, 0, 1 / height, 0, 0]), place);
}

const samePlace = (a: Matrix, b: Matrix) => a.every((n, at) => Math.abs(n - (b[at] ?? NaN)) < 1e-3);

/**
 * Decodes each listed picture of `page` that `wanted` asks for, by its place in the list, from the
 * images the page draws: the listed pictures are those images that T9's rule takes, in the order
 * the page draws them. A picture over `MAX_PIXELS` is not decoded.
 */
export function decodePictures(page: mupdf.Page, listed: readonly Picture[], wanted: ReadonlySet<number>): Map<number, Decoded> {
  const decoded = new Map<number, Decoded>();
  let index = 0;
  eachDrawnImage(page, (image, ctm) => {
    const [width, height] = [image.getWidth(), image.getHeight()];
    if (!isPictureToRead(ctm, width, height)) return;
    const at = index++;
    const picture = listed[at];
    if (picture === undefined || !wanted.has(at)) return;
    if (picture.width !== width || picture.height !== height || !samePlace(picture.place, ctm)) {
      decoded.set(at, "picture-unreadable");
      return;
    }
    if (width * height > MAX_PIXELS) {
      decoded.set(at, "picture-too-large");
      return;
    }
    try {
      decoded.set(at, readPixels(decode(image), turnOf(picture.place), scaleFor(width, height)));
    } catch {
      decoded.set(at, "picture-unreadable");
    }
  });
  for (const at of wanted) if (!decoded.has(at)) decoded.set(at, "picture-unreadable");
  return decoded;
}

/** The engine's words of one picture on the page: their quads taken by `toPage`, their lines moved past `lines` used by earlier pictures. */
export function wordsOnPage(words: readonly EngineWord[], toPage: Matrix, lines: number): PageWord[] {
  return words.map(({ text, quad: [a, b, c, d], line, score }) => {
    const quad: Quad = [apply(toPage, a), apply(toPage, b), apply(toPage, c), apply(toPage, d)];
    return { text, quad, line: line + lines, score };
  });
}

/**
 * The engine's words of a picture, read once for a document by its key (T11): the same picture
 * object on another page, at the same turn, is not read again. Its words are kept in the pixels it
 * was read in, and go to each page through that page's placement.
 */
export function pictureCache(): { get(picture: Picture, turn: Turn): EngineWord[] | undefined; set(picture: Picture, turn: Turn, words: EngineWord[]): void } {
  const read = new Map<string, EngineWord[]>();
  const keyOf = (picture: Picture, { mirrored, quarters }: Turn) => `${picture.key} ${mirrored} ${quarters}`;
  return {
    get: (picture, turn) => read.get(keyOf(picture, turn)),
    set: (picture, turn, words) => read.set(keyOf(picture, turn), words),
  };
}
