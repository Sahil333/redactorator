// The parts of the paths a page draws, as MuPDF's redaction judges them: one part from each move step.
import * as mupdf from "mupdf";
import { pointBox, sharedBox, type Box } from "../model/geometry";
import { around, corners, transform, type Point } from "./geometry";

/** One part of a path in page space: its steps, `M`ove, `L`ine, `C`urve and `Z` close, and the points they reach; or a shading, `S`, as far as it can reach, or a whole tiling-pattern fill, `T`, by its corners. */
export interface PathPart {
  readonly steps: string;
  readonly points: readonly Point[];
}

/** A step of a part, to make again on a path of its own, in the path's own space. */
type Replay = (built: mupdf.Path) => void;

/** A part of a path with its steps to replay. */
interface DrawnPart {
  readonly part: PathPart;
  readonly replay: readonly Replay[];
}

/** Each part of `path` drawn through `ctm`, a curve's control points among its points, with its steps to replay. */
export function pathParts(path: mupdf.Path, ctm: mupdf.Matrix): DrawnPart[] {
  const parts: { part: { steps: string; points: Point[] }; replay: Replay[] }[] = [];
  const step = (kind: string, replay: Replay, ...points: Point[]) => {
    const last = parts.at(-1);
    if (last === undefined) return;
    last.part.steps += kind;
    last.part.points.push(...points.map((point) => transform(ctm, point)));
    last.replay.push(replay);
  };
  path.walk({
    moveTo(x, y) {
      parts.push({ part: { steps: "", points: [] }, replay: [] });
      step("M", (built) => built.moveTo(x, y), [x, y]);
    },
    lineTo: (x, y) => step("L", (built) => built.lineTo(x, y), [x, y]),
    curveTo: (x1, y1, x2, y2, x3, y3) => step("C", (built) => built.curveTo(x1, y1, x2, y2, x3, y3), [x1, y1], [x2, y2], [x3, y3]),
    closePath: () => step("Z", (built) => built.closePath()),
  });
  return parts;
}

/**
 * The bounds MuPDF's redaction judges a stroked part by: the part made again as a path of its own
 * and bounded with its stroke, which grows it by the miter allowance where its joins are mitred. A
 * part that draws nothing, a lone move, has MuPDF's empty bounds, so its own points are taken.
 */
function strokeBounds({ part, replay }: DrawnPart, stroke: mupdf.StrokeState, ctm: mupdf.Matrix): Box {
  const built = new mupdf.Path();
  try {
    for (const each of replay) each(built);
    const [x0, y0, x1, y1] = built.getBounds(stroke, ctm);
    if (x0 > x1 || y0 > y1) return around(part.points);
    return around([
      [x0, y0],
      [x1, y1],
    ]);
  } finally {
    built.destroy();
  }
}

// Past any page: where a shading with no finite bounds is taken to reach.
const FAR = 1e6;

/** The bounds of `points`, however many, or undefined when there are none or one is not finite. */
function finiteBounds(points: readonly Point[]): Box | undefined {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return pointBox(x0, y0, x1, y1);
}

/**
 * The box nothing painted through a filled clipping path can leave: the bounds of its parts.
 * Undefined, a reach not known, for a path with no parts or with a point that is not finite.
 */
function clipReach(drawn: readonly DrawnPart[]): Box | undefined {
  let reach: Box | undefined;
  for (const each of drawn) {
    const box = finiteBounds(each.part.points);
    if (box === undefined) return undefined;
    reach = reach === undefined ? box : around([...corners(reach), ...corners(box)]);
  }
  return reach;
}

/** The corners of what is left of `box` inside every one of `clips` whose reach is known, or undefined when nothing is left. */
function heldIn(box: Box, clips: readonly (Box | undefined)[]): Point[] | undefined {
  let left = box;
  for (const clip of clips) {
    if (clip === undefined) continue;
    const shared = sharedBox(left, clip);
    if (shared === undefined) return undefined;
    left = shared;
  }
  return corners(left);
}

