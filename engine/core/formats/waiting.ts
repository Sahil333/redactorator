// `entry.json` of a waiting file, `.localguard/locked/<document id>/entry.json`
// (docs/designs/password-protected-pdfs.md, Technical Plan, section 2): a file that is listed in the
// project and is not a document, since it needs a password to open, or a password opened it and it
// can't be cleaned.
import type { WaitingState } from "../../api/state";
import { readerErrorCodes } from "../../model/errors";
import { isName, isOffset } from "../../model/guards";
import { isDocumentId, type DocumentId } from "../../model/project";
import { versioned, type StoredFileProblem } from "./project";

const FORMAT = "redactorator-waiting-file";
// Raise the version only with a migration from every earlier one in the parser below.
const VERSION = 1;

/** What an entry can say of its file; that its stored copy can't be used is seen, not stored. */
type StoredState = Exclude<WaitingState, { readonly state: "unusable" }>;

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
  readonly now: StoredState;
}

/** The file's text. Each field is written in a fixed order, with no indentation, as the project record is. */
export const waitingEntryJson = ({ id, file, from, sha256, size, added, now }: WaitingEntry): string => JSON.stringify({ format: FORMAT, version: VERSION, id, file, from, sha256, size, added, ...now });

function parseState({ state, code }: Record<string, unknown>): StoredState | undefined {
  if (state === "needs-password") return { state };
  const known = readerErrorCodes.find((each) => each === code);
  return state === "cannot-clean" && known !== undefined ? { state, code: known } : undefined;
}

export function parseWaitingEntry(text: string): WaitingEntry | StoredFileProblem {
  const stored = versioned(text, FORMAT, VERSION);
  if (typeof stored === "string") return stored;
  const { id, file, from, sha256, size, added } = stored.data;
  const now = parseState(stored.data);
  if (!isDocumentId(id) || !isName(file) || !isName(sha256) || !isOffset(size) || !isName(added) || now === undefined) return "damaged";
  if (from === undefined) return { id, file, sha256, size, added, now };
  return isName(from) ? { id, file, from, sha256, size, added, now } : "damaged";
}
