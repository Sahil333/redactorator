import type { EngineError, Refusal } from "../api/errors";
import type { AllowancePort, IncomingFile } from "../api/facade";
import { imageFormatOf, isImageFile, isPdfFile, type ImageFormat } from "../model/document";
import { newDocumentId, type HeldFile, type OcrSetting } from "../model/project";
import { sha256 } from "./hash";
import type { PdfClient } from "./pdf-client/client";
import type { ImageCodec } from "./ports";
import type { NewDocument, PreparedFiles } from "./stored/projects";

/** The chosen files that can join a project, and those that can't, with why. */
export interface Intake {
  readonly added: readonly NewDocument[];
  readonly refused: readonly Refusal[];
}

/** Told the number of each chosen document, counting from 1, as intake starts on it. */
export type OnDocument = (at: number) => void;

// A folder's own files, such as .DS_Store, are not documents the user chose.
const isHidden = (file: IncomingFile) => file.name.startsWith(".");

/** The chosen files intake takes, in the order a folder lists them. */
const chosen = (files: readonly IncomingFile[]) => files.filter((file) => !isHidden(file)).toSorted((a, b) => a.path.localeCompare(b.path));

/** Whether a chosen file may be a document, by its type or name: a PDF, or a PNG, JPEG or WebP file. */
const mayBeDocument = (file: IncomingFile) => isPdfFile(file) || isImageFile(file);

/** How many documents the account may still add: a free account's allowance, or "unlimited". */
type Budget = ReturnType<AllowancePort["budget"]>;

/** The names of the chosen documents intake prepares, in its order: as many as the budget allows, unless one of them is refused. */
export function chosenDocuments(files: readonly IncomingFile[], budget: Budget): string[] {
  const names = chosen(files)
    .filter(mayBeDocument)
    .map(({ name }) => name);
  return budget === "unlimited" ? names : names.slice(0, budget);
}

// An image file of more pixels is refused when it is added (docs/designs/ocr-and-images.md, T38, Q6).
const MOST_IMAGE_PIXELS = 40_000_000;

/** What prepares a document's original: the PDF worker, and for an image file the host's decoder first. */
export interface Preparers {
  readonly client: Pick<PdfClient, "prepare" | "wrap">;
  readonly codec: Pick<ImageCodec, "decode">;
}

/**
 * A document's original prepared by the PDF worker: a PDF as it is, and an image file of `format`
 * decoded by the host and wrapped as a one-page PDF first (T38). An image the host can't decode is
 * no image file it takes; one of more than one frame, or more than 40 million pixels, is refused.
 */
export async function prepareOriginal(bytes: Uint8Array, format: ImageFormat | undefined, { client, codec }: Preparers): Promise<PreparedFiles | Pick<EngineError, "code" | "message">> {
  if (format === undefined) return client.prepare(bytes);
  const decoded = await codec.decode(bytes, format, MOST_IMAGE_PIXELS);
  if (decoded === undefined) return { code: "unsupported-file" };
  if (decoded.frames > 1) return { code: "image-frames" };
  if (decoded.pixels === undefined) return { code: "image-too-large" };
  return client.wrap(decoded.pixels);
}

/** A chosen file's bytes as read, and their SHA-256; "unreadable" when they could not be read. */
type Read = { readonly bytes: Uint8Array<ArrayBuffer>; readonly sha256: string } | "unreadable";

async function readChosen(file: IncomingFile): Promise<Read> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await file.read();
  } catch {
    return "unreadable";
  }
  return { bytes, sha256: await sha256(bytes) };
}

/** Where in `untaken` the held file whose bytes were `read` is; -1 when none is, or nothing was read. */
const heldIndex = (untaken: readonly HeldFile[], read: Read | undefined): number =>
  read === undefined || read === "unreadable" ? -1 : untaken.findIndex((each) => each.sha256 === read.sha256);

/** A chosen file read, unless it was read already, and prepared, as a PDF or by its first bytes as an image file; or why it is refused. */
async function prepareChosen(file: IncomingFile, early: Read | undefined, preparers: Preparers): Promise<Omit<NewDocument, "id" | "file" | "toRead"> | Refusal["error"]> {
  const read = early ?? (await readChosen(file));
  if (read === "unreadable") return { code: "unreadable-file" };
  const format = imageFormatOf(read.bytes);
  if (format === undefined && !isPdfFile(file)) return { code: "unsupported-file" };
  const prepared = await prepareOriginal(read.bytes, format, preparers);
  if ("code" in prepared) return prepared;
  return { ...prepared, bytes: read.bytes, sha256: read.sha256, ...(format !== undefined && { format }) };
}

/**
 * Reads each chosen file and has the PDF worker prepare it, in the order a folder lists them,
 * until as many are accepted as `budget` allows; the documents after that are not read, and are
 * refused with `free-limit`. A file is a PDF, or a PNG, JPEG or WebP file by its first bytes; any
 * other is refused with `unsupported-file`. A file whose SHA-256 is in `held`, the files removed
 * from the project, takes its old id and uses none of the budget, so it is taken even when none is
 * left; each held id goes to the first such file only (docs/designs/ocr-and-images.md, T43). While
 * `held` has an id no file has taken, every chosen document is read and fingerprinted before the
 * budget is applied; with none, no more files are read than the budget allows. A file is to be read
 * when `ocr` is on and preparation listed pictures to read (T5). It stores nothing.
 */
export async function intake(
  files: readonly IncomingFile[],
  preparers: Preparers,
  budget: Budget,
  ocr: OcrSetting,
  held: readonly HeldFile[],
  onDocument?: OnDocument,
): Promise<Intake> {
  const total = chosenDocuments(files, budget).length;
  const untaken = [...held];
  let counted = 0;
  let documents = 0;

  /** One chosen file added, under a held id or a new one, or why it is refused. */
  async function take(file: IncomingFile): Promise<NewDocument | Refusal["error"]> {
    if (!mayBeDocument(file)) return { code: "unsupported-file" };
    const early = untaken.length > 0 ? await readChosen(file) : undefined;
    const heldAt = heldIndex(untaken, early);
    if (heldAt < 0 && counted === budget) return { code: "free-limit" };
    // A document refused within the budget brings in one more, so the count stops at the total shown.
    onDocument?.(Math.min(++documents, total));
    const prepared = await prepareChosen(file, early, preparers);
    if ("code" in prepared) return prepared;
    const [again] = heldAt < 0 ? [] : untaken.splice(heldAt, 1);
    if (again === undefined) counted++;
    const toRead = ocr === "on" && (prepared.reading.pictures ?? []).some((pictures) => pictures.length > 0);
    return { ...prepared, id: again?.id ?? newDocumentId(), file: file.name, toRead };
  }

  const added: NewDocument[] = [];
  const refused: Refusal[] = [];
  for (const file of chosen(files)) {
    const taken = await take(file);
    if ("code" in taken) refused.push({ file: file.name, error: taken });
    else added.push(taken);
  }
  return { added, refused };
}
