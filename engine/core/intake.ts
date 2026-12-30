import type { EngineError, Refusal } from "../api/errors";
import type { AllowancePort, IncomingFile } from "../api/facade";
import { imageFormatOf, isImageFile, isPdfFile, isTextFile, type DocumentFormat, type RemovalKind } from "../model/document";
import { newDocumentId, type DocumentId, type HeldFile, type OcrSetting } from "../model/project";
import { sha256 } from "./hash";
import type { PdfClient } from "./pdf-client/client";
import type { ImageCodec, LoadRuler } from "./ports";
import type { NewDocument, PreparedFiles } from "./stored/projects";
import type { NewWaiting } from "./stored/waiting";
import { prepareText, refusedText, refusedUnread } from "./textDocument";

/** The chosen files that can join a project, those that wait for a password, and those that can't be taken, with why. */
export interface Intake {
  readonly added: readonly NewDocument[];
  readonly waiting: readonly NewWaiting[];
  readonly refused: readonly Refusal[];
}

/** Told the number of each chosen document, counting from 1, as intake starts on it. */
export type OnDocument = (at: number) => void;

// A folder's own files, such as .DS_Store, are not documents the user chose.
const isHidden = (file: IncomingFile) => file.name.startsWith(".");

/** The chosen files intake takes, in the order a folder lists them. */
const chosen = (files: readonly IncomingFile[]) => files.filter((file) => !isHidden(file)).toSorted((a, b) => a.path.localeCompare(b.path));

/** Whether a chosen file may be a document, by its type or name: a PDF, a PNG, JPEG or WebP file, or a text. */
const mayBeDocument = (file: IncomingFile) => isPdfFile(file) || isImageFile(file) || isTextFile(file);

/** How many documents the account may still add: a free account's allowance, or "unlimited". */
type Budget = ReturnType<AllowancePort["budget"]>;

/** Why a chosen text is refused with no look at what it holds; undefined for any other file. */
const refusedAtOnce = (file: IncomingFile) => (isTextFile(file) ? refusedUnread(file) : undefined);

/** The names of the chosen documents intake prepares, in its order: as many as the budget allows, unless one of them is refused. */
export function chosenDocuments(files: readonly IncomingFile[], budget: Budget): string[] {
  const names = chosen(files)
    .filter((file) => mayBeDocument(file) && refusedAtOnce(file) === undefined)
    .map(({ name }) => name);
  return budget === "unlimited" ? names : names.slice(0, budget);
}

// An image file of more pixels is refused when it is added (docs/designs/ocr-and-images.md, T38, Q6).
const MOST_IMAGE_PIXELS = 40_000_000;

/** What prepares a document's original: the PDF worker, and for an image file the host's decoder first; for a text the host's ruler alone. */
export interface Preparers {
  readonly client: Pick<PdfClient, "prepare" | "wrap">;
  readonly codec: Pick<ImageCodec, "decode">;
  readonly ruler: LoadRuler;
}

type Refused = Pick<EngineError, "code" | "message">;

/** Gives a protected PDF without its password, or why it can't; undefined when there is no such copy. */
type Unlocking = () => Promise<Uint8Array<ArrayBuffer> | Refused | undefined>;

/**
 * A PDF prepared by the PDF worker as it is, and only when that is refused for its password, as
 * `unlocked` gives it: a PDF that never had one is never replaced by a stray copy. Unlocking merges
 * a file's versions into one, so whether it had earlier ones is taken from the refusal
 * (docs/designs/password-protected-pdfs.md, section 6).
 */
async function preparePdf(bytes: Uint8Array, client: Preparers["client"], unlocked: Unlocking): Promise<PreparedFiles | Refused> {
  const prepared = await client.prepare(bytes);
  if (!("code" in prepared) || prepared.code !== "encrypted") return prepared;
  const copy = await unlocked();
  if (copy === undefined) return prepared;
  const again = copy instanceof Uint8Array ? await client.prepare(copy) : copy;
  if ("code" in again || prepared.hadVersions !== true) return again;
  return { ...again, removed: [...new Set<RemovalKind>([...again.removed, "old-revisions"])].toSorted() };
}

/** What `prepareOriginal` is given for a file no password has been typed for. */
const noCopy: Unlocking = () => Promise.resolve(undefined);

