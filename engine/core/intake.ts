import type { Refusal } from "../api/errors";
import type { AllowancePort, IncomingFile } from "../api/facade";
import { isPdfFile } from "../model/document";
import { newDocumentId, type HeldFile, type OcrSetting } from "../model/project";
import { sha256 } from "./hash";
import type { PdfClient } from "./pdf-client/client";
import type { NewDocument } from "./stored/projects";

/** The chosen files that can join a project, and those that can't, with why. */
export interface Intake {
  readonly added: readonly NewDocument[];
  readonly refused: readonly Refusal[];
}

/** Told the number of each chosen PDF, counting from 1, as intake starts on it. */
export type OnPdf = (at: number) => void;

// A folder's own files, such as .DS_Store, are not documents the user chose.
const isHidden = (file: IncomingFile) => file.name.startsWith(".");

/** The chosen files intake takes, in the order a folder lists them. */
const chosen = (files: readonly IncomingFile[]) => files.filter((file) => !isHidden(file)).toSorted((a, b) => a.path.localeCompare(b.path));

/** How many documents the account may still add: a free account's allowance, or "unlimited". */
type Budget = ReturnType<AllowancePort["budget"]>;

/** The names of the chosen PDFs intake prepares, in its order: as many as the budget allows, unless one of them is refused. */
export function chosenPdfs(files: readonly IncomingFile[], budget: Budget): string[] {
  const names = chosen(files)
    .filter(isPdfFile)
    .map(({ name }) => name);
  return budget === "unlimited" ? names : names.slice(0, budget);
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

/** A chosen file read, unless it was read already, and prepared by the PDF worker; or why it is refused. */
async function prepareChosen(file: IncomingFile, early: Read | undefined, client: PdfClient): Promise<Omit<NewDocument, "id" | "file" | "toRead"> | Refusal["error"]> {
  const read = early ?? (await readChosen(file));
  if (read === "unreadable") return { code: "unreadable-file" };
  const prepared = await client.prepare(read.bytes);
  return "code" in prepared ? prepared : { ...prepared, bytes: read.bytes, sha256: read.sha256 };
}

/**
 * Reads each chosen file and has the PDF worker prepare it, in the order a folder lists them,
 * until as many are accepted as `budget` allows; the PDFs after that are not read, and are refused
 * with `free-limit`. A file whose SHA-256 is in `held`, the files removed from the project, takes
 * its old id and uses none of the budget, so it is taken even when none is left; each held id goes
 * to the first such file only (docs/designs/ocr-and-images.md, T43). While `held` has an id no file
 * has taken, every chosen PDF is read and fingerprinted before the budget is applied; with none, no
 * more files are read than the budget allows. A file is to be read when `ocr` is on and preparation
 * listed pictures to read (T5). It stores nothing.
 */
export async function intake(files: readonly IncomingFile[], client: PdfClient, budget: Budget, ocr: OcrSetting, held: readonly HeldFile[], onPdf?: OnPdf): Promise<Intake> {
  const total = chosenPdfs(files, budget).length;
  const untaken = [...held];
  let counted = 0;
  let pdfs = 0;

  /** One chosen file added, under a held id or a new one, or why it is refused. */
  async function take(file: IncomingFile): Promise<NewDocument | Refusal["error"]> {
    if (!isPdfFile(file)) return { code: "not-pdf" };
    const early = untaken.length > 0 ? await readChosen(file) : undefined;
    const heldAt = heldIndex(untaken, early);
    if (heldAt < 0 && counted === budget) return { code: "free-limit" };
    // A PDF refused within the budget brings in one more, so the count stops at the total shown.
    onPdf?.(Math.min(++pdfs, total));
    const prepared = await prepareChosen(file, early, client);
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
