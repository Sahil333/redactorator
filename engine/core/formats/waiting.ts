// `entry.json` of a waiting file, `.localguard/locked/<document id>/entry.json`
// (docs/designs/password-protected-pdfs.md, Technical Plan, section 2): a file that is listed in the
// project and is not a document, since it needs a password to open.
import { isName, isOffset, isRecord } from "../../model/guards";
import { isDocumentId, type DocumentId } from "../../model/project";
import { versioned, type StoredFileProblem } from "./project";

const FORMAT = "redactorator-waiting-file";
// Raise the version only with a migration from every earlier one in the parser below.
const VERSION = 1;
const STATE = "needs-password";

export interface WaitingEntry {
  /** The id the document will have. */
  readonly id: DocumentId;
  readonly file: string;
  /** The path of the folder it was chosen from; absent when there was none. */
  readonly from?: string;
  readonly sha256: string;
  readonly size: number;
  /** When it was added, the same for each file of one add. */
  readonly added: string;
}

/** The file's text. Each field is written in a fixed order, with no indentation, as the project record is. */
export const waitingEntryJson = ({ id, file, from, sha256, size, added }: WaitingEntry): string => JSON.stringify({ format: FORMAT, version: VERSION, id, file, from, sha256, size, added, state: STATE });

export function parseWaitingEntry(text: string): WaitingEntry | StoredFileProblem {
  const stored = versioned(text, FORMAT, VERSION);
  if (typeof stored === "string") return stored;
  const { id, file, from, sha256, size, added, state } = stored.data;
  if (!isDocumentId(id) || !isName(file) || !isName(sha256) || !isOffset(size) || !isName(added) || state !== STATE) return "damaged";
  if (from === undefined) return { id, file, sha256, size, added };
  return isName(from) ? { id, file, from, sha256, size, added } : "damaged";
}
