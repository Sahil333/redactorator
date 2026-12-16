import * as mupdf from "mupdf";
import type { Appearance, OcrRange } from "../../model/document";
import type { Box, PageIndex, Quad } from "../../model/geometry";
import { around, transform, type Point } from "../geometry";
import { centre, glyphsOf, inside, missingGlyphs, movedGlyphs, overlap, SAME_PLACE, samePlace, type PageGlyph } from "../glyphs";
import { drawnParts, type PathPart } from "../paths";
import { READING_OPTIONS } from "../readingOptions";
import { writtenLetters } from "../replace";
import { checkStructure } from "../structure";
import { readText, withPage, type CharPlace } from "../text";
import { inQuad, layerLetters, quadOverlaps, WriteRefused, type OcrRemoval, type PageEdits, type Redaction, type StandInPlace, type StretchLines } from "./common";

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

/** Whether `point` is inside the box a stand-in is read in: leaning on our OCR layer (T36), upright elsewhere. */
const inStandIn = ({ box, quad }: StandInPlace, point: Point) => (quad === undefined ? inside(box, point) : inQuad(quad, point));
/** Whether `box` reaches into the box a stand-in is read in. */
const reachesStandIn = ({ box, quad }: StandInPlace, other: Box) => (quad === undefined ? overlap(box, other) : quadOverlaps(quad, other));

/**
 * Rule 4, as T35 left it, for a page's stretches. No letter left: no letter the page had, still at
 * its place, is centred in a stand-in's box or in the stretch's removal areas. Other ink: no other
 * letter's ink reaches a stand-in's box. Stray letter: in every line box of the stretch, no other
 * letter is centred or has ink, outside the removals' boxes. That a stand-in reads back in its box,
 * and that it shows, are not judged: a stand-in that fails either stays as written, and one the
 * patch could not write leaves the value deleted with nothing in its place. `before` are the
 * page's letters as the working copy has them. The first stretch that fails, by one of its line boxes.
 */
function missingStandIn(glyphs: readonly PageGlyph[], before: readonly PageGlyph[], { redactions, stretches }: PageEdits, layer: (glyph: PageGlyph) => boolean): Box | undefined {
  const places = stretches.flatMap(({ place }) => (place === undefined ? [] : [place]));
  const visible = glyphs.filter((glyph) => glyph.c.trim() !== "");
  // The stand-ins' own letters, which may be a letter the page had, in the same place, by chance.
  const own = new Set(stretches.flatMap(({ standIn, place }) => (place === undefined ? [] : (writtenLetters(glyphs, place.at, standIn) ?? []))));
  const had = oneOf(before);
  const left = visible.filter((glyph) => !own.has(glyph) && had(glyph));
  const outsideBoxes = visible.filter((glyph) => !redactions.some(({ box }) => inside(box, centre(glyph.box))));
  const fails = ({ lineBoxes, inkBands, place }: StretchLines): Box | undefined => {
    const lineOf = (place === undefined ? undefined : lineBoxes[place.line]) ?? place?.box ?? lineBoxes[0];
    const leftHere = left.some((glyph) => (place !== undefined && inStandIn(place, centre(glyph.box))) || inkBands.some((band) => inside(band, centre(glyph.box))));
    // T27: a letter of our OCR layer whose ink only reaches the stand-in's box is let be.
    const otherInk = place !== undefined && visible.some((glyph) => !inStandIn(place, centre(glyph.box)) && !layer(glyph) && reachesStandIn(place, glyph.body));
    if (leftHere || otherInk) return lineOf;
    const stray = outsideBoxes.filter((glyph) => !places.some((each) => inStandIn(each, centre(glyph.box))));
    return lineBoxes.find((box) => stray.some((glyph) => inside(box, centre(glyph.box)) || (!layer(glyph) && overlap(box, glyph.body))));
  };
  for (const stretch of stretches) {
    const box = fails(stretch);
    if (box !== undefined) return box;
  }
  return undefined;
}

