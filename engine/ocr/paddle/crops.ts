// The picture operations around the OCR models (docs/designs/ocr-and-images.md, section 13): a
// picture in the models' channel order, OpenCV's bilinear resize, and a text line's box cut out and
// straightened by OpenCV's bilinear perspective warp. Each follows OpenCV's own integer arithmetic,
// so the port gives the Python reference's pixels (tools/ocr/reference.py, parity.test.ts).
import type { EnginePixels } from "../ocrEngine";

/** A picture of three channels a pixel, blue, green and red, as PaddleOCR reads one with OpenCV; rows top to bottom. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array<ArrayBuffer>;
}

/** A point in a picture's pixels, origin top-left. */
export type Point = readonly [number, number];

/** A box's four corners, from its top left, clockwise. */
export type Corners = readonly [Point, Point, Point, Point];

/** A 3 × 3 projective map, row by row. */
export type Projective = readonly [number, number, number, number, number, number, number, number, number];

const CHANNELS = 3;

/** The engine's picture in blue, green and red; its alpha, always opaque, is dropped. */
export function rasterOf({ width, height, rgba }: EnginePixels): Raster {
  const data = new Uint8Array(width * height * CHANNELS);
  for (let at = 0, to = 0; to < data.length; at += 4, to += CHANNELS) {
    data[to] = rgba[at + 2] ?? 0;
    data[to + 1] = rgba[at + 1] ?? 0;
    data[to + 2] = rgba[at] ?? 0;
  }
  return { width, height, data };
}

/** Rounding half to even, as C's `lrint` and Python's `round` do. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** OpenCV's fixed-point weights of the bilinear resize: 11 bits. */
const RESIZE_ONE = 2048;

/** For each output position along one axis of `from` source positions: the source position and its weight, of `RESIZE_ONE`, and that of the next. */
function resizeAxis(from: number, to: number): { readonly at: Int32Array; readonly weight: Int32Array } {
  const scale = 1 / (to / from);
  const at = new Int32Array(to);
  const weight = new Int32Array(to * 2);
  for (let out = 0; out < to; out++) {
    let place = Math.fround((out + 0.5) * scale - 0.5);
    let source = Math.floor(place);
    place = Math.fround(place - source);
    if (source < 0) [place, source] = [0, 0];
    if (source >= from - 1) [place, source] = [0, from - 1];
    at[out] = source;
    weight[out * 2] = roundHalfEven(Math.fround(1 - place) * RESIZE_ONE);
    weight[out * 2 + 1] = roundHalfEven(place * RESIZE_ONE);
  }
  return { at, weight };
}

/** Each 2 × 2 block of `source` averaged: OpenCV's resize at exactly half each side, which its bilinear resize hands to its area resize. */
function halve(source: Raster, width: number, height: number): Raster {
  const data = new Uint8Array(width * height * CHANNELS);
  const row = source.width * CHANNELS;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width * CHANNELS; x++) {
      const at = 2 * y * row + 2 * (x - (x % CHANNELS)) + (x % CHANNELS);
      const sum = (source.data[at] ?? 0) + (source.data[at + CHANNELS] ?? 0) + (source.data[at + row] ?? 0) + (source.data[at + row + CHANNELS] ?? 0);
      data[y * width * CHANNELS + x] = (sum + 2) >> 2;
    }
  }
  return { width, height, data };
}

/**
 * `source` resized to `width` by `height` as OpenCV's `resize` with `INTER_LINEAR` resizes eight-bit
 * pictures: a fixed-point pass along each row, then one down each column. OpenCV computes most of a
 * row's second pass with vector instructions that round otherwise, so a pixel may differ from it by
 * one level (parity.test.ts measures it).
 */
