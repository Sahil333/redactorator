// The entries of tests/oracle/leak-vectors.json, and how a test makes an entry's mark.
import type { Page } from "@playwright/test";
import vectors from "../oracle/leak-vectors.json" with { type: "json" };
import { drawBox, markText, type PointBox } from "./app";
import type { FakeOcrPicture } from "./fakes";

export { vectors };

type Vector = (typeof vectors)[number];

export type Mode = "Redact" | "Pseudonymise";

// The slices of phase 7 merged so far (docs/designs/ocr-and-images.md, "A leak entry's new fields"):
// each slice adds its own name.
const mergedSlices: readonly string[] = [];

/**
 * Whether the leak suite runs `vector` in `mode`: an entry with `since` waits until that mode's
 * slice has merged. An entry run in no mode, one with no mark or one refused when added, waits for
 * both of its slices.
 */
export function runs(vector: Vector, mode?: Mode): boolean {
  if (!("since" in vector)) return true;
  const { redact, pseudonymise } = vector.since;
  const needed = mode === "Redact" ? [redact] : mode === "Pseudonymise" ? [pseudonymise] : [redact, pseudonymise];
  return needed.every((slice) => mergedSlices.includes(slice));
}

function pointBox(values: readonly number[]): PointBox {
  const [x0, y0, x1, y1, ...rest] = values;
  if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined || rest.length > 0) {
    throw new Error(`a mark's box needs four numbers, not [${values.join(", ")}]`);
  }
  return [x0, y0, x1, y1];
}

/**
 * The words OCR reads on each picture of `fixture`, as its leak entries give them
 * (docs/designs/ocr-and-images.md, "The fixed words of a test"), for the fake engine to answer with.
 */
export function wordsOf(fixture: string): FakeOcrPicture[] {
  const entry = vectors.find((vector) => vector.fixture === fixture && "words" in vector);
  if (entry === undefined || !("words" in entry)) throw new Error(`No leak entry gives the words of ${fixture}`);
  return entry.words.map(({ page, picture, words }) => ({ page, picture, words }));
}

export async function makeMark(page: Page, { mark, markType }: Vector): Promise<void> {
  if (mark === null || markType === null) throw new Error("the entry makes no mark");
  if ("select" in mark) await markText(page, mark.page, pointBox(mark.select), markType);
  else await drawBox(page, mark.page, pointBox(mark.box), markType);
}