// MEASUREMENT ONLY (branch claude/affectionate-sammet-11cba6, not for merging): what each of rule 4's
// three clauses sees, every letter each would fire on, by the same tests as `missingStandIn`.
export type StandInClause = "no letter left" | "other ink" | "stray letter";
export interface StandInFinding {
  readonly stretch: number;
  readonly clause: StandInClause;
  readonly glyph: PageGlyph;
  /** For "stray letter": the line box it fired in. */
  readonly lineBox?: Box;
  readonly ofLayer: boolean;
  readonly wasThere: boolean;
  readonly ownLetter: boolean;
}
export interface StandInSeen {
  readonly page: PageIndex;
  readonly output: mupdf.PDFDocument;
  readonly cleaned: readonly PageGlyph[];
  readonly edits: PageEdits;
  /** Each stretch's stand-in letters, as `writtenLetters` found them; undefined where it found none. */
  readonly own: readonly (readonly PageGlyph[] | undefined)[];
  readonly findings: readonly StandInFinding[];
  /** What `missingStandIn` itself returned. */
  readonly refusedAt: Box | undefined;
}
let standInProbe: ((seen: StandInSeen) => void) | undefined;
export const setStandInProbe = (probe: ((seen: StandInSeen) => void) | undefined) => {
  standInProbe = probe;
};
function standInFindings(glyphs: readonly PageGlyph[], before: readonly PageGlyph[], { redactions, stretches }: PageEdits, layer: (glyph: PageGlyph) => boolean) {
  const places = stretches.flatMap(({ place }) => (place === undefined ? [] : [place]));
  const visible = glyphs.filter((glyph) => glyph.c.trim() !== "");
  const ownBy = stretches.map(({ standIn, place }) => (place === undefined ? undefined : writtenLetters(glyphs, place.at, standIn)));
  const own = new Set(ownBy.flatMap((each) => each ?? []));
  const had = oneOf(before);
  const left = visible.filter((glyph) => !own.has(glyph) && had(glyph));
  const outsideBoxes = visible.filter((glyph) => !redactions.some(({ box }) => inside(box, centre(glyph.box))));
  const found: StandInFinding[] = [];
  const note = (stretch: number, clause: StandInClause, glyph: PageGlyph, lineBox?: Box) =>
    found.push({ stretch, clause, glyph, ...(lineBox === undefined ? {} : { lineBox }), ofLayer: layer(glyph), wasThere: had(glyph), ownLetter: own.has(glyph) });
  stretches.forEach(({ lineBoxes, inkBands, place }, stretch) => {
    for (const glyph of left) if ((place !== undefined && inStandIn(place, centre(glyph.box))) || inkBands.some((band) => inside(band, centre(glyph.box)))) note(stretch, "no letter left", glyph);
    if (place !== undefined) for (const glyph of visible) if (!inStandIn(place, centre(glyph.box)) && !layer(glyph) && reachesStandIn(place, glyph.body)) note(stretch, "other ink", glyph);
    const stray = outsideBoxes.filter((glyph) => !places.some((each) => inStandIn(each, centre(glyph.box))));
    for (const glyph of stray) for (const box of lineBoxes) if (inside(box, centre(glyph.box)) || (!layer(glyph) && overlap(box, glyph.body))) note(stretch, "stray letter", glyph, box);
  });
  return { found, ownBy };
}

/** Throws `code` with the page and the box a drawing rule found, or `check-failed` when judging it failed. */
function refuseDrawing(found: Box | "failed" | undefined, page: PageIndex, code: "partly-covered-drawing" | "drawing-under-value"): void {
  if (found === "failed") throw new WriteRefused("check-failed", { page });
  if (found !== undefined) throw new WriteRefused(code, { page, boxes: [found] });
}

/** Whether a letter of the output is one of `ours`, the letters of our layer the working copy had: the same character where it was. */
const oneOf = (ours: readonly PageGlyph[]) => (glyph: PageGlyph) => ours.some((each) => each.c === glyph.c && samePlace(each.box, glyph.box));

/** A letter of our layer in the working copy: its character, its box and where it is drawn. */
type LayerLetter = { readonly c: string; readonly box: Box; readonly place: CharPlace };