export function resize(source: Raster, width: number, height: number): Raster {
  if (width === source.width && height === source.height) return { width, height, data: source.data.slice() };
  if (source.width === 2 * width && source.height === 2 * height) return halve(source, width, height);
  const across = resizeAxis(source.width, width);
  const down = resizeAxis(source.height, height);
  const rowLength = width * CHANNELS;
  // Source rows resized across, the last two asked for: the rows the output asks for never go back.
  const kept = new Map<number, Int32Array>();
  const resizedRow = (y: number): Int32Array => {
    const known = kept.get(y);
    if (known !== undefined) return known;
    const row = new Int32Array(rowLength);
    const from = y * source.width * CHANNELS;
    for (let x = 0; x < width; x++) {
      const left = from + (across.at[x] ?? 0) * CHANNELS;
      const right = from + Math.min((across.at[x] ?? 0) + 1, source.width - 1) * CHANNELS;
      const [a, b] = [across.weight[x * 2] ?? 0, across.weight[x * 2 + 1] ?? 0];
      for (let c = 0; c < CHANNELS; c++) row[x * CHANNELS + c] = (source.data[left + c] ?? 0) * a + (source.data[right + c] ?? 0) * b;
    }
    for (const old of kept.keys()) if (old < y - 1) kept.delete(old);
    kept.set(y, row);
    return row;
  };
  const data = new Uint8Array(height * rowLength);
  for (let y = 0; y < height; y++) {
    const top = resizedRow(down.at[y] ?? 0);
    const bottom = resizedRow(Math.min((down.at[y] ?? 0) + 1, source.height - 1));
    const [a, b] = [down.weight[y * 2] ?? 0, down.weight[y * 2 + 1] ?? 0];
    for (let x = 0; x < rowLength; x++) data[y * rowLength + x] = clamp(((top[x] ?? 0) * a + (bottom[x] ?? 0) * b + (1 << 21)) >> 22, 0, 255);
  }
  return { width, height, data };
}

/** The eight unknowns of a projective map, and the columns of its equations with their right-hand side. */
const UNKNOWNS = 8;
const COLUMNS = UNKNOWNS + 1;

/** In `system`, the row at or below `column` whose entry in `column` is largest, as partial pivoting picks it. */
function pivotRow(system: Float64Array, column: number): number {
  let pivot = column;
  for (let row = column + 1; row < UNKNOWNS; row++) if (Math.abs(system[row * COLUMNS + column] ?? 0) > Math.abs(system[pivot * COLUMNS + column] ?? 0)) pivot = row;
  return pivot;
}

function swapRows(system: Float64Array, a: number, b: number): void {
  const row = (at: number) => system.slice(at * COLUMNS, (at + 1) * COLUMNS);
  const [first, second] = [row(a), row(b)];
  system.set(second, a * COLUMNS);
  system.set(first, b * COLUMNS);
}

/** `system`'s row `row` less the multiple of row `column` that clears its entry in `column`. */
function eliminate(system: Float64Array, row: number, column: number): void {
  const factor = (system[row * COLUMNS + column] ?? 0) / (system[column * COLUMNS + column] ?? 1);
  for (let k = column; k < COLUMNS; k++) system[row * COLUMNS + k] = (system[row * COLUMNS + k] ?? 0) - factor * (system[column * COLUMNS + k] ?? 0);
}

/** The projective map taking four points to four others, as OpenCV's `getPerspectiveTransform` solves it, by elimination with partial pivoting. */
function perspective(from: Corners, to: Corners): Projective {
  const system = new Float64Array(UNKNOWNS * COLUMNS);
  for (const [index, [x, y]] of from.entries()) {
    const [u, v] = to[index] ?? [0, 0];
    system.set([x, y, 1, 0, 0, 0, -u * x, -u * y, u, 0, 0, 0, x, y, 1, -v * x, -v * y, v], index * 2 * COLUMNS);
  }
  for (let column = 0; column < UNKNOWNS; column++) {
    swapRows(system, column, pivotRow(system, column));
    for (let row = 0; row < UNKNOWNS; row++) if (row !== column) eliminate(system, row, column);
  }
  const solved = (row: number) => (system[row * COLUMNS + UNKNOWNS] ?? 0) / (system[row * COLUMNS + row] ?? 1);
  return [solved(0), solved(1), solved(2), solved(3), solved(4), solved(5), solved(6), solved(7), 1];
}