/**
 * Hands `use` each part of every path the page fills or strokes, and with `clips` every path it
 * clips with, every shading it paints, as far as the clipping paths in force let it reach, and every area it fills with a tiling pattern, with `grow`, how far a stroke reaches past its points: half its width; and `reach`, the bounds MuPDF's redaction judges the part by, which a box must contain to remove it. `use` runs inside MuPDF's device, so it must not throw, and calls `reach` there only.
 */
export function drawnParts(page: mupdf.Page, use: (part: PathPart, grow: number, reach: () => Box) => void, { clips = false }: { readonly clips?: boolean } = {}): void {
  const hand = (drawn: readonly DrawnPart[], ctm: mupdf.Matrix, stroke?: mupdf.StrokeState) => {
    for (const each of drawn) {
      use(each.part, stroke === undefined ? 0 : stroke.getLineWidth() / 2, () => (stroke === undefined ? around(each.part.points) : strokeBounds(each, stroke, ctm)));
    }
  };
  const each = (path: mupdf.Path, ctm: mupdf.Matrix, stroke?: mupdf.StrokeState) => hand(pathParts(path, ctm), ctm, stroke);
  // The reach of each clip in force, the innermost last; undefined for one whose reach is not known.
  const inForce: (Box | undefined)[] = [];
  // MuPDF ends each clip with `popClip`, so each takes a place among those in force. A stroked path
  // is one whose reach is not known: MuPDF bounds a stroke with square caps and joins that are not
  // mitred by half its width, and a cap's corner on a slanting line reaches past that.
  const unbounded = () => {
    inForce.push(undefined);
  };
  // A clipping path paints nothing itself, but a shading or image drawn through it takes its shape. A
  // shading is one part of its own, `S`, which can draw any shape, over its bounds as far as the
  // clipping paths in force let it reach; one with no finite bounds, and none of those, reaches as
  // far as the page.
  const clipping = clips
    ? {
        clipPath: (path: mupdf.Path, _evenOdd: boolean, ctm: mupdf.Matrix) => {
          const drawn = pathParts(path, ctm);
          inForce.push(clipReach(drawn));
          hand(drawn, ctm);
        },
        clipStrokePath: (path: mupdf.Path, stroke: mupdf.StrokeState, ctm: mupdf.Matrix) => {
          unbounded();
          each(path, ctm, stroke);
        },
        clipText: unbounded,
        clipStrokeText: unbounded,
        clipImageMask: unbounded,
        beginMask: unbounded,
        popClip: () => {
          inForce.pop();
        },
        fillShade: (shade: mupdf.Shade, ctm: mupdf.Matrix) => {
          const reach = (n: number) => Math.min(Math.max(n, -FAR), FAR);
          const [x0, y0, x1, y1] = shade.getBounds();
          const ends = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x = 0, y = 0]) => transform(ctm, [reach(x), reach(y)]));
          const whole = finiteBounds(ends);
          // Bounds that are not finite are handed on as they are, for the caller to fail on.
          const points = whole === undefined ? ends : heldIn(whole, inForce);
          if (points !== undefined) use({ steps: "S", points }, 0, () => around(points));
        },
        // A tiling pattern's cell can draw anything, and MuPDF runs it once only; the area it fills,
        // given in the pattern's space, is one part of its own, `T`.
        beginTile: ([x0, y0, x1, y1]: mupdf.Rect, _view: mupdf.Rect, _xStep: number, _yStep: number, ctm: mupdf.Matrix) => {
          const filled: Point[] = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
          const part = { steps: "T", points: filled.map((corner) => transform(ctm, corner)) };
          use(part, 0, () => around(part.points));
          return 0;
        },
      }
    : {};
  const device = new mupdf.Device({
    fillPath: (path, _evenOdd, ctm) => each(path, ctm),
    strokePath: (path, stroke, ctm) => each(path, ctm, stroke),
    ...clipping,
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
}
