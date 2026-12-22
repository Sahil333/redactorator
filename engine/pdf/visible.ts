// Whether letters show on a page as it is drawn: preparation's test of every letter over a picture
// (docs/designs/ocr-and-images.md, T30). An area of the page is drawn four times: with the text a
// test judges; without it; and that text alone, on white and on black. The text judged is the page's
// whole text, or the letters on some of its lines, with other lines taken out of every drawing.
import * as mupdf from "mupdf";
import type { Box } from "../model/geometry";
import { around, transform, type Point } from "./geometry";
import { overlap, SAME_PLACE, sameBaseline, type PageGlyph } from "./glyphs";

// How far, in levels of 255, a pixel of a letter must change for the letter to show: a letter drawn
// almost in the colour behind it does not.
const SHOWS_CONTRAST = 32;
// How many pixels a point a drawing has, unless that would pass `MOST_PIXELS`.
const SHOWS_SCALE = 4;
// The most pixels one drawing holds (T30's starting value): a whole page at `SHOWS_SCALE` can be large.
const MOST_PIXELS = 16_000_000;
// The share of a letter's own ink that must change the page for the letter to show.
const SHOWS_SHARE = 0.5;

/** What the page draws, page or display list. */
interface Drawable {
  run(device: mupdf.Device, matrix: mupdf.Matrix): void;
}

/** Some of the page's glyphs, by their origin in page space. */
type Glyphs = (origin: Point) => boolean;

/** The text a test judges, all the page's or some, and the text it takes out of every drawing. */
interface Test {
  readonly judged: "all" | Glyphs;
  readonly dropped?: Glyphs;
}

/** What one drawing keeps of the page's text, and whether it keeps everything else the page draws. */
interface Drawing {
  readonly text: "all" | "none" | Glyphs;
  readonly rest: boolean;
}

// A device callback's colour has as many components as its space; the device's methods take four.
const asColour = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): mupdf.Color => [a, b, c, d];

/**
 * `text` with only the glyphs `keep` takes, each judged by its origin on the page: through `ctm`,
 * which draws the page at `scale` pixels a point. Undefined when it keeps none.
 */
function cut(text: mupdf.Text, ctm: mupdf.Matrix, scale: number, keep: Glyphs): mupdf.Text | undefined {
  const kept = new mupdf.Text();
  let any = false;
  text.walk({
    showGlyph(font, trm, glyph, unicode, wmode) {
      const [x, y] = transform(ctm, [trm[4], trm[5]]);
      if (!keep([x / scale, y / scale])) return;
      kept.showGlyph(font, trm, glyph, unicode, wmode);
      any = true;
    },
  });
  if (any) return kept;
  kept.destroy();
  return undefined;
}

/**
 * `to`, passed the page as `drawing` keeps it at `scale`. Text alone is drawn with no clip, so a clip
 * that cuts a letter counts against it.
 */
