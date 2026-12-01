// The spike's checks in Node, for one page: nothing else changed (the engine's missingGlyphs and
// movedGlyphs, and pixels away from the values), the value's text is gone from MuPDF's reading,
// and each stand-in reads back whole, at its value's start and size, visible, inside its room.
// The value's absence from every stream is judged by the outside checker (oracle "absent").
import * as mupdf from "mupdf";
import type { Box } from "../../../engine/model/geometry";
import { glyphsOf, missingGlyphs, movedGlyphs } from "../../../engine/pdf/glyphs";
import { READING_OPTIONS } from "../../../engine/pdf/readingOptions";
import { charsOf, type Char, type Placed, type Point } from "./inline";

export interface StandInVerdict {
  readonly standIn: string;
  readonly found: boolean;
  readonly atStart: boolean;
  readonly sameSize: boolean;
  readonly inRoom: boolean;
  readonly visible: boolean;
  readonly squeeze: number;
  readonly note: string;
}

export interface PageVerdict {
  readonly missing: number;
  readonly moved: number;
  readonly valueLeft: string[];
  readonly pixelsChanged: number;
  /** The bounds of the changed pixels, in points, when any. */
  readonly changedAt?: Box;
  readonly standIns: StandInVerdict[];
}

const compact = (text: string) => text.replace(/\s/g, "");
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const grow = (box: Box, by: number): Box => ({ x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by }) as Box;
const inBox = (box: Box, x: number, y: number) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
const SCALE = 2;

function render(page: mupdf.Page) {
  const pixmap = page.toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceRGB, false, true);
  return { width: pixmap.getWidth(), height: pixmap.getHeight(), pixels: pixmap.getPixels().slice() };
}

/** The stand-in as MuPDF reads it: its characters in a row on one line. */
function standInChars(chars: readonly Char[], standIn: string, near: Point): Char[] | undefined {
  const found: Char[][] = [];
  for (let at = 0; at + standIn.length <= chars.length; at++) {
    const run = chars.slice(at, at + standIn.length);
    if (run.map(({ c }) => c).join("") === standIn && run.every(({ line }) => line === run[0]!.line)) found.push(run);
  }
  const distance = (run: Char[]) => Math.hypot(run[0]!.origin[0] - near[0], run[0]!.origin[1] - near[1]);
  return found.toSorted((a, b) => distance(a) - distance(b))[0];
}

export function judgePage(original: mupdf.PDFDocument, output: mupdf.PDFDocument, index: number, placed: readonly Placed[]): PageVerdict {
  const before = original.loadPage(index);
  const after = output.loadPage(index);
  try {
    const areas = placed.flatMap(({ areas }) => areas);
    const kept = glyphsOf(after, READING_OPTIONS);
    const missing = missingGlyphs(glyphsOf(before, READING_OPTIONS), kept, areas).length;
    const moved = movedGlyphs(glyphsOf(before, READING_OPTIONS), kept, areas).length;
    const chars = charsOf(after);
    const flat = compact(chars.map(({ c }) => c).join(""));
    const valueLeft = placed.filter(({ text }) => flat.includes(compact(text))).map(({ standIn }) => standIn);

    const drawnBefore = render(before);
    const drawnAfter = render(after);
    const standInBoxes: Box[] = [];
    const standIns = placed.map((place): StandInVerdict => {
      const run = standInChars(chars, place.standIn, place.at);
      if (run === undefined) return { standIn: place.standIn, found: false, atStart: false, sameSize: false, inRoom: false, visible: false, squeeze: 0, note: "not read back whole" };
      const first = run[0]!;
      const last = run.at(-1)!;
      const box = run.map(({ box }) => box).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }) as Box);
      standInBoxes.push(box);
      const end = dot([last.quad[2] - place.at[0], last.quad[3] - place.at[1]], place.dir);
      const natural = [...place.standIn].reduce((sum, c) => sum + new mupdf.Font("Helvetica").advanceGlyph(new mupdf.Font("Helvetica").encodeCharacter(c)), 0) * place.size;
      // Dark pixels inside the stand-in's box, on the page drawn after.
      let dark = 0;
      for (let y = Math.floor(box.y0 * SCALE); y < Math.ceil(box.y1 * SCALE); y++)
        for (let x = Math.floor(box.x0 * SCALE); x < Math.ceil(box.x1 * SCALE); x++) {
          const at = (y * drawnAfter.width + x) * 3;
          if (y >= 0 && x >= 0 && y < drawnAfter.height && x < drawnAfter.width && (drawnAfter.pixels[at]! + drawnAfter.pixels[at + 1]! + drawnAfter.pixels[at + 2]!) / 3 < 128) dark++;
        }
      return {
        standIn: place.standIn,
        found: true,
        atStart: Math.hypot(first.origin[0] - place.at[0], first.origin[1] - place.at[1]) < 0.05,
        sameSize: Math.abs(first.height - place.height) < 0.05,
        inRoom: end <= place.room + 0.05,
        visible: dark > 0,
        squeeze: Math.min(1, end / natural),
        note: `start off by ${Math.hypot(first.origin[0] - place.at[0], first.origin[1] - place.at[1]).toFixed(3)} pt, height ${first.height.toFixed(2)} for ${place.height.toFixed(2)}, ends ${end.toFixed(2)} of room ${place.room.toFixed(2)}`,
      };
    });

    // Pixels that differ by more than 8 levels outside every value's line box and stand-in, grown by 1 pt.
    const exempt = [...placed.flatMap(({ lineBoxes }) => lineBoxes), ...standInBoxes].map((box) => grow(box, 1));
    let pixelsChanged = 0;
    let changedAt: Box | undefined;
    for (let y = 0; y < drawnBefore.height; y++)
      for (let x = 0; x < drawnBefore.width; x++) {
        const at = (y * drawnBefore.width + x) * 3;
        const differs = [0, 1, 2].some((k) => Math.abs(drawnBefore.pixels[at + k]! - drawnAfter.pixels[at + k]!) > 8);
        if (differs && !exempt.some((box) => inBox(box, (x + 0.5) / SCALE, (y + 0.5) / SCALE))) {
          pixelsChanged++;
          const [px, py] = [x / SCALE, y / SCALE];
          changedAt = changedAt === undefined ? ({ x0: px, y0: py, x1: px, y1: py } as Box) : ({ x0: Math.min(changedAt.x0, px), y0: Math.min(changedAt.y0, py), x1: Math.max(changedAt.x1, px), y1: Math.max(changedAt.y1, py) } as Box);
        }
      }
    return { missing, moved, valueLeft, pixelsChanged, ...(changedAt && { changedAt }), standIns };
  } finally {
    before.destroy();
    after.destroy();
  }
}

/** The page's content streams, decoded and joined, for the before and after pictures. */
export function contentOf(document: mupdf.PDFDocument, index: number): string {
  const contents = document.findPage(index).get("Contents");
  const streams = contents.isArray() ? Array.from({ length: contents.length }, (_, at) => contents.get(at)) : [contents];
  return streams.map((stream) => stream.readStream().asString()).join("\n");
}
