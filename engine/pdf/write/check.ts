import * as mupdf from "mupdf";
import type { Appearance, OcrRange } from "../../model/document";
import type { Box, PageIndex, Quad } from "../../model/geometry";
import { around, transform, type Point } from "../geometry";
import { centre, glyphsOf, inside, missingGlyphs, movedGlyphs, overlap, type PageGlyph } from "../glyphs";
import { drawnParts, type PathPart } from "../paths";
import { READING_OPTIONS } from "../readingOptions";
import { readsBack } from "../replace";
import { checkStructure } from "../structure";
import { readText, withPage, type CharPlace } from "../text";
import { inQuad, layerLetters, quadOverlaps, WriteRefused, type OcrRemoval, type PageEdits, type Redaction, type StretchLines } from "./common";

/**
 * Text left on a page under its redaction boxes, and under the boxes drawn over marked words of our
 * layer, which lean (T26). Only our own labels may be there: each box's glyphs must spell its
 * label, and any other glyph a box overlaps at all is left behind.
 */
function textUnderBoxes(glyphs: readonly PageGlyph[], redactions: readonly Redaction[], words: readonly OcrRemoval[], appearance: Appearance, layer: (glyph: PageGlyph) => boolean): boolean {
  const ours = (glyph: PageGlyph) => redactions.some(({ box }) => inside(box, centre(glyph.box))) || words.some(({ quad }) => inQuad(quad, centre(glyph.box)));
  // T27: a letter of our OCR layer whose ink only reaches a box, centred in none, is let be.
  const left = glyphs.some(
    (glyph) => glyph.c.trim() !== "" && !ours(glyph) && !layer(glyph) && (redactions.some(({ box }) => overlap(box, glyph.body)) || words.some(({ quad }) => quadOverlaps(quad, glyph.body))),
  );
  // Whitespace carries nothing, and MuPDF can leave a widened space where text was.
  const visible = (text: string) => text.replace(/\s/g, "");
  const spells = (centred: (glyph: PageGlyph) => boolean, printed: string) =>
    visible(glyphs.filter(centred).map((glyph) => glyph.c).join("")) === visible(appearance.label ? printed : "");
  return (
    left ||
    redactions.some(({ box, printed }) => !spells((glyph) => inside(box, centre(glyph.box)), printed)) ||
    words.some(({ quad, printed }) => !spells((glyph) => inQuad(quad, centre(glyph.box)), printed))
  );
}

/**
 * Whether every pixel of `pixmap` that `box` overlaps has one value. MuPDF blanks every pixel
 * a redaction touches, even in part. `ctm` places the image's unit square on the page, its
 * first row at the top.
 */
function blankUnder(pixmap: mupdf.Pixmap, ctm: mupdf.Matrix, box: Box): boolean {
  const width = pixmap.getWidth();
  const height = pixmap.getHeight();
  // The components of one pixel, alpha included; a mask's only one is its alpha.
  const size = pixmap.getNumberOfComponents();
  const stride = pixmap.getStride();
  const samples = pixmap.getPixels();
  // The box's corners in the image's unit square, then the pixel rows and columns they reach.
  const unit = mupdf.Matrix.invert(ctm);
  const corners = [
    transform(unit, [box.x0, box.y0]),
    transform(unit, [box.x1, box.y0]),
    transform(unit, [box.x0, box.y1]),
    transform(unit, [box.x1, box.y1]),
  ];
  const reach = (axis: 0 | 1, count: number): readonly [number, number] => {
    const along = corners.map((corner) => corner[axis]);
    return [Math.max(Math.floor(Math.min(...along) * count), 0), Math.min(Math.ceil(Math.max(...along) * count), count)];
  };
  const [x0, x1] = reach(0, width);
  const [y0, y1] = reach(1, height);
  let first: string | undefined;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const pixel: Point[] = [
        [x / width, y / height],
        [(x + 1) / width, y / height],
        [x / width, (y + 1) / height],
        [(x + 1) / width, (y + 1) / height],
      ];
      if (!overlap(box, around(pixel.map((corner) => transform(ctm, corner))))) continue;
      const offset = y * stride + x * size;
      const value = samples.slice(offset, offset + size).join();
      first ??= value;
      if (value !== first) return false;
    }
  }
  return true;
}

