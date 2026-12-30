// The entries of tests/oracle/leak-vectors.json, and how a test makes an entry's mark.
import { basename } from "node:path";
import { expect, type Page } from "@playwright/test";
import entries from "../oracle/leak-vectors.json" with { type: "json" };
import { dragText, drawBox, fixturePath, inExplorer, markText, openApp, openPdf, pickType, show, typePassword, type PointBox } from "./app";
import { fakeOcrEngine, type FakeOcrPicture } from "./fakes";

type Entry = (typeof entries)[number];

/** An entry whose fixture is plain text: its marks are over letters, `{ find, nth }`, not at points; or it has none, and Auto finds its values. */
type TextVector = Extract<Entry, { readonly mark: { readonly find: string } } | { readonly auto: boolean }>;

const isText = (entry: Entry): entry is TextVector => entry.fixture.endsWith(".txt");

/** The entries of PDFs and image files, which are added, marked and downloaded in the app. */
export const vectors = entries.filter((entry): entry is Exclude<Entry, TextVector> => !isText(entry));

/** The entries of plain texts (docs/designs/text-documents.md, section 8): `text-documents.spec.ts` runs them. */
export const textVectors = entries.filter(isText);

type Vector = (typeof vectors)[number];

export type Mode = "Redact" | "Pseudonymise";

// The slices of phase 7 merged so far (docs/designs/ocr-and-images.md, "A leak entry's new fields"):
// each slice adds its own name.
const mergedSlices: readonly string[] = ["S2", "S6", "S7", "S8", "T47"];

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

export function pointBox(values: readonly number[]): PointBox {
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

/** The file the outside checker, which opens no password, compares an output with: the entry's fixture, or for a protected one the file it was locked from. */
export const sourcePath = (vector: Vector): string => fixturePath("plain" in vector ? vector.plain : vector.fixture);

/** Makes the entry's mark, then draws each of its `more` boxes in order. */
export async function makeMark(page: Page, vector: Vector): Promise<void> {
  const { mark, markType } = vector;
  if (mark === null || markType === null) throw new Error("the entry makes no mark");
  if ("select" in mark) await markText(page, mark.page, pointBox(mark.select), markType);
  else if ("drag" in mark) {
    // From one point to another, as a user drags across lines: from a letter on one to a letter on the next.
    await dragText(page, mark.page, pointBox(mark.drag));
    await pickType(page, markType);
  } else await drawBox(page, mark.page, pointBox(mark.box), markType);
  for (const each of "more" in vector ? vector.more : []) await drawBox(page, each.page, pointBox(each.box), markType);
}

/**
 * Opens `fixture` as a new project. One that needs a password is opened with the one its leak
 * entry gives. A scan whose leak entries give its words is read with OCR on,
 * by the fake engine answering with those words, and shown once it has joined, so its marks are
 * made on our layer as a user's would be.
 */
export async function openFixture(page: Page, fixture: string): Promise<void> {
  const scanned = vectors.some((vector) => vector.fixture === fixture && "words" in vector);
  const locked = vectors.find((vector) => vector.fixture === fixture && "password" in vector);
  if (scanned) await fakeOcrEngine(page, { pictures: wordsOf(fixture) });
  await openApp(page, "/", { ocr: scanned ? "on" : "off" });
  await openPdf(page, fixturePath(fixture));
  if (locked !== undefined && "password" in locked) await typePassword(page, locked.password);
  // Neither opens in a tab by itself.
  if (!scanned && locked === undefined) return;
  const file = basename(fixture);
  await expect(inExplorer(page, file)).toContainText(/Not started|In review|Approved/, { timeout: 15000 });
  await show(page, file);
}
