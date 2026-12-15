import type { Refusal } from "../api/errors";
import type { AllowancePort, IncomingFile } from "../api/facade";
import { isPdfFile } from "../model/document";
import { newDocumentId, type OcrSetting } from "../model/project";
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

/**
 * Reads each chosen file and has the PDF worker prepare it, in the order a folder lists them,
 * until as many are accepted as `budget` allows; the PDFs after that are not read, and are refused
 * with `free-limit`. A file is to be read when `ocr` is on and preparation listed pictures to read
 * (docs/designs/ocr-and-images.md, T5). It stores nothing.
 */
export async function intake(files: readonly IncomingFile[], client: PdfClient, budget: Budget, ocr: OcrSetting, onPdf?: OnPdf): Promise<Intake> {
  const added: NewDocument[] = [];
  const refused: Refusal[] = [];
  const total = chosenPdfs(files, budget).length;
  let pdfs = 0;
  for (const file of chosen(files)) {
    if (!isPdfFile(file)) {
      refused.push({ file: file.name, error: { code: "not-pdf" } });
      continue;
    }
    if (added.length === budget) {
      refused.push({ file: file.name, error: { code: "free-limit" } });
      continue;
    }
    // A PDF refused within the budget brings in one more, so the count stops at the total shown.
    onPdf?.(Math.min(++pdfs, total));
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = await file.read();
    } catch {
      refused.push({ file: file.name, error: { code: "unreadable-file" } });
      continue;
    }
    const prepared = await client.prepare(bytes);
    if ("code" in prepared) refused.push({ file: file.name, error: prepared });
    else {
      const toRead = ocr === "on" && (prepared.reading.pictures ?? []).some((pictures) => pictures.length > 0);
      added.push({ ...prepared, id: newDocumentId(), file: file.name, bytes, sha256: await sha256(bytes), toRead });
    }
  }
  return { added, refused };
}