/** Whether an image, or its mask, drawn on the page still shows anything under a box. */
function imagesUnderBoxes(page: mupdf.Page, boxes: readonly Box[]): boolean {
  let shows = false;
  const judge = (image: mupdf.Image, ctm: mupdf.Matrix) => {
    const placed = around([transform(ctm, [0, 0]), transform(ctm, [1, 0]), transform(ctm, [0, 1]), transform(ctm, [1, 1])]);
    const under = boxes.filter((box) => overlap(box, placed));
    if (under.length === 0) return;
    const mask = image.getMask();
    try {
      for (const layer of mask === null ? [image] : [image, mask]) {
        const pixmap = layer.toPixmap();
        try {
          if (under.some((box) => !blankUnder(pixmap, ctm, box))) shows = true;
        } finally {
          pixmap.destroy();
        }
      }
    } finally {
      mask?.destroy();
    }
  };
  // A throw inside MuPDF's callback could leave it half run, so failures are only noted here.
  let failed = false;
  const safely = (image: mupdf.Image, ctm: mupdf.Matrix) => {
    try {
      judge(image, ctm);
    } catch {
      failed = true;
    }
  };
  const device = new mupdf.Device({ fillImage: safely, fillImageMask: safely, clipImageMask: safely });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return shows || failed;
}

// How far, in points, a side may lean and still count as horizontal or vertical, or a path's
// last point miss its first and still return to it.
const ALIGNED = 0.01;
const near = (a: number, b: number) => Math.abs(a - b) <= ALIGNED;

/**
 * A single rectangle with its sides along the page's axes: move, three lines and close, as `re`
 * draws it, or move and four lines back to the start, with or without a close, as some form
 * generators draw a box. Its sides run horizontal and vertical in turn, so a path that goes out
 * and back along the axes is not one.
 */
function isRectangle({ steps, points }: PathPart): boolean {
  const [a, b, c, d, back, ...rest] = points;
  if (a === undefined || b === undefined || c === undefined || d === undefined || rest.length > 0) return false;
  const closed =
    steps === "MLLLZ"
      ? back === undefined
      : (steps === "MLLLL" || steps === "MLLLLZ") && back !== undefined && near(back[0], a[0]) && near(back[1], a[1]);
  const sides = (fixed: 0 | 1, other: 0 | 1) => near(a[fixed], b[fixed]) && near(b[other], c[other]) && near(c[fixed], d[fixed]) && near(d[other], a[other]);
  return closed && (sides(1, 0) || sides(0, 1));
}

const sameBox = (a: Box, b: Box) => near(a.x0, b.x0) && near(a.y0, b.y0) && near(a.x1, b.x1) && near(a.y1, b.y1);
/** The part of `box` inside `bounds`; the two overlap, as a letter centred in `bounds` does. */
const clippedTo = (box: Box, bounds: Box): Box => around([
  [Math.max(box.x0, bounds.x0), Math.max(box.y0, bounds.y0)],
  [Math.min(box.x1, bounds.x1), Math.min(box.y1, bounds.y1)],
]);
const within = (box: Box, part: Box) => part.x0 >= box.x0 && part.y0 >= box.y0 && part.x1 <= box.x1 && part.y1 <= box.y1;

/**
 * The first of the `judged` boxes under which a drawing may not lie, or "failed". `ours` are our own
 * boxes, which are left out. Without `allowWhole` (rule 6), a box may cover part of a single
 * rectangle or straight line, which hide nothing outside it, and no other drawing; a part still
 * wholly under it is refused too, as MuPDF should have removed it. With `allowWhole` (rule 7), a
 * single rectangle or straight line may lie under a box, wholly or in part, and no other drawing may
 * touch it, and clipping paths are judged as drawings too.
 */
