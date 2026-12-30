import type { Brand } from "./brand";
import { isRecord } from "./guards";

/** Zero-based page index. A page number shown to a user is this plus one. */
export type PageIndex = Brand<number, "PageIndex">;

/**
 * A length in PDF points in MuPDF's page space: origin top-left, y grows down,
 * page rotation and crop box already applied. Every box in the engine uses it.
 */
export type Points = Brand<number, "Points">;

export const isPageIndex = (value: unknown): value is PageIndex =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export const isPoints = (value: unknown): value is Points => typeof value === "number" && Number.isFinite(value);

/** `n` to a hundredth, as a page text's boxes are stored. */
export const hundredths = (n: number): number => Math.round(n * 100) / 100;

/** A box from four coordinates, or undefined when one is not a finite number. */
export const pointBox = (x0: number, y0: number, x1: number, y1: number): Box | undefined =>
  isPoints(x0) && isPoints(y0) && isPoints(x1) && isPoints(y1) ? { x0, y0, x1, y1 } : undefined;

/** A rectangle in the engine's box convention (see `Points`). */
export interface Box {
  readonly x0: Points;
  readonly y0: Points;
  readonly x1: Points;
  readonly y1: Points;
}

/** The box two boxes share, or undefined when they share no area. */
export function sharedBox(a: Box, b: Box): Box | undefined {
  const box = pointBox(Math.max(a.x0, b.x0), Math.max(a.y0, b.y0), Math.min(a.x1, b.x1), Math.min(a.y1, b.y1));
  return box && box.x0 < box.x1 && box.y0 < box.y1 ? box : undefined;
}

/** A point in page space (see `Points`): x, then y. */
export type PagePoint = readonly [number, number];

/**
 * A word's four corners in page space (see `Points`), from the start of the word, clockwise: its
 * upper start, upper end, lower end and lower start. It may lean.
 */
export type Quad = readonly [PagePoint, PagePoint, PagePoint, PagePoint];

const isPoint = (value: unknown): value is PagePoint => Array.isArray(value) && value.length === 2 && value.every(isPoints);

export function parseQuad(value: unknown): Quad | undefined {
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const [a, b, c, d] = value;
  return isPoint(a) && isPoint(b) && isPoint(c) && isPoint(d) ? [a, b, c, d] : undefined;
}

/** [a, b, c, d, e, f]: takes (x, y) to (a x + c y + e, b x + d y + f). */
export type Matrix = readonly [number, number, number, number, number, number];

export const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.length === 6 && value.every((n) => typeof n === "number" && Number.isFinite(n));

export function parseBox(value: unknown): Box | undefined {
  if (!isRecord(value)) return undefined;
  const { x0, y0, x1, y1 } = value;
  if (!isPoints(x0) || !isPoints(y0) || !isPoints(x1) || !isPoints(y1) || x0 > x1 || y0 > y1) return undefined;
  return { x0, y0, x1, y1 };
}

/**
 * A word's letter edges, if `value` holds them (docs/designs/ocr-and-images.md, T47): the edge
 * between each two neighbouring letters of its `letters`, a fraction of its length from its start,
 * each greater than the one before and between 0 and 1. `{}` when absent; undefined when they are
 * not so.
 */
export function optionalEdges(value: unknown, letters: number): { readonly edges?: readonly number[] } | undefined {
  if (value === undefined) return {};
  if (!Array.isArray(value) || value.length !== letters - 1 || letters < 2) return undefined;
  const edges = value.filter((edge, at): edge is number => typeof edge === "number" && edge > (value[at - 1] ?? 0) && edge < 1);
  return edges.length === value.length ? { edges } : undefined;
}

/** Where letter `at` of a word of `letters` runs along it, as fractions of its length: between its edges (T47), or its equal part of the word when it has none. */
export function letterShare(edges: readonly number[] | undefined, letters: number, at: number): readonly [number, number] {
  if (edges === undefined) return [at / letters, (at + 1) / letters];
  return [edges[at - 1] ?? 0, edges[at] ?? 1];
}
