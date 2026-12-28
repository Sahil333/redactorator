// How far a text may be written along its line before a clipping path cuts it.
import * as mupdf from "mupdf";
import { dot, transform, type Point } from "./geometry";
import { SAME_PLACE } from "./glyphs";
import { pathParts, type PathPart } from "./paths";
import type { CharPlace } from "./text";

/** A clipping path in force, in page space. */
interface Clip {
  readonly outlines: readonly (readonly Point[])[];
  readonly evenOdd: boolean;
}

// How many straight lines stand for one curve of a clipping path.
const CURVE_LINES = 16;
// How far apart, in points, two shapes of a clip may be and still show a text over both unbroken.
const HAIRLINE = 0.5;
// The heights above the baseline a clip is judged at, as shares of the size: from under the
// underscore of a stand-in up to its capitals.
const HEIGHTS = [-0.15, 0, 0.15, 0.3, 0.45, 0.6, 0.75];

/** The points of a part of a path, each curve as straight lines. */
function outlineOf({ steps, points }: PathPart): Point[] {
  const outline: Point[] = [];
  let used = 0;
  for (const step of steps) {
    if (step === "Z") continue;
    const from = outline.at(-1);
    const [a, b, c] = points.slice(used, used + 3);
    if (step === "C" && from !== undefined && a !== undefined && b !== undefined && c !== undefined) {
      const at = (t: number, axis: 0 | 1) => (1 - t) ** 3 * from[axis] + 3 * (1 - t) ** 2 * t * a[axis] + 3 * (1 - t) * t ** 2 * b[axis] + t ** 3 * c[axis];
      for (let line = 1; line <= CURVE_LINES; line++) outline.push([at(line / CURVE_LINES, 0), at(line / CURVE_LINES, 1)]);
    } else if (a !== undefined) outline.push(a);
    used += step === "C" ? 3 : 1;
  }
  return outline;
}

/** Where `clip` stops showing a line that starts at `from` and runs along `direction`; undefined when it does not show the line's start. */
function shownTo({ outlines, evenOdd }: Clip, from: Point, direction: Point): number | undefined {
  const normal: Point = [-direction[1], direction[0]];
  const crossings = outlines.flatMap((outline) =>
    outline.flatMap((start, index) => {
      const end = outline[(index + 1) % outline.length] ?? start;
      const [a, b]: [Point, Point] = [[start[0] - from[0], start[1] - from[1]], [end[0] - from[0], end[1] - from[1]]];
      const [across, to] = [dot(a, normal), dot(b, normal)];
      if (across <= 0 === to <= 0) return [];
      return [{ at: dot(a, direction) + ((dot(b, direction) - dot(a, direction)) * across) / (across - to), turn: to > across ? 1 : -1 }];
    }),
  );
  let winding = 0;
  // Where the clip last stopped showing the line.
  let stopped: number | undefined;
  for (const { at, turn } of crossings.sort((a, b) => a.at - b.at)) {
    const wasInside = evenOdd ? winding % 2 !== 0 : winding !== 0;
    winding += turn;
    const isInside = evenOdd ? winding % 2 !== 0 : winding !== 0;
    if (wasInside === isInside) continue;
    if (wasInside) stopped = at;
    else if (at > Math.max(stopped ?? 0, 0) + HAIRLINE) break;
  }
  return stopped !== undefined && stopped > SAME_PLACE ? stopped : undefined;
}

/**
 * How far along its line the clips let a text at `place` be seen at its full height; undefined when one
 * of them hides its start. `up` runs from the baseline to one size above it, as the letter there is
 * drawn: in a made-up italic it slants, and the text written there slants with it.
 */
function roomIn(clips: readonly Clip[], { origin, direction }: CharPlace, up: Point): number | undefined {
  let room = Infinity;
  for (const clip of clips) {
    const ends = HEIGHTS.flatMap((height) => shownTo(clip, [origin[0] + up[0] * height, origin[1] + up[1] * height], direction) ?? []);
    if (ends.length === 0) return undefined;
    room = Math.min(room, ...ends);
  }
  return room;
}

/**
 * For each of `places`, how far along its line the clipping paths in force where its letter is drawn
 * let a text written there be seen: Infinity with none. A letter drawn more than once counts where it
 * is first seen, as patch 0006 writes there. A clip that is not a filled path is not judged.
 */
export function clipRooms(page: mupdf.Page, places: readonly CharPlace[]): number[] {
  const rooms = new Map<CharPlace, number>();
  // Each clip in force, the innermost last; undefined for one that is not a filled path.
  const inForce: (Clip | undefined)[] = [];
  const notJudged = () => {
    inForce.push(undefined);
  };
  const letters = (text: mupdf.Text, ctm: mupdf.Matrix) =>
    text.walk({
      showGlyph(_font, trm) {
        const [x, y] = transform(ctm, [trm[4], trm[5]]);
        for (const place of places) {
          if (rooms.has(place) || Math.abs(place.origin[0] - x) > SAME_PLACE || Math.abs(place.origin[1] - y) > SAME_PLACE) continue;
          const [topX, topY] = transform(ctm, [trm[4] + trm[2], trm[5] + trm[3]]);
          const room = roomIn(inForce.flatMap((clip) => clip ?? []), place, [topX - x, topY - y]);
          if (room !== undefined) rooms.set(place, room);
        }
      },
    });
  const device = new mupdf.Device({
    clipPath: (path, evenOdd, ctm) => {
      inForce.push({ outlines: pathParts(path, ctm).map(({ part }) => outlineOf(part)), evenOdd });
    },
    clipStrokePath: notJudged,
    clipText: notJudged,
    clipStrokeText: notJudged,
    clipImageMask: notJudged,
    beginMask: notJudged,
    popClip: () => {
      inForce.pop();
    },
    fillText: letters,
    strokeText: (text, _stroke, ctm) => letters(text, ctm),
    ignoreText: letters,
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return places.map((place) => rooms.get(place) ?? Infinity);
}
