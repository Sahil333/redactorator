// T31's "no picture changed", judged where only text is deleted: before and after the passes that
// delete a foreign layer, in the same document (docs/designs/ocr-and-images.md, T31).
import type * as mupdf from "mupdf";
import { digest, objectDigest } from "../digest";
import { eachDrawnImage } from "../images";
import { nameAt } from "../objects";

/** What one drawn picture is: its image object, or, for one with no stream of its own, a digest of its pixels and its mask's. */
type Source = { readonly object: number } | { readonly pixels: string };

/** The pictures a page draws, in order, as the passes found them. */
export interface PagePictures {
  /** Where each is drawn: its matrix and its size in pixels. */
  readonly places: readonly string[];
  readonly sources: readonly Source[];
  /** Each image object the page's resources reach, by number: a digest of it and of every object it reaches. */
  readonly objects: ReadonlyMap<number, number>;
}

const placeOf = (image: mupdf.Image, ctm: mupdf.Matrix) => `${ctm.join(" ")} ${image.getWidth()}x${image.getHeight()}`;

/** The image objects `value` reaches, by number, `/Parent` left out. */
function imageObjects(value: mupdf.PDFObject, seen: Set<number>, found: number[]): void {
  if (value.isNull()) return;
  if (value.isIndirect()) {
    const number = value.asIndirect();
    if (seen.has(number)) return;
    seen.add(number);
    if (value.isStream() && nameAt(value.resolve(), "Subtype") === "Image") found.push(number);
  }
  const object = value.resolve();
  if (object.isDictionary()) object.forEach((child, key) => key !== "Parent" && imageObjects(child, seen, found));
  else if (object.isArray()) object.forEach((child) => imageObjects(child, seen, found));
}

/** A digest of an image object and of every object it reaches, `/Parent` left out: its masks, colour spaces and parameters. */
function reachedDigest(document: mupdf.PDFDocument, number: number): number {
  let hash: number | undefined;
  const seen = new Set<number>();
  const visit = (value: mupdf.PDFObject): void => {
    if (value.isNull()) return;
    if (value.isIndirect()) {
      if (seen.has(value.asIndirect())) return;
      seen.add(value.asIndirect());
      hash = objectDigest(value, hash);
    }
    const object = value.resolve();
    if (object.isDictionary()) object.forEach((child, key) => key !== "Parent" && visit(child));
    else if (object.isArray()) object.forEach(visit);
  };
  visit(document.newIndirect(number));
  return hash ?? 0;
}

/** A digest of an image's decoded pixels, and of its mask's. */
function pixelsOf(image: mupdf.Image): string {
  const decoded = (each: mupdf.Image) => {
    const pixmap = each.toPixmap();
    try {
      return digest(pixmap.getPixels());
    } finally {
      pixmap.destroy();
    }
  };
  const mask = image.getMask();
  try {
    return `${decoded(image)} ${mask === null ? "" : decoded(mask)}`;
  } finally {
    mask?.destroy();
  }
}

/**
 * Each picture the page draws, in order: where, and what. A drawn image is told to be an image
 * object's by MuPDF's own identity: it keeps an image object it loaded, and loading the object
 * again gives the same image. Every image object the page's resources reach is loaded first, so
 * a picture drawn from one is that image. Any other picture, one written inside the content or
 * one MuPDF loaded afresh, is decoded.
 */
function drawn(document: mupdf.PDFDocument, page: mupdf.PDFPage): { readonly numbers: number[]; readonly places: string[]; readonly sources: Source[] } {
  const numbers: number[] = [];
  imageObjects(page.getObject().getInheritable("Resources"), new Set(), numbers);
  const loaded = new Map<number, mupdf.Image>();
  const places: string[] = [];
  const sources: Source[] = [];
  // A throw inside MuPDF's callback could leave it half run, so a failure is only noted there.
  let failed = false;
  try {
    for (const number of numbers) {
      try {
        loaded.set(number, document.loadImage(document.newIndirect(number)));
      } catch {
        // An image MuPDF can't load is drawn from no object: if the page draws it, it is decoded.
      }
    }
    const byImage = new Map([...loaded].map(([number, image]) => [image.pointer, number]));
    eachDrawnImage(page, (image, ctm) => {
      try {
        const object = byImage.get(image.pointer);
        places.push(placeOf(image, ctm));
        sources.push(object === undefined ? { pixels: pixelsOf(image) } : { object });
      } catch {
        failed = true;
      }
    });
  } finally {
    for (const image of loaded.values()) image.destroy();
  }
  if (failed) throw new Error("A picture could not be read");
  return { numbers, places, sources };
}

/** The pictures a page draws, before the passes. */
export function picturesOn(document: mupdf.PDFDocument, page: mupdf.PDFPage): PagePictures {
  const { numbers, places, sources } = drawn(document, page);
  return { places, sources, objects: new Map(numbers.map((number) => [number, reachedDigest(document, number)])) };
}

/** A picture's pixels as it is now: an image object's are those it held before when its digest has not changed. */
function pixelsNow(document: mupdf.PDFDocument, source: Source): string {
  if ("pixels" in source) return source.pixels;
  const image = document.loadImage(document.newIndirect(source.object));
  try {
    return pixelsOf(image);
  } finally {
    image.destroy();
  }
}

/**
 * Whether the page, after the passes, draws every picture it drew before, in the same order, at
 * the same place, with the same pixels. Every image object the page's resources reached before
 * must be unchanged, with every object it reaches: if the passes changed one, its pixels before
 * are gone, and MuPDF may still hold the image it loaded from it, so the page fails. A picture
 * drawn from the same unchanged object is the same picture; any other is decoded on both sides
 * and compared.
 */
export function samePictures(document: mupdf.PDFDocument, page: mupdf.PDFPage, before: PagePictures): boolean {
  for (const [number, hash] of before.objects) if (reachedDigest(document, number) !== hash) return false;
  const after = drawn(document, page);
  if (after.places.length !== before.places.length || after.places.some((place, index) => place !== before.places[index])) return false;
  return after.sources.every((source, index) => {
    const was = before.sources[index];
    if (was === undefined) return false;
    if ("object" in was && "object" in source && was.object === source.object) return true;
    return pixelsNow(document, was) === pixelsNow(document, source);
  });
}

/** Where each picture the page draws is drawn, in order, read without decoding any: for the last check, on the saved working copy. */
export function placesOf(page: mupdf.Page): string[] {
  const places: string[] = [];
  let failed = false;
  eachDrawnImage(page, (image, ctm) => {
    try {
      places.push(placeOf(image, ctm));
    } catch {
      failed = true;
    }
  });
  if (failed) throw new Error("A picture could not be read");
  return places;
}