function partlyCoveredDrawing(page: mupdf.Page, ours: readonly Box[], judged: readonly Box[], allowWhole: boolean, quads: readonly Quad[]): Box | "failed" | undefined {
  let found: Box | "failed" | undefined;
  const judge = (part: PathPart, grow: number) => {
    const reach = around(part.points);
    const bounds = around([
      [reach.x0 - grow, reach.y0 - grow],
      [reach.x1 + grow, reach.y1 + grow],
    ]);
    // Our own boxes are rectangles exactly the size of one, or the four corners of a leaning one.
    if (isRectangle(part) && ours.some((box) => sameBox(box, bounds))) return;
    if (part.steps === "MLLLZ" && quads.some((quad) => quad.every(([x, y], index) => near(x, part.points[index]?.[0] ?? NaN) && near(y, part.points[index]?.[1] ?? NaN)))) return;
    const simple = isRectangle(part) || part.steps === "ML";
    found ??= judged.find((box) => overlap(box, bounds) && (!simple || (!allowWhole && within(box, bounds))));
  };
  // A throw inside MuPDF's callback could leave it half run, so failures are only noted here.
  drawnParts(
    page,
    (part, grow) => {
      try {
        judge(part, grow);
      } catch {
        found = "failed";
      }
    },
    { clips: allowWhole },
  );
  return found;
}

// How far, in levels of 255, a pixel of a stand-in's letter must change for the letter to show: a
// letter drawn almost in the colour behind it does not.
const SHOWS_CONTRAST = 32;
// How many pixels a point the check draws a stand-in at.
const SHOWS_SCALE = 4;

// A device callback's colour has as many components as its space; the device's methods take four.
const asColour = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): mupdf.Color => [a, b, c, d];

/** What a drawing of a stand-in's box keeps: everything, everything but the stand-in, or the stand-in alone. */
type Layer = "all" | "no-stand-in" | "stand-in";

/**
 * `text`'s glyphs split by where they start, placed on the page by `ctm`: those starting in `box`, which are the stand-in's, as rule 4 lets no other letter be centred there, and the rest.
 */
function split(text: mupdf.Text, ctm: mupdf.Matrix, box: Box): { readonly standIn: mupdf.Text; readonly rest: mupdf.Text } {
  const parts = { standIn: new mupdf.Text(), rest: new mupdf.Text() };
  text.walk({
    showGlyph(font, trm, glyph, unicode, wmode) {
      // A hundredth of an em along the baseline: the first letter starts on the box's edge.
      const [x, y] = transform(ctm, [trm[4] + trm[0] * 0.01, trm[5] + trm[1] * 0.01]);
      (inside(box, [x, y]) ? parts.standIn : parts.rest).showGlyph(font, trm, glyph, unicode, wmode);
    },
  });
  return parts;
}

/**
 * `to`, passed the page as `layer` draws it: every call, with the stand-in's glyphs (those starting
 * in `box`, page space) left out of each text; or the stand-in's glyphs alone, with no clip, so a clip that
 * cuts a letter counts against it.
 */