function only({ text, rest }: Drawing, scale: number, to: mupdf.Device, failed: () => void): mupdf.Device {
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted.
  const safely = <A extends unknown[]>(call: (...args: A) => void) => (...args: A) => {
    try {
      call(...args);
    } catch {
      failed();
    }
  };
  // A display list holds its paths inside its own memory, so a path left to the garbage collector is
  // freed after its list, and stops the worker: each is let go before its call returns.
  const lent = (path: mupdf.Path, draw: () => void) => {
    try {
      draw();
    } finally {
      path.destroy();
    }
  };
  const texts = (each: mupdf.Text, ctm: mupdf.Matrix, show: (text: mupdf.Text) => void) => {
    const kept = typeof text === "function" ? cut(each, ctm, scale, text) : each;
    if (kept === undefined) return;
    try {
      show(kept);
    } finally {
      if (kept !== each) kept.destroy();
    }
  };
  const shown =
    text === "none"
      ? {}
      : {
          fillText: safely((each: mupdf.Text, ctm: mupdf.Matrix, space: mupdf.ColorSpace, colour: number[], alpha: number) =>
            texts(each, ctm, (kept) => to.fillText(kept, ctm, space, asColour(colour), alpha)),
          ),
          strokeText: safely((each: mupdf.Text, stroke: mupdf.StrokeState, ctm: mupdf.Matrix, space: mupdf.ColorSpace, colour: number[], alpha: number) =>
            texts(each, ctm, (kept) => to.strokeText(kept, stroke, ctm, space, asColour(colour), alpha)),
          ),
        };
  if (!rest) return new mupdf.Device(shown);
  return new mupdf.Device({
    ...shown,
    fillPath: safely((path, evenOdd, ctm, space, colour, alpha) => lent(path, () => to.fillPath(path, evenOdd, ctm, space, asColour(colour), alpha))),
    strokePath: safely((path, stroke, ctm, space, colour, alpha) => lent(path, () => to.strokePath(path, stroke, ctm, space, asColour(colour), alpha))),
    fillShade: safely((...args) => to.fillShade(...args)),
    fillImage: safely((...args) => to.fillImage(...args)),
    fillImageMask: safely((image, ctm, space, colour, alpha) => to.fillImageMask(image, ctm, space, asColour(colour), alpha)),
    clipPath: safely((path, evenOdd, ctm) => lent(path, () => to.clipPath(path, evenOdd, ctm))),
    clipStrokePath: safely((path, stroke, ctm) => lent(path, () => to.clipStrokePath(path, stroke, ctm))),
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

/** The `bounds` of the page drawn at `scale` as `drawing` keeps it, on a `background` of 0 or 255, three bytes a pixel; undefined when drawing failed. */
function drawn(page: Drawable, bounds: mupdf.Rect, scale: number, drawing: Drawing, background: number): Uint8ClampedArray | undefined {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bounds, false);
  let failed = false;
  try {
    pixmap.clear(background);
    const draw = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    const whole = drawing.text === "all" && drawing.rest;
    const device = whole ? draw : only(drawing, scale, draw, () => (failed = true));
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

/** For each pixel of an area as drawn: whether the judged text inks it, and whether it changes the page there. */
interface Seen {
  readonly bounds: mupdf.Rect;
  readonly scale: number;
  readonly inked: Uint8Array;
  readonly shown: Uint8Array;
}

const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray | number, at: number) =>
  [0, 1, 2].some((channel) => Math.abs((a[at + channel] ?? 0) - (typeof b === "number" ? b : (b[at + channel] ?? 0))) >= SHOWS_CONTRAST);

/** The page drawn whole but for the text `test` drops, and drawn without the text it judges as well. */
function pageDrawings({ judged, dropped }: Test): readonly [Drawing, Drawing] {
  const all: Drawing = { text: dropped === undefined ? "all" : (origin) => !dropped(origin), rest: true };
  const bare: Drawing = { text: judged === "all" ? "none" : (origin) => !judged(origin) && dropped?.(origin) !== true, rest: true };
  return [all, bare];
}

/** For each of `count` pixels, 1 where `marked` says so of its offset in three-byte pixels. */
function pixelsWhere(count: number, marked: (at: number) => boolean): Uint8Array {
  const pixels = new Uint8Array(count);
  for (let at = 0; at < count; at++) pixels[at] = marked(at * 3) ? 1 : 0;
  return pixels;
}

/** The four drawings of `area`, two at a time; undefined when one failed. */
function seen(page: Drawable, test: Test, area: Box): Seen | undefined {
  const scale = Math.min(SHOWS_SCALE, Math.sqrt(MOST_PIXELS / Math.max((area.x1 - area.x0) * (area.y1 - area.y0), 1)));
  const bounds = pixelsOf(area, scale);
  const count = (bounds[2] - bounds[0]) * (bounds[3] - bounds[1]);
  // On white and on black, so a white letter counts.
  const alone: Drawing = { text: test.judged, rest: false };
  const onWhite = drawn(page, bounds, scale, alone, 255);
  const onBlack = onWhite && drawn(page, bounds, scale, alone, 0);
  if (onWhite === undefined || onBlack === undefined) return undefined;
  const inked = pixelsWhere(count, (at) => differs(onWhite, 255, at) || differs(onBlack, 0, at));
  const [whole, without] = pageDrawings(test);
  const all = drawn(page, bounds, scale, whole, 255);
  const bare = all && drawn(page, bounds, scale, without, 255);
  if (all === undefined || bare === undefined) return undefined;
  const shown = pixelsWhere(count, (at) => inked[at / 3] === 1 && differs(all, bare, at));
  return { bounds, scale, inked, shown };
}

/** Of the pixels inside `letter` that the judged text inks, how many there are and how many change the page. */
function inkOf({ bounds, scale, inked, shown }: Seen, letter: Box): { readonly ink: number; readonly changed: number } {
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
  return { ink, changed };
}

const shows = ({ ink, changed }: { readonly ink: number; readonly changed: number }) => ink > 0 && changed >= ink * SHOWS_SHARE;

/**
 * Whether each of `letters`, inside `area` of the page, shows: of the pixels it inks when the page's
 * text is drawn alone, at least `SHOWS_SHARE` look different on the page with the text and without
 * it; four drawings of the area, however many letters it holds (T30). A letter under a picture or a
 * shape drawn after it, in whole or in most part, or in the colour of what is behind it, does not
 * show. A letter is judged by all the ink in its box, so another line's letter whose box overlaps
 * its own lends it its ink: `ownLinesShow` judges such a letter. Undefined when drawing failed.
 */
export function visibleLetters(page: mupdf.Page, area: Box, letters: readonly Box[]): boolean[] | undefined {
  const drawings = seen(page, { judged: "all" }, area);
  return drawings && letters.map((letter) => shows(inkOf(drawings, letter)));
}

const reach = (letters: readonly PageGlyph[]) => around(letters.flatMap(({ box }): Point[] => [[box.x0, box.y0], [box.x1, box.y1]]));

/** Some of the page's lines, tested together: their baselines, their glyphs, and the letters of them judged. */
interface Lines {
  readonly baselines: number[];
  readonly glyphs: PageGlyph[];
  readonly letters: PageGlyph[];
}

/**
 * `letters` by their lines, each line with every glyph of `glyphs` on its baseline, and the lines
 * put together where none of one line's boxes meets another's: no tested letter's box then holds
 * another tested line's ink. Lines a few points apart, whose boxes meet, alternate between sets.
 */
function linesOf(letters: readonly PageGlyph[], glyphs: readonly PageGlyph[]): Lines[] {
  const sets: Lines[] = [];
  for (const letter of letters) {
    const placed = sets.find(({ letters: judged }) => judged.some((each) => sameBaseline(each, letter)));
    if (placed !== undefined) {
      placed.letters.push(letter);
      continue;
    }
    const baseline = letter.origin[1];
    const line = glyphs.filter((glyph) => glyph.c.trim() !== "" && sameBaseline(glyph, letter));
    const free = sets.find((set) => !set.glyphs.some((each) => line.some((glyph) => overlap(each.box, glyph.box))));
    if (free === undefined) sets.push({ baselines: [baseline], glyphs: line, letters: [letter] });
    else {
      free.baselines.push(baseline);
      free.glyphs.push(...line);
      free.letters.push(letter);
    }
  }
  return sets;
}

/**
 * Whether each of `letters` shows by its own line's ink: the glyphs of `glyphs` on its baseline drawn
 * alone, and the page with and without them, over the area the letters cover; four drawings for each
 * set of lines whose boxes meet none of each other's. The other sets' lines are taken out of every
 * drawing, so another line's ink in a letter's box counts for neither verdict, and two copies of a
 * line drawn a little apart, as a program draws bold, do not hide each other. `undefined` for a
 * letter whose line inks nothing in its box, as one whose glyph MuPDF draws with another origin than
 * it reads (T30's test then stands). Undefined when drawing failed.
 */
export function ownLinesShow(page: mupdf.Page, letters: readonly PageGlyph[], glyphs: readonly PageGlyph[]): (boolean | undefined)[] | undefined {
  const sets = linesOf(letters, glyphs);
  if (sets.length === 0) return [];
  const verdicts = new Map<PageGlyph, boolean | undefined>();
  const list = page.toDisplayList();
  try {
    const onLines = (baselines: readonly number[]) => ([, y]: Point) => baselines.some((baseline) => Math.abs(y - baseline) <= SAME_PLACE);
    for (const set of sets) {
      const others = sets.filter((each) => each !== set).flatMap(({ baselines }) => baselines);
      const drawings = seen(list, { judged: onLines(set.baselines), dropped: onLines(others) }, reach(set.letters));
      if (drawings === undefined) return undefined;
      for (const letter of set.letters) {
        const ink = inkOf(drawings, letter.box);
        verdicts.set(letter, ink.ink > 0 ? shows(ink) : undefined);
      }
    }
  } finally {
    list.destroy();
  }
  return letters.map((letter) => verdicts.get(letter));
}
