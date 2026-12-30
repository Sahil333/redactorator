// A text document's prepared files (docs/designs/text-documents.md, sections 3 and 4): its working
// copy is the text as it came, and its one page is that text laid out. No worker takes part.
import type { DocumentHandle } from "../api/state";
import type { PageText } from "../model/document";
import type { DocumentId } from "../model/project";
import { sheetPage } from "../model/textSheet";
import { layOut } from "../text/layout";
import { decodeSource, isReadAs, readSource, type ReadText } from "../text/source";
import type { LoadRuler } from "./ports";
import type { PreparedFiles } from "./stored/projects";

/** A text read, and laid out on its sheet. */
interface Sheet {
  readonly read: ReadText;
  readonly text: PageText;
}

/** `bytes` read as text and laid out; undefined when they are no plain text. */
export async function sheetOf(bytes: Uint8Array, ruler: LoadRuler): Promise<Sheet | undefined> {
  const source = decodeSource(bytes);
  if (source === undefined) return undefined;
  const read = readSource(source);
  return { read, text: layOut(read, await ruler(source)) };
}

/** A text document's original prepared; `unsupported-file` when it is no plain text. */
export async function prepareText(bytes: Uint8Array, ruler: LoadRuler): Promise<PreparedFiles | { readonly code: "unsupported-file" }> {
  const sheet = await sheetOf(bytes, ruler);
  return sheet === undefined ? { code: "unsupported-file" } : { preparedBytes: bytes.slice(), reading: { texts: [sheet.text], images: [] }, removed: [], format: "text" };
}

/** The working copy `bytes` read again; undefined when the stored page text `text` is not what it is read as, so that offsets in the one are not places in the other. */
export function readAgain(bytes: Uint8Array, text: PageText | undefined): ReadText | undefined {
  const source = decodeSource(bytes);
  const read = source === undefined ? undefined : readSource(source);
  return read !== undefined && text !== undefined && isReadAs(read, text) ? read : undefined;
}

/** The handle of a text document's sheet; undefined for a page text with no size, which is no sheet. */
export const sheetHandle = (document: DocumentId, { size }: PageText): DocumentHandle | undefined => size && { document, pages: [{ index: sheetPage, ...size }] };