function invert([a, b, c, d, e, f, g, h, i]: Projective): Projective {
  const [A, B, C] = [e * i - f * h, -(d * i - f * g), d * h - e * g];
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

export function project([a, b, c, d, e, f, g, h, i]: Projective, [x, y]: Point): Point {
  const z = g * x + h * y + i;
  return [(a * x + b * y + c) / z, (d * x + e * y + f) / z];
}

/** `a` × `b` + `c` rounded once to a 32-bit float, as a fused multiply-add of 32-bit floats: their product is exact in 64 bits. */
const fused = (a: number, b: number, c: number) => Math.fround(a * b + c);

/**
 * `source` warped into `width` by `height` through `toSource`, the map from each output pixel to
 * the source, as OpenCV 5's `warpPerspective` with `INTER_LINEAR` and a replicated border warps
 * eight-bit pictures with its vector instructions: the map in 32-bit floats, each row's part of it
 * first, each source position by fused multiply-adds and one division; the four neighbours mixed
 * in 32-bit floats, along the row then down; a neighbour outside the picture taken from its
 * nearest edge. OpenCV computes the last pixels of a row, after its last whole vector, otherwise,
 * so a few of them may differ from it by one level (parity.test.ts measures it).
 */
function warp(source: Raster, toSource: Projective, width: number, height: number): Raster {
  const [a, b, c, d, e, f, g, h, i] = toSource.map(Math.fround);
  const data = new Uint8Array(width * height * CHANNELS);
  const pixel = (x: number, y: number) => (clamp(y, 0, source.height - 1) * source.width + clamp(x, 0, source.width - 1)) * CHANNELS;
  const level = (at: number) => source.data[at] ?? 0;
  for (let y = 0; y < height; y++) {
    const [rowX, rowY, rowW] = [fused(b ?? 0, y, c ?? 0), fused(e ?? 0, y, f ?? 0), fused(h ?? 0, y, i ?? 0)];
    for (let x = 0; x < width; x++) {
      const w = fused(g ?? 0, x, rowW);
      const sx = Math.fround(fused(a ?? 0, x, rowX) / w);
      const sy = Math.fround(fused(d ?? 0, x, rowY) / w);
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      const [fx, fy] = [Math.fround(sx - x0), Math.fround(sy - y0)];
      const [p00, p01, p10, p11] = [pixel(x0, y0), pixel(x0 + 1, y0), pixel(x0, y0 + 1), pixel(x0 + 1, y0 + 1)];
      for (let channel = 0; channel < CHANNELS; channel++) {
        const [v00, v01, v10, v11] = [level(p00 + channel), level(p01 + channel), level(p10 + channel), level(p11 + channel)];
        const top = fused(fx, v01 - v00, v00);
        const bottom = fused(fx, v11 - v10, v10);
        data[(y * width + x) * CHANNELS + channel] = clamp(roundHalfEven(fused(fy, Math.fround(bottom - top), top)), 0, 255);
      }
    }
  }
  return { width, height, data };
}

/** `raster` turned a quarter turn left, as NumPy's `rot90`. */
function turnLeft(raster: Raster): Raster {
  const { width, height } = raster;
  const data = new Uint8Array(raster.data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * CHANNELS;
      const to = ((width - 1 - x) * height + y) * CHANNELS;
      for (let channel = 0; channel < CHANNELS; channel++) data[to + channel] = raster.data[from + channel] ?? 0;
    }
  }
  return { width: height, height: width, data };
}

/** A text line's box cut out of the picture: its pixels, the map from the straightened box back to the picture, the straightened box's size, and whether the crop was turned. */
export interface Crop {
  readonly image: Raster;
  readonly back: Projective;
  readonly box: readonly [number, number];
  readonly turned: boolean;
}

/** A crop this many times higher than wide holds a line that runs down the picture: it is turned to read across. */
const TURN_RATIO = 1.5;

const distance = ([x0, y0]: Point, [x1, y1]: Point) => Math.hypot(x1 - x0, y1 - y0);

/** OpenCV takes a box's corners as 32-bit floats. */
const single = ([x, y]: Point): Point => [Math.fround(x), Math.fround(y)];

/** The box `corners` of `picture`, straightened to its longer top or bottom edge by its longer side edge. */
export function crop(picture: Raster, corners: Corners): Crop {
  const [tl, tr, br, bl] = corners;
  const width = Math.max(1, Math.trunc(Math.max(distance(tl, tr), distance(br, bl))));
  const height = Math.max(1, Math.trunc(Math.max(distance(tl, bl), distance(tr, br))));
  const forward = perspective([single(tl), single(tr), single(br), single(bl)], [[0, 0], [width, 0], [width, height], [0, height]]);
  const back = invert(forward);
  const straight = warp(picture, back, width, height);
  const turned = height / width >= TURN_RATIO;
  return { image: turned ? turnLeft(straight) : straight, back, box: [width, height], turned };
}