function only(layer: Exclude<Layer, "all">, box: Box, to: mupdf.Device, failed: () => void): mupdf.Device {
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted.
  const safely = <A extends unknown[]>(call: (...args: A) => void) => (...args: A) => {
    try {
      call(...args);
    } catch {
      failed();
    }
  };
  // The device draws at SHOWS_SCALE; a glyph is placed back in page space, where `box` is.
  const toPage = mupdf.Matrix.scale(1 / SHOWS_SCALE, 1 / SHOWS_SCALE);
  const pick = (text: mupdf.Text, ctm: mupdf.Matrix) => split(text, mupdf.Matrix.concat(ctm, toPage), box)[layer === "stand-in" ? "standIn" : "rest"];
  const text = {
    fillText: safely((text: mupdf.Text, ctm: mupdf.Matrix, space: mupdf.ColorSpace, colour: number[], alpha: number) => to.fillText(pick(text, ctm), ctm, space, asColour(colour), alpha)),
    strokeText: safely((text: mupdf.Text, stroke: mupdf.StrokeState, ctm: mupdf.Matrix, space: mupdf.ColorSpace, colour: number[], alpha: number) =>
      to.strokeText(pick(text, ctm), stroke, ctm, space, asColour(colour), alpha),
    ),
  };
  if (layer === "stand-in") return new mupdf.Device(text);
  return new mupdf.Device({
    ...text,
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

/** The pixel rectangle `box` covers at `SHOWS_SCALE` pixels a point. */
const pixelsOf = (box: Box): mupdf.Rect => [Math.floor(box.x0 * SHOWS_SCALE), Math.floor(box.y0 * SHOWS_SCALE), Math.ceil(box.x1 * SHOWS_SCALE), Math.ceil(box.y1 * SHOWS_SCALE)];

/** The stand-in's `box` of the page drawn with `layer` on a `background` of 0 or 255, three bytes a pixel; undefined when drawing failed. */
function drawn(page: mupdf.Page, box: Box, layer: Layer, background: number): Uint8ClampedArray | undefined {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, pixelsOf(box), false);
  let failed = false;
  try {
    pixmap.clear(background);
    const draw = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    const device = layer === "all" ? draw : only(layer, box, draw, () => (failed = true));
    try {
      page.run(device, mupdf.Matrix.scale(SHOWS_SCALE, SHOWS_SCALE));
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

// The share of a stand-in letter's own ink that must change the page for the letter to show.
const SHOWS_SHARE = 0.5;

/**
 * Whether each of `letters` shows in the stand-in's `box`: of the pixels the letter inks when its
 * text is drawn alone (on white and on black, so a white letter counts), at least `SHOWS_SHARE` look
 * different on the page with its text and without it. A letter under a picture or a shape drawn
 * after it, in whole or in most part, or in the colour of what is behind it, does not show.
 */
function shows(page: mupdf.Page, box: Box, letters: readonly Box[]): boolean {
  const bounds = pixelsOf(box);
  const [all, bare, onWhite, onBlack] = [drawn(page, box, "all", 255), drawn(page, box, "no-stand-in", 255), drawn(page, box, "stand-in", 255), drawn(page, box, "stand-in", 0)];
  if (all === undefined || bare === undefined || onWhite === undefined || onBlack === undefined) return false;
  const width = bounds[2] - bounds[0];
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray | number, at: number) =>
    [0, 1, 2].some((channel) => Math.abs((a[at + channel] ?? 0) - (typeof b === "number" ? b : (b[at + channel] ?? 0))) >= SHOWS_CONTRAST);
  return letters.every((letter) => {
    const [x0, y0, x1, y1] = pixelsOf(letter);
    let inked = 0;
    let shown = 0;
    for (let y = Math.max(y0, bounds[1]); y < Math.min(y1, bounds[3]); y++) {
      for (let x = Math.max(x0, bounds[0]); x < Math.min(x1, bounds[2]); x++) {
        const at = ((y - bounds[1]) * width + (x - bounds[0])) * 3;
        if (!differs(onWhite, 255, at) && !differs(onBlack, 0, at)) continue;
        inked++;
        if (differs(all, bare, at)) shown++;
      }
    }
    return inked > 0 && shown >= inked * SHOWS_SHARE;
  });
}

/**
 * Rule 4, for a page's stretches: the letters centred in the box each stand-in is drawn in spell it,
 * no other letter's ink reaches that box, and it shows; and in every line box of every stretch, no
 * other letter is centred or has ink, outside the removals' boxes. The first stretch that fails, by
 * one of its line boxes.
 */
function missingStandIn(page: mupdf.Page, glyphs: readonly PageGlyph[], { redactions, stretches }: PageEdits, layer: (glyph: PageGlyph) => boolean): Box | undefined {
  const drawn = stretches.flatMap(({ place }) => (place === undefined ? [] : [place.box]));
  const visible = glyphs.filter((glyph) => glyph.c.trim() !== "");
  const outsideBoxes = visible.filter((glyph) => !redactions.some(({ box }) => inside(box, centre(glyph.box))));
  const fails = ({ standIn, lineBoxes, place }: StretchLines): Box | undefined => {
    const lineOf = place === undefined ? undefined : lineBoxes[place.line];
    if (place !== undefined) {
      // T27: a letter of our OCR layer whose ink only reaches the stand-in's box is let be.
      const others = visible.filter((glyph) => !inside(place.box, centre(glyph.box)) && !layer(glyph));
      // Judged over each of the stand-in's own letters within its box, so ink of other lines counts for nothing; a
      // letter's whole box, not baseline to cap height, as an underscore's ink lies below the baseline.
      const letters = visible.filter((glyph) => inside(place.box, centre(glyph.box))).map(({ box }) => clippedTo(box, place.box));
      if (!readsBack(glyphs, place.box, standIn) || others.some((glyph) => overlap(place.box, glyph.body)) || !shows(page, place.box, letters)) return lineOf ?? place.box;
    }
    const stray = outsideBoxes.filter((glyph) => !drawn.some((box) => inside(box, centre(glyph.box))));
    return lineBoxes.find((box) => stray.some((glyph) => inside(box, centre(glyph.box)) || overlap(box, glyph.body)));
  };
  for (const stretch of stretches) {
    const box = fails(stretch);
    if (box !== undefined) return box;
  }
  return undefined;
}

/** Throws `code` with the page and the box a drawing rule found, or `check-failed` when judging it failed. */
function refuseDrawing(found: Box | "failed" | undefined, page: PageIndex, code: "partly-covered-drawing" | "drawing-under-value"): void {
  if (found === "failed") throw new WriteRefused("check-failed", { page });
  if (found !== undefined) throw new WriteRefused(code, { page, boxes: [found] });
}

// How far, in points, a letter may be from where it was and still be where it was.
const SAME_PLACE = 0.05;
const samePlace = (a: Box, b: Box) => [a.x0 - b.x0, a.y0 - b.y0, a.x1 - b.x1, a.y1 - b.y1].every((d) => Math.abs(d) <= SAME_PLACE);

/** Whether a letter of the output is one of `ours`, the letters of our layer the working copy had: the same character where it was. */
const oneOf = (ours: readonly PageGlyph[]) => (glyph: PageGlyph) => ours.some((each) => each.c === glyph.c && samePlace(each.box, glyph.box));

/** A letter of our layer in the working copy: its character and where it is drawn. */
type LayerLetter = { readonly c: string; readonly place: CharPlace };

/** Each letter of our layer on a page, by the stored ranges (T23). */
function layerLettersOf(original: mupdf.PDFDocument, page: PageIndex, ranges: readonly OcrRange[]) {
  const { text, places } = withPage(original, page, readText);
  const letters = ranges.flatMap(({ start, end }) =>
    text.chars.slice(start, end).flatMap(({ c }, at): LayerLetter[] => {
      const place = places[start + at];
      return place === undefined || c.trim() === "" ? [] : [{ c, place }];
    }),
  );
  return { letters, isOurs: layerLetters(text, ranges) };
}

/**
 * T34: the letters of the output that may be our layer's still: a letter on the line one of our
 * letters was on, the same character as it, that is no type or stand-in we wrote and none of the
 * page's other letters where it was. A letter left, or moved along its line, is found so.
 */
function layerLeft(cleaned: readonly PageGlyph[], letters: readonly LayerLetter[], kept: (glyph: PageGlyph) => boolean, written: readonly ((glyph: PageGlyph) => boolean)[]): Box[] {
  const onLine = (glyph: PageGlyph, { c, place: { origin, direction } }: LayerLetter) =>
    glyph.c === c && Math.abs((glyph.origin[0] - origin[0]) * direction[1] - (glyph.origin[1] - origin[1]) * direction[0]) <= SAME_PLACE;
  return cleaned.filter((glyph) => glyph.c.trim() !== "" && !kept(glyph) && !written.some((ours) => ours(glyph)) && letters.some((letter) => onLine(glyph, letter))).map(({ box }) => box);
}

/** Every rule but the structure's, on one page. `ranges` are our layer's words on it in the working copy. */
function checkPage(original: mupdf.PDFDocument, output: mupdf.PDFDocument, page: PageIndex, edits: PageEdits, appearance: Appearance, ranges: readonly OcrRange[]): void {
  const { redactions, stretches, ocr } = edits;
  const cleaned = withPage(output, page, (each) => glyphsOf(each, READING_OPTIONS));
  const all = withPage(original, page, (each) => glyphsOf(each, READING_OPTIONS));
  // Our layer's letters are not judged as the page's other letters: they all go (T27, T34).
  const { letters, isOurs } = ranges.length === 0 ? { letters: [], isOurs: () => false } : layerLettersOf(original, page, ranges);
  const before = all.filter((glyph) => !isOurs(glyph));
  const deleted = [...redactions.map(({ textArea }) => textArea), ...ocr.flatMap(({ letters }) => letters), ...stretches.flatMap(({ inkBands }) => inkBands)];
  const missing = missingGlyphs(before, cleaned, deleted);
  if (missing.length > 0) throw new WriteRefused("extra-text-removed", { page, boxes: missing.map(({ box }) => box) });
  if (movedGlyphs(before, cleaned, deleted).length > 0) throw new WriteRefused("text-moved", { page });
  // T34: none of our layer's letters is left. Types and stand-ins are told by where we wrote them.
  const layer = oneOf(all.filter((glyph) => isOurs(glyph) && glyph.c.trim() !== ""));
  const written = [
    (glyph: PageGlyph) => redactions.some(({ box }) => inside(box, centre(glyph.box))) || ocr.some(({ quad }) => inQuad(quad, centre(glyph.box))),
    (glyph: PageGlyph) => stretches.some(({ place }) => place !== undefined && inside(place.box, centre(glyph.box))),
  ];
  const left = layerLeft(cleaned, letters, oneOf(before), written);
  if (left.length > 0) throw new WriteRefused("check-failed", { page, boxes: left });
  if (redactions.length === 0 && stretches.length === 0 && ocr.length === 0) return;
  const boxes = redactions.map(({ box }) => box);
  const lineBoxes = stretches.flatMap((stretch) => stretch.lineBoxes);
  const slices = ocr.flatMap((word) => word.slices);
  if (textUnderBoxes(cleaned, redactions, ocr, appearance, layer) || withPage(output, page, (each) => imagesUnderBoxes(each, [...boxes, ...lineBoxes, ...slices]))) {
    throw new WriteRefused("check-failed", { page });
  }
  const missingAt = withPage(output, page, (each) => missingStandIn(each, cleaned, edits, layer));
  if (missingAt !== undefined) throw new WriteRefused("stand-in-missing", { page, boxes: [missingAt] });
  const quads = ocr.map(({ quad }) => quad);
  const judged = [...boxes, ...slices];
  refuseDrawing(withPage(output, page, (each) => partlyCoveredDrawing(each, boxes, judged, false, quads)), page, "partly-covered-drawing");
  if (lineBoxes.length > 0) refuseDrawing(withPage(output, page, (each) => partlyCoveredDrawing(each, boxes, lineBoxes, true, quads)), page, "drawing-under-value");
}

/**
 * RED-3, and its rules for stand-ins and our OCR layer: re-read the written file and refuse it on
 * anything left behind or missing. `ocr` gives our layer's words in the working copy, by page.
 */
export function check(original: mupdf.PDFDocument, output: mupdf.PDFDocument, byPage: ReadonlyMap<PageIndex, PageEdits>, appearance: Appearance, ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>): void {
  if (checkStructure(output) !== undefined) throw new WriteRefused("check-failed");
  for (const [page, edits] of byPage) checkPage(original, output, page, edits, appearance, ocr.get(page) ?? []);
}
