// Whether letters show on a page as it is drawn: preparation's test of every letter over a picture
// (docs/designs/ocr-and-images.md, T30). The page is drawn four times: whole; without its text; and
// its text alone, on white and on black.
import * as mupdf from "mupdf";
import type { Box } from "../model/geometry";

// How far, in levels of 255, a pixel of a letter must change for the letter to show: a letter drawn
// almost in the colour behind it does not.
const SHOWS_CONTRAST = 32;
// How many pixels a point a drawing has, unless that would pass `MOST_PIXELS`.
const SHOWS_SCALE = 4;
// The most pixels one drawing holds (T30's starting value): a whole page at `SHOWS_SCALE` can be large.
const MOST_PIXELS = 16_000_000;
// The share of a letter's own ink that must change the page for the letter to show.
const SHOWS_SHARE = 0.5;

/** What a drawing keeps: everything, everything but its text, or its text alone. */
type Layer = "all" | "without" | "alone";

// A device callback's colour has as many components as its space; the device's methods take four.
const asColour = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): mupdf.Color => [a, b, c, d];

/**
 * `to`, passed the page as `layer` draws it: every call but text; or the text alone, with no clip,
 * so a clip that cuts a letter counts against it.
 */
function only(layer: Exclude<Layer, "all">, to: mupdf.Device, failed: () => void): mupdf.Device {
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted.
  const safely = <A extends unknown[]>(call: (...args: A) => void) => (...args: A) => {
    try {
      call(...args);
    } catch {
      failed();
    }
  };
  if (layer === "alone") {
    return new mupdf.Device({
      fillText: safely((text, ctm, space, colour, alpha) => to.fillText(text, ctm, space, asColour(colour), alpha)),
      strokeText: safely((text, stroke, ctm, space, colour, alpha) => to.strokeText(text, stroke, ctm, space, asColour(colour), alpha)),
    });
  }
  return new mupdf.Device({
    fillPath: safely((path, evenOdd, ctm, space, colour, alpha) => to.fillPath(path, evenOdd, ctm, space, asColour(colour), alpha)),
    strokePath: safely((path, stroke, ctm, space, colour, alpha) => to.strokePath(path, stroke, ctm, space, asColour(colour), alpha)),
    fillShade: safely((...args) => to.fillShade(...args)),
    fillImage: safely((...args) => to.fillImage(...args)),
    fillImageMask: safely((image, ctm, space, colour, alpha) => to.fillImageMask(image, ctm, space, asColour(colour), alpha)),
    clipPath: safely((...args) => to.clipPath(...args)),
    clipStrokePath: safely((...args) => to.clipStrokePath(...args)),
    clipText: safely((...args) => to.clipText(...args)),
    clipStrokeText: safely((...args) => to.clipStrokeText(...args)),
    clipImageMask: safely((...args) => to.clipImageMask(...args)),
    popClip: safely(() => to.popClip()),
    beginMask: safely((area, luminosity, space, colour) => to.beginMask(area, luminosity, space, asColour(colour))),
    endMask: safely(() => to.endMask()),
    beginGroup: safely((...args) => to.beginGroup(...args)),
    endGroup: safely(() => to.endGroup()),
    beginTile: (...args) => {
      try {
        return to.beginTile(...args);
      } catch {
        failed();
        return 0;
      }
    },
    endTile: safely(() => to.endTile()),
    beginLayer: safely((...args) => to.beginLayer(...args)),
    endLayer: safely(() => to.endLayer()),
  });
}

/** The pixel rectangle `box` covers at `scale` pixels a point. */
const pixelsOf = (box: Box, scale: number): mupdf.Rect => [Math.floor(box.x0 * scale), Math.floor(box.y0 * scale), Math.ceil(box.x1 * scale), Math.ceil(box.y1 * scale)];

