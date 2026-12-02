// The parts of the paths a page draws, as MuPDF's redaction judges them: one part from each move step.
import * as mupdf from "mupdf";
import { transform, type Point } from "./geometry";

/** One part of a path in page space: its steps, `M`ove, `L`ine, `C`urve and `Z` close, and the points they reach. */
export interface PathPart {
  readonly steps: string;
  readonly points: readonly Point[];
}

/** Each part of `path` drawn through `ctm`, a curve's control points among its points. */
function pathParts(path: mupdf.Path, ctm: mupdf.Matrix): PathPart[] {
  const parts: { steps: string; points: Point[] }[] = [];
  const step = (kind: string, ...points: Point[]) => {
    const part = parts.at(-1);
    if (part === undefined) return;
    part.steps += kind;
    part.points.push(...points.map((point) => transform(ctm, point)));
  };
  path.walk({
    moveTo(x, y) {
      parts.push({ steps: "", points: [] });
      step("M", [x, y]);
    },
    lineTo: (x, y) => step("L", [x, y]),
    curveTo: (x1, y1, x2, y2, x3, y3) => step("C", [x1, y1], [x2, y2], [x3, y3]),
    closePath: () => step("Z"),
  });
  return parts;
}

/**
 * Hands `use` each part of every path the page fills or strokes, and with `clips` every path it
 * clips with and every shading it paints, with `grow`, how far a stroke reaches past its points: half its width. `use` runs inside MuPDF's device, so it must not throw.
 */
// Past any page: where a shading with no finite bounds is taken to reach.
const FAR = 1e6;

export function drawnParts(page: mupdf.Page, use: (part: PathPart, grow: number) => void, { clips = false }: { readonly clips?: boolean } = {}): void {
  const each = (path: mupdf.Path, ctm: mupdf.Matrix, grow: number) => {
    for (const part of pathParts(path, ctm)) use(part, grow);
  };
  // A clipping path paints nothing itself, but a shading or image drawn through it takes its shape. A
  // shading is one part of its own, `S`, over its bounds, which can draw any shape; one with no
  // finite bounds reaches as far as the page.
  const clipping = clips
    ? {
        clipPath: (path: mupdf.Path, _evenOdd: boolean, ctm: mupdf.Matrix) => each(path, ctm, 0),
        clipStrokePath: (path: mupdf.Path, stroke: mupdf.StrokeState, ctm: mupdf.Matrix) => each(path, ctm, stroke.getLineWidth() / 2),
        fillShade: (shade: mupdf.Shade, ctm: mupdf.Matrix) => {
          const reach = (n: number) => Math.min(Math.max(n, -FAR), FAR);
          const [x0, y0, x1, y1] = shade.getBounds();
          const corners: Point[] = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x = 0, y = 0]): Point => [reach(x), reach(y)]);
          use({ steps: "S", points: corners.map((corner) => transform(ctm, corner)) }, 0);
        },
      }
    : {};
  const device = new mupdf.Device({
    fillPath: (path, _evenOdd, ctm) => each(path, ctm, 0),
    strokePath: (path, stroke, ctm) => each(path, ctm, stroke.getLineWidth() / 2),
    ...clipping,
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
}
