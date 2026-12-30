import type { Brand } from "./brand";
import type { Box, Matrix, PageIndex, Points, Quad } from "./geometry";
import type { StandIn } from "./standIns";

/** RED-6: the colour of each redaction box, as `#rrggbb`, and whether it carries a `[TYPE]` label. */
export interface Appearance {
  readonly colour: string;
  readonly label: boolean;
}

/** Whether a chosen file is a PDF: by its type `application/pdf`, or by a `.pdf` name. */
export const isPdfFile = (file: { readonly type: string; readonly name: string }): boolean => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** The image files that can be documents (docs/designs/ocr-and-images.md, G22). */
export const imageFormats = ["png", "jpeg", "webp"] as const;

export type ImageFormat = (typeof imageFormats)[number];

/** Each image format's name, its media type, and the endings its files' names may have, the one it is saved with first. */
export const imageFiles: Readonly<Record<ImageFormat, { readonly name: string; readonly type: string; readonly endings: readonly [string, ...string[]] }>> = {
  png: { name: "PNG image", type: "image/png", endings: [".png"] },
  jpeg: { name: "JPEG image", type: "image/jpeg", endings: [".jpg", ".jpeg"] },
  webp: { name: "WebP image", type: "image/webp", endings: [".webp"] },
};

/** What a document is made from when it is no PDF: an image file, or plain text (docs/designs/text-documents.md). */
export type DocumentFormat = ImageFormat | "text";

export const documentFormats: readonly DocumentFormat[] = [...imageFormats, "text"];

/** Each format's name, media type and endings, plain text's beside the images'. */
export const formatFiles: Readonly<Record<DocumentFormat, (typeof imageFiles)[ImageFormat]>> = { ...imageFiles, text: { name: "Text", type: "text/plain", endings: [".txt"] } };

/** What matches a file name with one of `endings`. */
const endingIn = (endings: readonly string[]) => new RegExp(`(${endings.map((ending) => `\\${ending}`).join("|")})$`, "i");

const textEnding = endingIn(formatFiles.text.endings);

/** Whether a chosen file is a text document: by its name alone, as browsers call many other files plain text. */
export const isTextFile = (file: { readonly name: string }): boolean => textEnding.test(file.name);

/** The endings an image file's name may have. */
const imageEnding = endingIn(imageFormats.flatMap((format) => imageFiles[format].endings));

/** A document's file name without the ending of a PDF, an image or a text. */
export const withoutEnding = (name: string) => name.replace(/\.pdf$/i, "").replace(imageEnding, "").replace(textEnding, "");

/** Whether a chosen file may be an image document, by its type or its name; its first bytes decide (`imageFormatOf`). */
export const isImageFile = (file: { readonly type: string; readonly name: string }): boolean =>
  imageFormats.some((format) => file.type === imageFiles[format].type) || imageEnding.test(file.name);

const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0) => prefix.every((byte, index) => bytes[at + index] === byte);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The image format a file's first bytes say it is, or undefined for none of the three (T38). */
export function imageFormatOf(bytes: Uint8Array): ImageFormat | undefined {
  if (startsWith(bytes, PNG_SIGNATURE)) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  return startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8) ? "webp" : undefined;
}

export interface PageModel {
  readonly index: PageIndex;
  readonly width: Points;
  readonly height: Points;
}

export interface DocumentModel {
  readonly pages: readonly [PageModel, ...PageModel[]];
}

/**
 * One character of a page's text: MuPDF's structured-text blocks and lines, put in
 * reading order by `readingOrder` (engine/model/pageText.ts). A line ends with a "\n"
 * entry and a block with a second one; those have no box. Lines and blocks with no
 * characters add nothing. A character's
 * index in `PageText.chars` is its offset, as the ground-truth schema counts them.
 */
export type PageChar = { readonly c: string; readonly box: Box } | { readonly c: "\n"; readonly box: undefined };

export interface PageText {
  readonly chars: readonly PageChar[];
  /**
   * Where our layer's words are in `chars` (docs/designs/ocr-and-images.md, T23): one range of
   * offsets, [start, end), for each word OCR read and the layer placed, with the word's box. The
   * space our layer writes after a word is the layer's own, and in no word's range. Absent on a
   * page with no such word.
   */
  readonly ocrWords?: readonly OcrRange[];
  /**
   * How a text document's one sheet is laid out, and how it is read (docs/designs/text-documents.md,
   * sections 3 and 4). All of it is absent on a PDF's page. `wraps`: the entries that start a line
   * with no line end before them, in order.
   */
  readonly wraps?: readonly number[];
  /** The `>` marks of quoted lines, to draw: they are no entries, so they can't be marked. */
  readonly quotes?: readonly QuoteMarks[];
  /** The entries, in order, that only an invisible character sets apart from the entry before: the second reading has a space there (`secondReading`). */
  readonly gaps?: readonly number[];
  /** The entries that are drawn with more of the source than their own character, such as the red of ❤️, in order. */
  readonly looks?: readonly EntryLook[];
  /** The sheet's size, which a PDF's page gets from the worker. */
  readonly size?: SheetSize;
}

/** What is drawn for the entry `at` in place of its character. */
export interface EntryLook {
  readonly at: number;
  readonly text: string;
}