/** The `bounds` of the page drawn at `scale` with `layer` on a `background` of 0 or 255, three bytes a pixel; undefined when drawing failed. */
function drawn(page: mupdf.Page, bounds: mupdf.Rect, scale: number, layer: Layer, background: number): Uint8ClampedArray | undefined {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bounds, false);
  let failed = false;
  try {
    pixmap.clear(background);
    const draw = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    const device = layer === "all" ? draw : only(layer, draw, () => (failed = true));
    try {
      page.run(device, mupdf.Matrix.scale(scale, scale));
      device.close();
      if (device !== draw) draw.close();
    } finally {
      if (device !== draw) device.destroy();
      draw.destroy();
    }
    return failed ? undefined : pixmap.getPixels().slice();
  } finally {
    pixmap.destroy();
  }
}

/** For each pixel of an area as drawn: whether the page's text inks it, and whether it changes the page there. */
interface Seen {
  readonly bounds: mupdf.Rect;
  readonly scale: number;
  readonly inked: Uint8Array;
  readonly shown: Uint8Array;
}

/** The four drawings of `area`, two at a time; undefined when one failed. */
function seen(page: mupdf.Page, area: Box): Seen | undefined {
  const scale = Math.min(SHOWS_SCALE, Math.sqrt(MOST_PIXELS / Math.max((area.x1 - area.x0) * (area.y1 - area.y0), 1)));
  const bounds = pixelsOf(area, scale);
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray | number, at: number) =>
    [0, 1, 2].some((channel) => Math.abs((a[at + channel] ?? 0) - (typeof b === "number" ? b : (b[at + channel] ?? 0))) >= SHOWS_CONTRAST);
  const count = (bounds[2] - bounds[0]) * (bounds[3] - bounds[1]);
  // On white and on black, so a white letter counts.
  const onWhite = drawn(page, bounds, scale, "alone", 255);
  const onBlack = onWhite && drawn(page, bounds, scale, "alone", 0);
  if (onWhite === undefined || onBlack === undefined) return undefined;
  const inked = new Uint8Array(count);
  for (let at = 0; at < count; at++) inked[at] = differs(onWhite, 255, at * 3) || differs(onBlack, 0, at * 3) ? 1 : 0;
  const all = drawn(page, bounds, scale, "all", 255);
  const bare = all && drawn(page, bounds, scale, "without", 255);
  if (all === undefined || bare === undefined) return undefined;
  const shown = new Uint8Array(count);
  for (let at = 0; at < count; at++) shown[at] = inked[at] === 1 && differs(all, bare, at * 3) ? 1 : 0;
  return { bounds, scale, inked, shown };
}

/** Whether, of the pixels inside `letter` that the text inks, at least `SHOWS_SHARE` change the page. */
function letterShows({ bounds, scale, inked, shown }: Seen, letter: Box): boolean {
  const [x0, y0, x1, y1] = pixelsOf(letter, scale);
  const width = bounds[2] - bounds[0];
  let ink = 0;
  let changed = 0;
  for (let y = Math.max(y0, bounds[1]); y < Math.min(y1, bounds[3]); y++) {
    for (let x = Math.max(x0, bounds[0]); x < Math.min(x1, bounds[2]); x++) {
      const at = (y - bounds[1]) * width + (x - bounds[0]);
      ink += inked[at] ?? 0;
      changed += shown[at] ?? 0;
    }
  }
  return ink > 0 && changed >= ink * SHOWS_SHARE;
}

/**
 * Whether each of `letters`, inside `area` of the page, shows: of the pixels it inks when the page's
 * text is drawn alone, at least `SHOWS_SHARE` look different on the page with the text and without
 * it; four drawings of the area, however many letters it holds (T30). A letter under a picture or a
 * shape drawn after it, in whole or in most part, or in the colour of what is behind it, does not
 * show. An invisible letter under a visible one is judged by both letters' ink, so it shows.
 * Undefined when drawing failed.
 */
export function visibleLetters(page: mupdf.Page, area: Box, letters: readonly Box[]): boolean[] | undefined {
  const drawings = seen(page, area);
  return drawings && letters.map((letter) => letterShows(drawings, letter));
}