/**
 * A document's original prepared by the PDF worker: a PDF as it is, or as `unlocked` gives it when it
 * needs a password; and an image file of `format`
 * decoded by the host and wrapped as a one-page PDF first (T38). An image the host can't decode is
 * no image file it takes; one of more than one frame, or more than 40 million pixels, is refused.
 * A text is laid out as it is, with no worker (docs/designs/text-documents.md, section 3).
 */
export async function prepareOriginal(bytes: Uint8Array, format: DocumentFormat | undefined, { client, codec, ruler }: Preparers, unlocked: Unlocking): Promise<PreparedFiles | Refused> {
  if (format === undefined) return preparePdf(bytes, client, unlocked);
  if (format === "text") return prepareText(bytes, ruler);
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

/** What a chosen file whose bytes are `bytes` is, besides a PDF: a text by its name, or an image by its first bytes. */
const formatOf = (file: IncomingFile, bytes: Uint8Array): DocumentFormat | undefined => (isTextFile(file) ? "text" : imageFormatOf(bytes));

/** A chosen file, as it was `read`, prepared, as a PDF, a text, or an image file; or why it is refused. */
async function prepareChosen(file: IncomingFile, read: Exclude<Read, "unreadable">, preparers: Preparers): Promise<Omit<NewDocument, "id" | "file" | "toRead"> | Refusal["error"]> {
  const format = formatOf(file, read.bytes);
  if (format === undefined && !isPdfFile(file)) return { code: "unsupported-file" };
  const refused = format === "text" ? refusedText(read.bytes) : undefined;
  if (refused !== undefined) return refused;
  const prepared = await prepareOriginal(read.bytes, format, preparers, noCopy);
  if ("code" in prepared) return prepared;
  return { ...prepared, bytes: read.bytes, sha256: read.sha256, ...(format !== undefined && { format }) };
}

/** A chosen file that needs a password, to be listed under `id`. */
function waits(file: IncomingFile, { bytes, sha256 }: Exclude<Read, "unreadable">, id: DocumentId): { readonly waiting: NewWaiting } {
  const from = file.path.slice(0, Math.max(0, file.path.lastIndexOf("/")));
  return { waiting: { id, file: file.name, ...(from !== "" && { from }), sha256, size: bytes.length, chosen: file } };
}

/** Whether a file just prepared is to be read: `ocr` is on and preparation listed pictures to read (docs/designs/ocr-and-images.md, T5). */
const isToRead = ({ reading }: PreparedFiles, ocr: OcrSetting) => ocr === "on" && (reading.pictures ?? []).some((pictures) => pictures.length > 0);

/**
 * Reads each chosen file and has the PDF worker prepare it, in the order a folder lists them,
 * until as many are accepted as `budget` allows; the documents after that are refused with
 * `free-limit`. A PDF that needs a password goes to `waiting`, and uses none of the budget: past it,
 * each PDF is read only to ask that, so that a file's name does not decide whether it is listed
 * (docs/designs/password-protected-pdfs.md, section 3). A file is a PDF, or a PNG, JPEG or WebP
 * file by its first bytes, or a `.txt` file chosen by itself, not in a folder; any other is refused. A file whose SHA-256 is in
 * `held`, the files removed from the project, takes its old id and uses none of the budget, so it is
 * taken even when none is left; each held id goes to the first such file only
 * (docs/designs/ocr-and-images.md, T43). While `held` has an id no file has taken, every chosen
 * document is read and fingerprinted before the budget is applied. It stores nothing.
 */
export async function intake(
  files: readonly IncomingFile[],
  preparers: Preparers & { readonly client: Pick<PdfClient, "tryPassword"> },
  budget: Budget,
  ocr: OcrSetting,
  held: readonly HeldFile[],
  onDocument?: OnDocument,
): Promise<Intake> {
  const total = chosenDocuments(files, budget).length;
  const untaken = [...held];
  let counted = 0;
  let documents = 0;

  /** The id of the held file at `heldAt`, which no later file takes; a new one when there is none. */
  const takeId = (heldAt: number): DocumentId => (heldAt < 0 ? undefined : untaken.splice(heldAt, 1)[0]?.id) ?? newDocumentId();

  /** A document past the budget: listed when it needs a password, and refused otherwise. */
  async function pastBudget(file: IncomingFile, early: Read | undefined): Promise<{ readonly waiting: NewWaiting } | Refusal["error"]> {
    const read = isPdfFile(file) ? (early ?? (await readChosen(file))) : "unreadable";
    if (read === "unreadable" || (await preparers.client.tryPassword(read.bytes)) !== "needs-password") return { code: "free-limit" };
    return waits(file, read, newDocumentId());
  }

  /** One chosen file added or listed, under a held id or a new one, or why it is refused. */
  async function take(file: IncomingFile): Promise<NewDocument | { readonly waiting: NewWaiting } | Refusal["error"]> {
    if (!mayBeDocument(file)) return { code: "unsupported-file" };
    const refused = refusedAtOnce(file);
    if (refused !== undefined) return refused;
    const early = untaken.length > 0 ? await readChosen(file) : undefined;
    const heldAt = heldIndex(untaken, early);
    if (heldAt < 0 && counted === budget) return pastBudget(file, early);
    // A document refused within the budget brings in one more, so the count stops at the total shown.
    onDocument?.(Math.min(++documents, total));
    const read = early ?? (await readChosen(file));
    if (read === "unreadable") return { code: "unreadable-file" };
    const prepared = await prepareChosen(file, read, preparers);
    if ("code" in prepared) return prepared.code === "encrypted" ? waits(file, read, takeId(heldAt)) : prepared;
    if (heldAt < 0) counted++;
    return { ...prepared, id: takeId(heldAt), file: file.name, toRead: isToRead(prepared, ocr) };
  }

  const added: NewDocument[] = [];
  const waiting: NewWaiting[] = [];
  const refused: Refusal[] = [];
  for (const file of chosen(files)) {
    const taken = await take(file);
    if ("code" in taken) refused.push({ file: file.name, error: taken });
    else if ("waiting" in taken) waiting.push(taken.waiting);
    else added.push(taken);
  }
  return { added, waiting, refused };
}

/** A waiting file a password opens, and how its stored copy is read, which fails when it is no longer the one recorded. */
export interface OpenedFile {
  readonly id: DocumentId;
  readonly file: string;
  read(): Promise<{ readonly bytes: Uint8Array<ArrayBuffer>; readonly sha256: string }>;
}

/** Of the waiting files a password opened, those that can join the project, and those that can't, each named by its id, with why. */
export interface OpenedIntake {
  readonly added: readonly NewDocument[];
  readonly refused: readonly (Refusal & { readonly id: DocumentId })[];
}

/** What reads a waiting file's stored copy as it is written. Made apart from intake's own work, whose closures would keep the copy read there in memory. */
const readAsWritten = (read: OpenedFile["read"]) => async () => (await read()).bytes;

/**
 * Intake of the waiting files `password` opens (docs/designs/password-protected-pdfs.md, section 4):
 * each unlocked and prepared, in the order given, until as many are accepted as `budget` allows. Each
 * keeps its own id, and one in `held`, the ids of the documents removed from the project, uses none
 * of the budget. The protected file is not kept in memory: it is read again as it is written.
 */
export async function intakeOpened(
  files: readonly OpenedFile[],
  password: string,
  preparers: Preparers & { readonly client: Pick<PdfClient, "unlock"> },
  budget: Budget,
  ocr: OcrSetting,
  held: ReadonlySet<DocumentId>,
): Promise<OpenedIntake> {
  let counted = 0;

  async function take({ id, file, read }: OpenedFile): Promise<NewDocument | Refused> {
    if (!held.has(id) && counted === budget) return { code: "free-limit" };
    const stored = await read().catch(() => undefined);
    if (stored === undefined) return { code: "unreadable-file" };
    let copy: Uint8Array<ArrayBuffer> | undefined;
    const prepared = await prepareOriginal(stored.bytes, undefined, preparers, async () => {
      const unlocked = await preparers.client.unlock(stored.bytes, password);
      if (unlocked instanceof Uint8Array) copy = unlocked;
      return unlocked;
    });
    if ("code" in prepared) return prepared;
    if (!held.has(id)) counted++;
    return { ...prepared, id, file, bytes: readAsWritten(read), ...(copy !== undefined && { unlocked: copy }), sha256: stored.sha256, toRead: isToRead(prepared, ocr) };
  }

  const added: NewDocument[] = [];
  const refused: OpenedIntake["refused"][number][] = [];
  for (const each of files) {
    const taken = await take(each);
    if ("code" in taken) refused.push({ file: each.file, id: each.id, error: taken });
    else added.push(taken);
  }
  return { added, refused };
}