/** The `>` marks at the start of a quoted line: the entry they stand before, as they are written, and their box. */
export interface QuoteMarks {
  readonly start: number;
  readonly text: string;
  readonly box: Box;
}

export interface SheetSize {
  readonly width: Points;
  readonly height: Points;
}

/**
 * One word of our layer in a page's text: its offsets, its four corners as OCR gave them, and the
 * edges between its letters as OCR found them (docs/designs/ocr-and-images.md, T47).
 */
export interface OcrRange {
  readonly start: number;
  readonly end: number;
  readonly quad: Quad;
  readonly edges?: readonly number[];
}

/**
 * An image drawn on a page, which a box over it can spread from or to. Images too small, too
 * plain, or filling most of their page to be told apart from others are not listed.
 */
export interface PlacedImage {
  readonly page: PageIndex;
  /** Places the image's unit square in page space (see `Points`), its first row of pixels at y = 0. */
  readonly matrix: Matrix;
  /** Its width over its height, in pixels. */
  readonly aspect: number;
  /**
   * A difference hash of a 9 × 8 grey copy, 64 bits as 16 hex digits: whether each cell is
   * darker than the next one along. Copies at any size, or saved again, share most bits.
   */
  readonly fingerprint: string;
}

/**
 * A picture a page draws that OCR reads (docs/designs/ocr-and-images.md, T9): drawn at least
 * `MIN_PICTURE_POINTS` high and wide, and at least `MIN_PICTURE_PIXELS` on its shorter side.
 */
export interface Picture {
  /**
   * The same wherever one picture object is drawn: the number of its object in the working copy,
   * or, for a picture written inside a page's content, the page and its place among the pictures
   * the page draws. Used only while the document is read (T11).
   */
  readonly key: string;
  /** Places the picture's unit square in page space (see `Points`), its first row of pixels at y = 0. */
  readonly place: Matrix;
  /** Its size in pixels, as stored. */
  readonly width: number;
  readonly height: number;
}

/** T9's starting values: the least a picture is drawn, in points, and its least side, in pixels. */
export const MIN_PICTURE_POINTS = 18;
export const MIN_PICTURE_PIXELS = 32;

/** What the engine reads from a document for the project to keep: each page's text and its images. */
export interface Reading {
  readonly texts: readonly [PageText, ...PageText[]];
  readonly images: readonly PlacedImage[];
  /** Each page's pictures to read, by page; absent reads as none. */
  readonly pictures?: readonly (readonly Picture[])[];
}

/** One page's part of a stretch: [start, end) of the page's text, and the letters there. */
export interface StretchPart {
  readonly page: PageIndex;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/**
 * What the user marked and what replaces it: a range of a page's text, with the letters the mark
 * was made on, or a box with no text behind it, each deleted and boxed; or, in a pseudonymised
 * file, a stretch, deleted on each page it covers and written once as its stand-in
 * (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 6).
 */
export type Edit =
  | { readonly kind: "text"; readonly page: PageIndex; readonly start: number; readonly end: number; readonly text: string; readonly label: string }
  | { readonly kind: "box"; readonly page: PageIndex; readonly box: Box; readonly label: string }
  | { readonly kind: "standIn"; readonly standIn: StandIn; readonly parts: readonly [StretchPart, ...StretchPart[]] };

/** A stand-in a pseudonymised file holds: its page, the box it is drawn in, and its text. */
export interface WrittenStandIn {
  readonly page: PageIndex;
  readonly box: Box;
  readonly standIn: StandIn;
}

/**
 * What a file made from the marks does with a marked value: deletes it, or writes its stand-in in
 * its place (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 2).
 */
export type Mode = "redact" | "pseudonymise";

/** Which document a render reads: the document's working copy, or the cleaned output. */
export type Source = "original" | "output";

/** A drawn page: `width` by `height` pixels, row by row, four bytes each (red, green, blue, alpha). */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Names the exact way a build prepares and reads documents, its PDF engine's build included. A
 * different tag means each document's working copy and reading must be made again.
 */
export type ReaderTag = Brand<string, "ReaderTag">;

/** A format's name and a number, like `pdf-3`; a later build of the format has a higher number. */
export const isReaderTag = (value: unknown): value is ReaderTag => typeof value === "string" && /^[a-z]+-\d+$/.test(value);

export function readerTag(value: string): ReaderTag {
  if (!isReaderTag(value)) throw new Error("Not a reader tag");
  return value;
}

/** What preparing a document removed from it, by kind; never what or how much. */
export const removalKinds = [
  "metadata",
  "image-metadata",
  "annotations",
  "form-data",
  "signatures",
  "pending-redactions",
  "attachments",
  "scripts-actions",
  "links",
  "bookmarks",
  "page-labels",
  "accessibility-tags",
  "marked-content",
  "hidden-layers",
  "outside-page",
  "unshown-image-pixels",
  "thumbnails",
  "app-data",
  "old-revisions",
  "foreign-text-layer",
  "text-over-foreign-layer",
] as const;

export type RemovalKind = (typeof removalKinds)[number];

/**
 * Whether the document's original had another program's text layer over a picture, which
 * preparation deleted (docs/designs/ocr-and-images.md, T32): its cleaned file then carries our own
 * layer, without the marked words (T33).
 */
export const hadForeignLayer = (removed: readonly RemovalKind[]): boolean => removed.includes("foreign-text-layer");
