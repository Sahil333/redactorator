// The text lines' boxes from the detector's map (docs/designs/ocr-and-images.md, section 13), as
// PaddleOCR's DB post-processing finds them with PaddleOCR 3's defaults: the map over 0.3, each
// 8-connected piece of it (all of them: PaddleOCR keeps the first 1,000, which would leave a dense
// page's last lines unread), the smallest rectangle around it, kept when it is big and sure enough,
// grown, and taken to the picture's pixels; then in PaddleOCR's reading order.
import type { Corners, Point } from "./crops";
import type { TextMap } from "./detector";

const THRESHOLD = 0.3;
const BOX_THRESHOLD = 0.6;
const UNCLIP = 1.5;
const MIN_SIDE = 3;
const MIN_GROWN_SIDE = 5;
/** Boxes whose tops are this close, in pixels, are on one line and read left to right. */
const LINE_TOLERANCE = 10;

/** The steps to a pixel's eight neighbours, across, down and diagonally. */
const AROUND = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** Each 8-connected piece of `on`, `width` wide, in the order of its first pixel, row by row; and each pixel's piece, from 1. */
function pieces(on: Uint8Array, width: number): { readonly members: number[][]; readonly label: Int32Array } {
  const label = new Int32Array(on.length);
  const members: number[][] = [];
  const height = on.length / width;
  const stack: number[] = [];
  /** Labels the unlabelled neighbours of `at` that are on, and stacks them. */
  const spread = (at: number, id: number) => {
    const [x, y] = [at % width, (at - (at % width)) / width];
    for (const [dx, dy] of AROUND) {
      const [nx, ny] = [x + dx, y + dy];
      const next = ny * width + nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || on[next] !== 1 || label[next] !== 0) continue;
      label[next] = id;
      stack.push(next);
    }
  };
  for (let start = 0; start < on.length; start++) {
    if (on[start] === 0 || label[start] !== 0) continue;
    const id = members.length + 1;
    const piece: number[] = [];
    label[start] = id;
    stack.push(start);
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      piece.push(at);
      spread(at, id);
    }
    members.push(piece);
  }
  return { members, label };
}

const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The convex hull of `points`, by the monotone chain. */
function hull(points: Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const half = (from: Point[]) => {
    const chain: Point[] = [];
    for (const point of from) {
      while (chain.length >= 2 && cross(chain.at(-2) ?? point, chain.at(-1) ?? point, point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** A rectangle: its centre, its two sides' lengths, and the unit directions of those sides. */
interface Rectangle {
  readonly centre: Point;
  readonly width: number;
  readonly height: number;
  readonly across: Point;
  readonly down: Point;
}

/** The smallest rectangle around `points`, as OpenCV's `minAreaRect`: one of its sides lies on an edge of their hull. */
function smallestRectangle(points: Point[]): Rectangle {
  const corners = hull(points);
  const [first = [0, 0], second] = corners;
  if (second === undefined) return { centre: first, width: 0, height: 0, across: [1, 0], down: [0, 1] };
  let best: (Rectangle & { readonly area: number }) | undefined;
  for (const [index, a] of corners.entries()) {
    const b = corners[(index + 1) % corners.length] ?? a;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0) continue;
    const across: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const down: Point = [-across[1], across[0]];
    let [uMin, uMax, vMin, vMax] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of corners) {
      const [u, v] = [x * across[0] + y * across[1], x * down[0] + y * down[1]];
      [uMin, uMax, vMin, vMax] = [Math.min(uMin, u), Math.max(uMax, u), Math.min(vMin, v), Math.max(vMax, v)];
    }
    const area = (uMax - uMin) * (vMax - vMin);
    if (best === undefined || area < best.area) {
      const [u, v] = [(uMin + uMax) / 2, (vMin + vMax) / 2];
      best = { area, centre: [u * across[0] + v * down[0], u * across[1] + v * down[1]], width: uMax - uMin, height: vMax - vMin, across, down };
    }
  }
  return best ?? { centre: first, width: 0, height: 0, across: [1, 0], down: [0, 1] };
}

/** The pixels of a piece on its edge: those with a neighbour above, below, left or right in no other piece's place. */
function edge(piece: readonly number[], label: Int32Array, width: number): Point[] {
  const id = label[piece[0] ?? 0];
  const height = label.length / width;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && label[y * width + x] === id;
  const points: Point[] = [];
  for (const at of piece) {
    const [x, y] = [at % width, Math.floor(at / width)];
    if (!(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))) points.push([x, y]);
  }
  return points;
}

/** Four points from the top left, clockwise: the two leftmost, each pair top first. Both sorts are stable. */
function ordered(points: readonly Point[]): Corners {
  const byX = points.toSorted((a, b) => a[0] - b[0]);
  const byY = (a: Point, b: Point) => a[1] - b[1];
  const [tl = [0, 0], bl = [0, 0]] = byX.slice(0, 2).toSorted(byY);
  const [tr = [0, 0], br = [0, 0]] = byX.slice(2).toSorted(byY);
  return [tl, tr, br, bl];
}

/** PaddleOCR's `sorted_boxes`: by top, then left; then a box moved before the one ahead of it while their tops are within the tolerance and it is further left. */
function readingOrder(boxes: Corners[]): Corners[] {
  const sorted = boxes.toSorted((a, b) => a[0][1] - b[0][1] || a[0][0] - b[0][0]);
  for (let i = 0; i < sorted.length - 1; i++) {
    for (let j = i; j >= 0; j--) {
      const [ahead, next] = [sorted[j], sorted[j + 1]];
      if (ahead === undefined || next === undefined || !(Math.abs(next[0][1] - ahead[0][1]) < LINE_TOLERANCE && next[0][0] < ahead[0][0])) break;
      [sorted[j], sorted[j + 1]] = [next, ahead];
    }
  }
  return sorted;
}

/** The text lines' boxes in a picture `width` by `height`, from the detector's `map` of it. */
export function boxes(map: TextMap, width: number, height: number): Corners[] {
  const { probability } = map;
  const on = new Uint8Array(probability.length);
  for (const [at, value] of probability.entries()) if (value > THRESHOLD) on[at] = 1;
  const { members, label } = pieces(on, map.width);
  const found: Corners[] = [];
  for (const piece of members) {
    const rectangle = smallestRectangle(edge(piece, label, map.width));
    const shorter = Math.min(rectangle.width, rectangle.height);
    if (shorter < MIN_SIDE) continue;
    if (piece.reduce((sum, at) => sum + (probability[at] ?? 0), 0) / piece.length < BOX_THRESHOLD) continue;
    const grow = (rectangle.width * rectangle.height * UNCLIP) / Math.max(2 * (rectangle.width + rectangle.height), 1e-6);
    if (shorter + 2 * grow < MIN_GROWN_SIDE) continue;
    const { centre, across, down } = rectangle;
    const [halfWidth, halfHeight] = [(rectangle.width + 2 * grow) / 2, (rectangle.height + 2 * grow) / 2];
    const corner = (u: number, v: number): Point => [
      Math.min(Math.max(((centre[0] + u * halfWidth * across[0] + v * halfHeight * down[0]) * width) / map.width, 0), width),
      Math.min(Math.max(((centre[1] + u * halfWidth * across[1] + v * halfHeight * down[1]) * height) / map.height, 0), height),
    ];
    found.push(ordered([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]));
  }
  return readingOrder(found);
}