/** Each letter of our layer on a page, by the stored ranges (T23). */
function layerLettersOf(original: mupdf.PDFDocument, page: PageIndex, ranges: readonly OcrRange[]) {
  const { text, places } = withPage(original, page, readText);
  const letters = ranges.flatMap(({ start, end }) =>
    text.chars.slice(start, end).flatMap(({ c, box }, at): LayerLetter[] => {
      const place = places[start + at];
      return place === undefined || box === undefined || c.trim() === "" ? [] : [{ c, box, place }];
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

/**
 * Every rule but the structure's, on one page. `ranges` are our layer's words on it in the working
 * copy; with `hadLayer`, the unmarked ones stay in the file (T33).
 */
function checkPage(original: mupdf.PDFDocument, output: mupdf.PDFDocument, page: PageIndex, edits: PageEdits, appearance: Appearance, ranges: readonly OcrRange[], hadLayer: boolean): void {
  const { redactions, stretches, ocr } = edits;
  const cleaned = withPage(output, page, (each) => glyphsOf(each, READING_OPTIONS));
  const all = withPage(original, page, (each) => glyphsOf(each, READING_OPTIONS));
  const { letters, isOurs } = ranges.length === 0 ? { letters: [], isOurs: () => false } : layerLettersOf(original, page, ranges);
  // The letters of our layer that must go: every one (T34), or with `hadLayer` those of the marked words.
  const marked = (box: Box) => !hadLayer || ocr.some(({ word }) => inQuad(word, centre(box))) || stretches.some(({ inkBands }) => inkBands.some((band) => inside(band, centre(box))));
  const going = (glyph: PageGlyph) => isOurs(glyph) && marked(glyph.box);
  // A letter of our layer that is gone is let be, as one of a neighbour's word an upright area took (T27).
  const before = hadLayer ? all : all.filter((glyph) => !isOurs(glyph));
  // The letters centred in an area deleted one a letter, or in a stretch's areas, are deleted. A letter
  // those areas only reach is judged as any other: lost, it refuses the file (T28).
  const letterAreas = [...stretches.flatMap(({ inkBands }) => inkBands), ...ocr.flatMap(({ letters }) => letters)];
  const kept = before.filter((glyph) => !letterAreas.some((area) => inside(area, centre(glyph.box))));
  const deleted = redactions.map(({ textArea }) => textArea);
  const missing = missingGlyphs(kept, cleaned, deleted).filter((glyph) => !isOurs(glyph));
  if (missing.length > 0) throw new WriteRefused("extra-text-removed", { page, boxes: missing.map(({ box }) => box) });
  if (movedGlyphs(kept, cleaned, deleted).some((glyph) => !isOurs(glyph))) throw new WriteRefused("text-moved", { page });
  // T34: none of the letters of our layer that must go is left. Types and stand-ins are told by where we wrote them.
  const layer = oneOf(all.filter((glyph) => isOurs(glyph) && glyph.c.trim() !== ""));
  const written = [
    (glyph: PageGlyph) => redactions.some(({ box }) => inside(box, centre(glyph.box))) || ocr.some(({ quad }) => inQuad(quad, centre(glyph.box))),
    (glyph: PageGlyph) => stretches.some(({ place }) => place !== undefined && inStandIn(place, centre(glyph.box))),
  ];
  const left = layerLeft(cleaned, letters.filter(({ box }) => marked(box)), oneOf(all.filter((glyph) => !going(glyph))), written);
  if (left.length > 0) throw new WriteRefused("check-failed", { page, boxes: left });
  if (redactions.length === 0 && stretches.length === 0 && ocr.length === 0) return;
  const boxes = redactions.map(({ box }) => box);
  const lineBoxes = stretches.flatMap((stretch) => stretch.lineBoxes);
  const slices = [...ocr.flatMap((word) => word.slices), ...stretches.flatMap((stretch) => stretch.slices ?? [])];
  if (textUnderBoxes(cleaned, redactions, ocr, appearance, layer) || withPage(output, page, (each) => imagesUnderBoxes(each, [...boxes, ...lineBoxes, ...slices]))) {
    throw new WriteRefused("check-failed", { page });
  }
  const missingAt = missingStandIn(cleaned, all, edits, layer);
  if (standInProbe !== undefined) {
    const { found, ownBy } = standInFindings(cleaned, all, edits, layer);
    standInProbe({ page, output, cleaned, edits, own: ownBy, findings: found, refusedAt: missingAt });
  }
  if (missingAt !== undefined) throw new WriteRefused("stand-in-missing", { page, boxes: [missingAt] });
  const quads = ocr.map(({ quad }) => quad);
  const judged = [...boxes, ...slices];
  refuseDrawing(withPage(output, page, (each) => partlyCoveredDrawing(each, boxes, judged, false, quads)), page, "partly-covered-drawing");
  if (lineBoxes.length > 0) refuseDrawing(withPage(output, page, (each) => partlyCoveredDrawing(each, boxes, lineBoxes, true, quads)), page, "drawing-under-value");
}

/**
 * RED-3, and its rules for stand-ins and our OCR layer: re-read the written file and refuse it on
 * anything left behind or missing. `ocr` gives our layer's words in the working copy, by page;
 * `hadLayer`, that the original had another program's layer, so ours stays without the marked words.
 */
export function check(original: mupdf.PDFDocument, output: mupdf.PDFDocument, byPage: ReadonlyMap<PageIndex, PageEdits>, appearance: Appearance, ocr: ReadonlyMap<PageIndex, readonly OcrRange[]>, hadLayer: boolean): void {
  if (checkStructure(output) !== undefined) throw new WriteRefused("check-failed");
  for (const [page, edits] of byPage) checkPage(original, output, page, edits, appearance, ocr.get(page) ?? [], hadLayer);
}
