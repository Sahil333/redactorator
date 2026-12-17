// The parts of the paths a page draws, as MuPDF's redaction judges them: one part from each move step.
import * as mupdf from "mupdf";
import type { Box } from "../model/geometry";
import { around, transform, type Point } from "./geometry";

/** One part of a path in page space: its steps, `M`ove, `L`ine, `C`urve and `Z` close, and the points they reach; or a whole shading, `S`, or tiling-pattern fill, `T`, by its corners. */
export interface PathPart {
  readonly steps: string;
  readonly points: readonly Point[];
}

/** A step of a part, to make again on a path of its own, in the path's own space. */
type Replay = (built: mupdf.Path) => void;

/** Each part of `path` drawn through `ctm`, a curve's control points among its points, with its steps to replay. */
function pathParts(path: mupdf.Path, ctm: mupdf.Matrix): { part: PathPart; replay: Replay[] }[] {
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
function strokeBounds({ part, replay }: { part: PathPart; replay: readonly Replay[] }, stroke: mupdf.StrokeState, ctm: mupdf.Matrix): Box {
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

/**
 * Hands `use` each part of every path the page fills or strokes, and with `clips` every path it
 * clips with, every shading it paints and every area it fills with a tiling pattern, with `grow`, how far a stroke reaches past its points: half its width; and `reach`, the bounds MuPDF's redaction judges the part by, which a box must contain to remove it. `use` runs inside MuPDF's device, so it must not throw, and calls `reach` there only.
 */
export function drawnParts(page: mupdf.Page, use: (part: PathPart, grow: number, reach: () => Box) => void, { clips = false }: { readonly clips?: boolean } = {}): void {
  const each = (path: mupdf.Path, ctm: mupdf.Matrix, stroke?: mupdf.StrokeState) => {
    for (const drawn of pathParts(path, ctm)) {
      use(drawn.part, stroke === undefined ? 0 : stroke.getLineWidth() / 2, () => (stroke === undefined ? around(drawn.part.points) : strokeBounds(drawn, stroke, ctm)));
    }
  };
  // A clipping path paints nothing itself, but a shading or image drawn through it takes its shape. A
  // shading is one part of its own, `S`, over its bounds, which can draw any shape; one with no
  // finite bounds reaches as far as the page.
  const clipping = clips
    ? {
        clipPath: (path: mupdf.Path, _evenOdd: boolean, ctm: mupdf.Matrix) => each(path, ctm),
        clipStrokePath: (path: mupdf.Path, stroke: mupdf.StrokeState, ctm: mupdf.Matrix) => each(path, ctm, stroke),
        fillShade: (shade: mupdf.Shade, ctm: mupdf.Matrix) => {
          const reach = (n: number) => Math.min(Math.max(n, -FAR), FAR);
          const [x0, y0, x1, y1] = shade.getBounds();
          const corners: Point[] = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x = 0, y = 0]): Point => [reach(x), reach(y)]);
          const part = { steps: "S", points: corners.map((corner) => transform(ctm, corner)) };
          use(part, 0, () => around(part.points));
        },
        // A tiling pattern's cell can draw anything, and MuPDF runs it once only; the area it fills,
        // given in the pattern's space, is one part of its own, `T`.
        beginTile: ([x0, y0, x1, y1]: mupdf.Rect, _view: mupdf.Rect, _xStep: number, _yStep: number, ctm: mupdf.Matrix) => {
          const corners: Point[] = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
          const part = { steps: "T", points: corners.map((corner) => transform(ctm, corner)) };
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
